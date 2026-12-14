-- =====================================================================
-- Pagos "a cuenta" que se aplican solos a las facturas del proveedor
-- Lo que pagás a cuenta (anticipo) se descuenta de las facturas pendientes, la que vence primero antes.
-- Si no hay facturas, queda a favor y se descuenta de la próxima compra a cuenta corriente.
-- Ejecutar una vez en Supabase → SQL Editor. Se puede correr de nuevo sin problema.
-- =====================================================================

-- Plata a cuenta (anticipos) que todavía no se aplicó a ninguna factura
do $$ begin
  if not exists (select 1 from information_schema.columns where table_name = 'pagos_proveedor' and column_name = 'a_cuenta_restante') then
    alter table pagos_proveedor add column a_cuenta_restante numeric(14,2) not null default 0;
    update pagos_proveedor set a_cuenta_restante = a_cuenta where anulado is null and a_cuenta > 0;
  end if;
end $$;

-- Aplica la plata "a cuenta" (anticipos) de un proveedor a sus facturas pendientes:
-- primero los anticipos más viejos, sobre las facturas que vencen antes (las sin vencimiento al final).
-- Cada imputación queda en las aplicaciones del pago (con "imputado": true), así anular el pago la revierte.
create or replace function _imputar_a_cuenta(p_comercio uuid, p_proveedor uuid) returns numeric
language plpgsql security definer set search_path = public as $$
declare pg record; c record; v numeric; v_rest numeric; v_total numeric := 0;
begin
  if p_proveedor is null then return 0; end if;
  for pg in select id, a_cuenta_restante from pagos_proveedor
            where comercio_id = p_comercio and proveedor_id = p_proveedor and anulado is null and a_cuenta_restante > 0
            order by fecha, id for update loop
    v_rest := pg.a_cuenta_restante;
    for c in select id, comprobante, fecha, total, pagado from compras
             where comercio_id = p_comercio and proveedor_id = p_proveedor and medio = 'cuenta_corriente' and total - pagado > 0.005
             order by vence nulls last, fecha, id for update loop
      exit when v_rest <= 0.005;
      v := round(least(v_rest, c.total - c.pagado), 2);
      update compras set pagado = pagado + v where id = c.id;
      update pagos_proveedor
         set a_cuenta_restante = a_cuenta_restante - v,
             aplicaciones = aplicaciones || jsonb_build_array(jsonb_build_object(
               'compra_id', c.id, 'comprobante', c.comprobante, 'fecha', c.fecha, 'monto', v, 'imputado', true))
       where id = pg.id;
      v_rest := v_rest - v;
      v_total := v_total + v;
    end loop;
  end loop;
  return v_total;
end $$;

create or replace function registrar_pago_proveedor(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  u perfiles; prov proveedores; c compras; a jsonb; v_monto numeric; v_caja uuid; v_id uuid := gen_random_uuid();
  v_apl jsonb := '[]'; v_suma numeric := 0; v_a_cuenta numeric := round(coalesce((p->>'a_cuenta')::numeric, 0), 2);
  v_medio text := coalesce(p->>'medio', 'transferencia'); v_total numeric;
begin
  u := _exigir_admin();
  perform _exigir_modulo('compras');
  select * into prov from proveedores where id = (p->>'proveedor_id')::uuid and comercio_id = u.comercio_id;
  if not found then raise exception 'Elegí el proveedor'; end if;
  if v_medio not in ('efectivo', 'transferencia', 'otro') then raise exception 'Método de pago inválido'; end if;
  if v_a_cuenta < 0 then raise exception 'El pago a cuenta no puede ser negativo'; end if;

  for a in select * from jsonb_array_elements(coalesce(p->'aplicaciones', '[]')) order by value->>'compra_id' loop
    v_monto := round(coalesce((a->>'monto')::numeric, 0), 2);
    if v_monto <= 0 then continue; end if;
    select * into c from compras where id = (a->>'compra_id')::uuid and comercio_id = u.comercio_id for update;
    if not found or c.proveedor_id is distinct from prov.id or c.medio <> 'cuenta_corriente' then
      raise exception 'Una de las facturas no es de este proveedor o no está a cuenta corriente';
    end if;
    if v_monto > c.total - c.pagado + 0.005 then
      raise exception 'A la factura % le quedan % por pagar (querés aplicar %)', coalesce(nullif(c.comprobante, ''), to_char(c.fecha, 'DD/MM')), c.total - c.pagado, v_monto;
    end if;
    update compras set pagado = pagado + v_monto where id = c.id;
    v_apl := v_apl || jsonb_build_array(jsonb_build_object('compra_id', c.id, 'comprobante', c.comprobante, 'fecha', c.fecha, 'monto', v_monto));
    v_suma := v_suma + v_monto;
  end loop;

  v_total := v_suma + v_a_cuenta;
  if v_total <= 0 then raise exception 'Indicá cuánto pagás (a facturas o a cuenta)'; end if;

  if v_medio = 'efectivo' then
    select id into v_caja from cajas where comercio_id = u.comercio_id and estado = 'abierta';
    if v_caja is null then raise exception 'Para pagar en efectivo tiene que haber una caja abierta'; end if;
    insert into movimientos_caja (caja_id, tipo, monto, concepto, usuario_nombre, pago_proveedor_id)
    values (v_caja, 'egreso', v_total, 'Pago a proveedor: ' || prov.nombre, u.nombre, v_id);
  end if;

  insert into pagos_proveedor (id, proveedor_id, proveedor_nombre, medio, total, a_cuenta, a_cuenta_restante, aplicaciones, notas, caja_id, usuario_nombre)
  values (v_id, prov.id, prov.nombre, v_medio, v_total, v_a_cuenta, v_a_cuenta, v_apl, coalesce(trim(p->>'notas'), ''), v_caja, u.nombre);
  -- lo que se pagó "a cuenta" se aplica solo a las facturas pendientes, la que vence primero antes;
  -- si no hay facturas queda a favor y se descuenta de la próxima compra a cuenta corriente
  perform _imputar_a_cuenta(u.comercio_id, prov.id);
  return v_id;
end $$;

create or replace function registrar_compra(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  u perfiles; prov proveedores; v_id uuid; v_caja uuid; it jsonb; pr productos;
  v_items jsonb := '[]'; v_total numeric := 0; v_cant numeric; v_costo numeric; v_nuevo numeric;
  v_desde_caja boolean := coalesce((p->>'pagado_desde_caja')::boolean, false) and p->>'medio' = 'efectivo';
  v_fac_tipo text := coalesce(nullif(p->>'fac_tipo', ''), 'sin_factura');
  v_fac_iva numeric := coalesce((p->>'fac_iva')::numeric, 0);
begin
  u := _exigir_admin();
  perform _exigir_modulo('compras');
  select * into prov from proveedores where id = (p->>'proveedor_id')::uuid and comercio_id = u.comercio_id;
  if not found then raise exception 'Elegí el proveedor'; end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'La compra no tiene productos'; end if;
  if v_desde_caja then
    select id into v_caja from cajas where comercio_id = u.comercio_id and estado = 'abierta';
    if v_caja is null then raise exception 'No hay caja abierta para pagar en efectivo'; end if;
  end if;

  v_id := gen_random_uuid();
  for it in select * from jsonb_array_elements(p->'items') order by (value->>'producto_id') loop
    v_cant := (it->>'cantidad')::numeric;
    v_costo := coalesce((it->>'costo')::numeric, 0);
    if v_cant is null or v_cant <= 0 then continue; end if;
    select * into pr from productos where id = (it->>'producto_id')::uuid and comercio_id = u.comercio_id for update;
    if not found then continue; end if;

    update productos set
      stock = stock + v_cant,
      proveedor_id = prov.id,
      costo = case when coalesce((p->>'actualizar_costo')::boolean, true) and v_costo > 0 then v_costo else costo end,
      precio = case when coalesce((p->>'actualizar_costo')::boolean, true) and coalesce((p->>'mantener_margen')::boolean, false)
                         and v_costo > 0 and pr.costo > 0 and v_costo <> pr.costo
                    then ceil(pr.precio * (v_costo / pr.costo) / 10) * 10 else precio end,
      actualizado = now()
    where id = pr.id returning stock into v_nuevo;

    insert into movimientos_stock (producto_id, nombre, tipo, cantidad, stock_anterior, stock_nuevo, ref, usuario_nombre)
    values (pr.id, pr.nombre, 'compra', v_cant, v_nuevo - v_cant, v_nuevo,
            'Compra ' || prov.nombre || coalesce(' ' || nullif(p->>'comprobante', ''), ''), u.nombre);

    if nullif(it->>'vence', '') is not null then
      insert into vencimientos (producto_id, vence, cantidad, nota, usuario_nombre)
      values (pr.id, (it->>'vence')::date, v_cant, 'Compra ' || prov.nombre || coalesce(' ' || nullif(p->>'comprobante', ''), ''), u.nombre);
    end if;

    v_items := v_items || jsonb_build_object('producto_id', pr.id, 'nombre', pr.nombre, 'cantidad', v_cant,
                                             'costo', v_costo, 'subtotal', round(v_cant * v_costo, 2));
    v_total := v_total + round(v_cant * v_costo, 2);
  end loop;

  if v_fac_tipo not in ('sin_factura', 'A', 'B', 'C') then raise exception 'Tipo de factura inválido'; end if;
  if v_fac_tipo <> 'A' then v_fac_iva := 0; end if;
  if v_fac_iva < 0 or (v_fac_iva > 0 and v_fac_iva >= v_total) then raise exception 'El IVA de la factura no es válido'; end if;

  insert into compras (id, proveedor_id, proveedor_nombre, comprobante, items, total, medio, pagado_desde_caja, usuario_nombre, fac_tipo, fac_iva,
                       pagado, vence)
  values (v_id, prov.id, prov.nombre, coalesce(p->>'comprobante', ''), v_items, v_total, p->>'medio', v_desde_caja, u.nombre,
          v_fac_tipo, round(v_fac_iva, 2),
          case when p->>'medio' = 'cuenta_corriente' then 0 else v_total end,   -- a cuenta corriente queda debiendo
          case when p->>'medio' = 'cuenta_corriente' then nullif(p->>'vence', '')::date end);

  if v_desde_caja and v_total > 0 then
    insert into movimientos_caja (caja_id, tipo, monto, concepto, usuario_nombre, compra_id)
    values (v_caja, 'egreso', v_total, 'Pago a proveedor: ' || prov.nombre, u.nombre, v_id);
  end if;
  -- si al proveedor le quedaba plata a cuenta (anticipo), se descuenta de esta compra
  if p->>'medio' = 'cuenta_corriente' then perform _imputar_a_cuenta(u.comercio_id, prov.id); end if;
  return v_id;
end $$;

create or replace function anular_pago_proveedor(p_pago uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare u perfiles; pg pagos_proveedor; a jsonb;
begin
  u := _exigir_admin();
  perform _exigir_modulo('compras');
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indicá el motivo'; end if;
  select * into pg from pagos_proveedor where id = p_pago and comercio_id = u.comercio_id for update;
  if not found then raise exception 'Pago inexistente'; end if;
  if pg.anulado is not null then raise exception 'El pago ya estaba anulado'; end if;
  for a in select * from jsonb_array_elements(pg.aplicaciones) order by value->>'compra_id' loop
    update compras set pagado = greatest(0, pagado - (a->>'monto')::numeric)
    where id = (a->>'compra_id')::uuid and comercio_id = u.comercio_id;
  end loop;
  if pg.caja_id is not null then
    delete from movimientos_caja m using cajas cj
    where m.pago_proveedor_id = pg.id and cj.id = m.caja_id and cj.estado = 'abierta';
  end if;
  update pagos_proveedor set anulado = now(), anulado_por = u.nombre, motivo_anulacion = trim(p_motivo), a_cuenta_restante = 0 where id = pg.id;
  -- las facturas que volvieron a deber pueden cubrirse con otros anticipos del mismo proveedor
  if pg.proveedor_id is not null then perform _imputar_a_cuenta(u.comercio_id, pg.proveedor_id); end if;
end $$;

revoke all on function _imputar_a_cuenta(uuid, uuid) from public, anon, authenticated;

-- Aplica ya los anticipos que había cargados a las facturas pendientes
do $$ declare r record; begin
  for r in select distinct comercio_id, proveedor_id from pagos_proveedor
           where anulado is null and a_cuenta_restante > 0 and proveedor_id is not null loop
    perform _imputar_a_cuenta(r.comercio_id, r.proveedor_id);
  end loop;
end $$;
