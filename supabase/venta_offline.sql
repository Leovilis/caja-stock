-- =====================================================================
--  VENTAS SIN CONEXIÓN
--  La caja puede seguir vendiendo cuando se corta internet: las ventas se guardan en la
--  compu y se suben solas al volver la conexión. Esta migración prepara la base:
--    * ventas.id_local: identificador que genera la caja (evita cargar dos veces la misma venta)
--    * ventas.offline: marca las ventas que se hicieron sin conexión
--    * registrar_venta acepta la fecha real de la venta y respeta el precio al que se vendió
--  Supabase → SQL Editor → pegar este archivo → Run. Se puede correr más de una vez.
-- =====================================================================

alter table ventas add column if not exists id_local uuid;
alter table ventas add column if not exists offline boolean not null default false;
create unique index if not exists ventas_id_local_uk on ventas (comercio_id, id_local) where id_local is not null;

drop function if exists registrar_venta(jsonb, numeric, jsonb, numeric, numeric);
create or replace function registrar_venta(
  p_items jsonb, p_descuento numeric, p_pagos jsonb, p_recibido numeric, p_vuelto numeric,
  p_id_local uuid default null,      -- identificador generado en la caja: evita cargar dos veces la misma venta
  p_fecha timestamptz default null,  -- sólo ventas hechas SIN CONEXIÓN: cuándo se hicieron
  p_caja uuid default null           -- sólo sin conexión: caja abierta en el momento de la venta
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u perfiles; cfg config; v_caja uuid; v_id uuid; v_num bigint;
  it jsonb; p productos; v_cant numeric; v_precio numeric;
  v_sub numeric := 0; v_costo_total numeric := 0; v_total numeric; v_pagado numeric; v_nuevo numeric;
  r record; v_recargo numeric := 0; v_comision numeric := 0; v_pagos jsonb := '[]'; v_rec numeric; v_cobrado numeric;
  v_mp text[] := '{}'; c mp_cobros;
  v_offline boolean := p_fecha is not null; v_fecha timestamptz := now();
begin
  u := _perfil_activo();
  -- Reintento de una venta que ya se registró (se cortó la conexión justo después): devuelve la misma
  if p_id_local is not null then
    select id into v_id from ventas where comercio_id = u.comercio_id and id_local = p_id_local;
    if found then
      return (select to_jsonb(v) || jsonb_build_object('venta_items', (select jsonb_agg(to_jsonb(i) order by i.id) from venta_items i where i.venta_id = v.id))
              from ventas v where v.id = v_id);
    end if;
  end if;
  select * into cfg from config where comercio_id = u.comercio_id;
  -- Sin conexión: va a la caja que estaba abierta cuando se vendió (si sigue abierta) o a la abierta ahora
  if v_offline and p_caja is not null then
    select id into v_caja from cajas where id = p_caja and comercio_id = u.comercio_id and estado = 'abierta';
  end if;
  if v_caja is null then
    select id into v_caja from cajas where comercio_id = u.comercio_id and estado = 'abierta';
  end if;
  if v_caja is null then
    raise exception '%', case when v_offline then 'Hay ventas sin conexión para subir y la caja está cerrada: abrí la caja para que se carguen'
                              else 'La caja está cerrada' end;
  end if;
  if v_offline then
    v_fecha := greatest(least(p_fecha, now()), now() - interval '7 days');
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'El ticket está vacío'; end if;

  -- Bloquea los productos involucrados (orden fijo para evitar deadlocks) y valida stock
  for r in
    select pr.id, pr.nombre, pr.stock, sum((e->>'cantidad')::numeric) as cant
    from jsonb_array_elements(p_items) e
    join productos pr on pr.id = (e->>'producto_id')::uuid and pr.comercio_id = u.comercio_id
    group by pr.id, pr.nombre, pr.stock
    order by pr.id
  loop
    perform 1 from productos where id = r.id for update;
    -- sin conexión la venta ya se hizo: se registra aunque el stock quede negativo
    if not v_offline and not cfg.permitir_stock_negativo and (select stock from productos where id = r.id) < r.cant then
      raise exception 'Stock insuficiente de "%" (disponible: %)', r.nombre, trim_scale((select stock from productos where id = r.id));
    end if;
  end loop;

  -- 1) Calcula el total con precios de la base y valida el cobro ANTES de numerar el ticket
  for it in select * from jsonb_array_elements(p_items) loop
    v_cant := (it->>'cantidad')::numeric;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad inválida'; end if;
    if nullif(it->>'producto_id', '') is not null then
      select precio into v_precio from productos where id = (it->>'producto_id')::uuid and comercio_id = u.comercio_id;
      if not found then raise exception 'Un producto del ticket ya no existe'; end if;
      -- sin conexión se respeta el precio al que se vendió
      if v_offline and (it->>'precio')::numeric > 0 then v_precio := (it->>'precio')::numeric; end if;
    else
      v_precio := (it->>'precio')::numeric;
      if v_precio is null or v_precio <= 0 then raise exception 'Precio inválido en ítem varios'; end if;
    end if;
    v_sub := v_sub + round(v_cant * v_precio, 2);
  end loop;

  p_descuento := greatest(0, least(coalesce(p_descuento, 0), v_sub));
  v_total := v_sub - p_descuento;
  select coalesce(sum((x->>'monto')::numeric), 0) into v_pagado
  from jsonb_array_elements(coalesce(p_pagos, '[]')) x where (x->>'monto')::numeric > 0;
  if abs(v_pagado - v_total) > 0.01 then
    raise exception 'Los precios cambiaron: el total actual es %. Revisá el ticket y cobrá de nuevo.', v_total;
  end if;

  -- 1b) Recargo/descuento y comisión según el medio de pago (configuración del comercio).
  --     p_pagos trae la parte del ticket que paga cada medio; se guarda lo efectivamente cobrado.
  for r in
    select x->>'medio' as medio, round((x->>'monto')::numeric, 2) as base,
           (mm.m is not null) as existe, mm.m->>'nombre' as nombre,
           coalesce((m->>'activo')::boolean, true) as activo,
           coalesce((m->>'recargo')::numeric, 0) as recargo,
           coalesce((m->>'comision')::numeric, 0) as comision,
           coalesce((x->>'sin_recargo')::boolean, false) as sin_recargo,
           nullif(x->>'mp_order', '') as mp_order
    from jsonb_array_elements(coalesce(p_pagos, '[]')) x
    left join lateral (select m from jsonb_array_elements(coalesce(cfg.medios_pago, '[]')) m where m->>'id' = x->>'medio' limit 1) mm on true
    where (x->>'monto')::numeric > 0
  loop
    if not r.existe and r.medio not in ('efectivo', 'debito', 'credito', 'transferencia', 'qr') then
      raise exception 'Medio de pago inválido: %', r.medio;
    end if;
    if not r.activo then raise exception 'El medio de pago "%" está desactivado', coalesce(r.nombre, r.medio); end if;
    -- Pago con QR de Mercado Pago confirmado por la API: tiene que estar aprobado, ser de este comercio,
    -- por este monto y no haberse usado en otra venta. Se cobra el total del ticket, sin recargo.
    if r.mp_order is not null and v_offline then raise exception 'Un cobro con QR no puede venir de una venta sin conexión'; end if;
    if r.mp_order is not null then
      select * into c from mp_cobros where order_id = r.mp_order and comercio_id = u.comercio_id for update;
      if not found or c.estado <> 'aprobado' then raise exception 'El pago con QR no figura aprobado en Mercado Pago'; end if;
      if c.venta_id is not null then raise exception 'Ese pago con QR ya se usó en la venta de otro ticket'; end if;
      if abs(c.monto - r.base) > 0.01 then raise exception 'El monto pagado con QR (%) no coincide con el ticket (%)', c.monto, r.base; end if;
      v_mp := v_mp || r.mp_order;
    end if;
    v_rec := case when r.sin_recargo or r.mp_order is not null then 0 else round(r.base * r.recargo / 100, 2) end;
    v_cobrado := r.base + v_rec;
    v_recargo := v_recargo + v_rec;
    v_comision := v_comision + round(v_cobrado * r.comision * 1.21 / 100, 2);   -- comisión + IVA 21 %
    v_pagos := v_pagos || jsonb_build_array(
      jsonb_build_object('medio', r.medio, 'monto', v_cobrado, 'recargo', v_rec)
      || case when r.nombre is not null then jsonb_build_object('nombre', r.nombre) else '{}'::jsonb end
      || case when r.mp_order is not null then jsonb_build_object('mp_order', r.mp_order) else '{}'::jsonb end);
  end loop;

  -- 2) Registra la venta con el próximo número de ticket DEL COMERCIO (el UPDATE bloquea la fila: sin saltos ni repetidos)
  update comercios set ultimo_ticket = ultimo_ticket + 1 where id = u.comercio_id returning ultimo_ticket into v_num;
  insert into ventas (comercio_id, numero, caja_id, usuario_id, usuario_nombre, subtotal, descuento, recargo, total, comision,
                      recibido, vuelto, pagos, fecha, id_local, offline)
  values (u.comercio_id, v_num, v_caja, u.id, u.nombre, v_sub, p_descuento, v_recargo, v_total + v_recargo, v_comision,
          coalesce(p_recibido, 0), coalesce(p_vuelto, 0), v_pagos, v_fecha, p_id_local, v_offline)
  returning id into v_id;

  -- 3) Ítems, descuento de stock y movimientos
  for it in select * from jsonb_array_elements(p_items) loop
    v_cant := (it->>'cantidad')::numeric;
    if nullif(it->>'producto_id', '') is not null then
      select * into p from productos where id = (it->>'producto_id')::uuid and comercio_id = u.comercio_id;
      v_precio := case when v_offline and (it->>'precio')::numeric > 0 then (it->>'precio')::numeric else p.precio end;
      insert into venta_items (venta_id, producto_id, nombre, codigo, categoria, cantidad, precio, costo, subtotal, alicuota_iva)
      values (v_id, p.id, p.nombre, p.codigo, p.categoria, v_cant, v_precio, p.costo, round(v_cant * v_precio, 2), p.alicuota_iva);
      v_costo_total := v_costo_total + v_cant * p.costo;

      update productos set stock = stock - v_cant, actualizado = now() where id = p.id returning stock into v_nuevo;
      insert into movimientos_stock (producto_id, nombre, tipo, cantidad, stock_anterior, stock_nuevo, ref, usuario_nombre)
      values (p.id, p.nombre, 'venta', -v_cant, v_nuevo + v_cant, v_nuevo, 'Venta #' || v_num || case when v_offline then ' (sin conexión)' else '' end, u.nombre);
    else
      insert into venta_items (venta_id, producto_id, nombre, categoria, cantidad, precio, costo, subtotal, alicuota_iva)
      values (v_id, null, coalesce(nullif(it->>'nombre', ''), 'Varios'), 'Varios', v_cant, (it->>'precio')::numeric, 0,
              round(v_cant * (it->>'precio')::numeric, 2), cfg.alicuota_varios);
    end if;
  end loop;

  update ventas set costo_total = round(v_costo_total, 2) where id = v_id;
  if cardinality(v_mp) > 0 then
    update mp_cobros set venta_id = v_id, actualizado = now() where order_id = any(v_mp) and comercio_id = u.comercio_id;
  end if;

  return (select to_jsonb(v) || jsonb_build_object('venta_items', (select jsonb_agg(to_jsonb(i) order by i.id) from venta_items i where i.venta_id = v.id))
          from ventas v where v.id = v_id);
end $$;

revoke all on function registrar_venta from public, anon;
grant execute on function registrar_venta to authenticated;

notify pgrst, 'reload schema';
