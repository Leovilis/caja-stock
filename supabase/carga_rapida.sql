-- =====================================================================
-- Carga rápida de productos con la cámara (lectura de fotos con IA)
-- Ejecutar una vez en Supabase → SQL Editor. Se puede correr de nuevo sin problema.
-- =====================================================================

-- Fotos leídas con IA por comercio y por mes (para el límite mensual)
create table if not exists ia_uso (
  comercio_id uuid not null references comercios(id) on delete cascade,
  mes         text not null,              -- 'AAAA-MM'
  cantidad    int  not null default 0,
  primary key (comercio_id, mes)
);
alter table ia_uso enable row level security;   -- sin políticas: sólo el servidor (service_role) la usa

-- Suma una foto al mes del comercio. Devuelve la cantidad usada, o -1 si ya llegó al límite.
create or replace function ia_sumar_uso(p_comercio uuid, p_mes text, p_limite int) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into ia_uso (comercio_id, mes, cantidad) values (p_comercio, p_mes, 0)
  on conflict (comercio_id, mes) do nothing;
  update ia_uso set cantidad = cantidad + 1
   where comercio_id = p_comercio and mes = p_mes and cantidad < p_limite
  returning cantidad into v;
  return coalesce(v, -1);
end $$;
revoke all on function ia_sumar_uso(uuid, text, int) from public, anon, authenticated;
grant execute on function ia_sumar_uso(uuid, text, int) to service_role;

-- La importación acepta el motivo del movimiento de stock inicial ("Carga rápida" o "Importación CSV")
create or replace function importar_productos(p_filas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u perfiles; f jsonb; v_id uuid; creados int := 0; actualizados int := 0; v_stock numeric;
begin
  u := _exigir_admin();
  for f in select * from jsonb_array_elements(p_filas) loop
    v_id := null;
    if coalesce(f->>'codigo', '') <> '' then
      update productos set nombre = f->>'nombre', categoria = coalesce(nullif(f->>'categoria', ''), categoria),
        marca = coalesce(f->>'marca', marca), costo = coalesce((f->>'costo')::numeric, costo),
        precio = coalesce((f->>'precio')::numeric, precio), stock_min = coalesce((f->>'stock_min')::numeric, stock_min),
        activo = coalesce((f->>'activo')::boolean, activo),
        alicuota_iva = coalesce((f->>'alicuota_iva')::numeric, alicuota_iva), actualizado = now()
      where comercio_id = u.comercio_id and codigo = f->>'codigo' returning id into v_id;
    end if;
    if v_id is not null then
      actualizados := actualizados + 1;
    else
      v_stock := coalesce((f->>'stock')::numeric, 0);
      insert into productos (nombre, codigo, categoria, marca, costo, precio, stock, stock_min, activo, alicuota_iva, proveedor_id)
      values (f->>'nombre', coalesce(f->>'codigo', ''), coalesce(nullif(f->>'categoria', ''), 'Varios'), coalesce(f->>'marca', ''),
              coalesce((f->>'costo')::numeric, 0), coalesce((f->>'precio')::numeric, 0), v_stock,
              coalesce((f->>'stock_min')::numeric, 0), coalesce((f->>'activo')::boolean, true),
              coalesce((f->>'alicuota_iva')::numeric, 21), nullif(f->>'proveedor_id', '')::uuid)
      returning id into v_id;
      if v_stock <> 0 then
        insert into movimientos_stock (producto_id, nombre, tipo, cantidad, stock_anterior, stock_nuevo, motivo, usuario_nombre)
        values (v_id, f->>'nombre', 'alta', v_stock, 0, v_stock, coalesce(nullif(f->>'motivo', ''), 'Importación CSV'), u.nombre);
      end if;
      creados := creados + 1;
    end if;
  end loop;
  return jsonb_build_object('creados', creados, 'actualizados', actualizados);
end $$;
