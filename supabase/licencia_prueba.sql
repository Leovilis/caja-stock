-- =====================================================================
--  PRUEBA vs ABONO
--  Antes, todo comercio con plan básico y fecha de vencimiento se mostraba como "prueba".
--  Ahora es una marca aparte (comercios.en_prueba), independiente del plan:
--    * en prueba  → "La prueba vence en 3 días"
--    * abonado    → "La licencia vence en 3 días"
--  Supabase → SQL Editor → pegar este archivo → Run. Se puede correr más de una vez.
--  Después: marcá "En prueba" en Clientes a los comercios que estén probando.
-- =====================================================================

alter table comercios add column if not exists en_prueba boolean not null default false;

-- Crear comercio (interno): suma la marca de prueba
drop function if exists _crear_comercio(text, text, date, text);
create or replace function _crear_comercio(p_nombre text, p_plan text, p_vence date, p_contacto text, p_en_prueba boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Indicá el nombre del comercio'; end if;
  if p_plan not in ('basico', 'completo') then raise exception 'Plan inválido'; end if;
  insert into comercios (nombre, plan, vence, contacto, en_prueba)
  values (trim(p_nombre), p_plan, p_vence, coalesce(p_contacto, ''), coalesce(p_en_prueba, false))
  returning id into v_id;
  insert into config (comercio_id, nombre) values (v_id, trim(p_nombre));
  return v_id;
end $$;

-- Panel de clientes: devuelve también en_prueba
drop function if exists admin_comercios();
create or replace function admin_comercios() returns table (
  id uuid, nombre text, plan text, vence date, en_prueba boolean, activo boolean, contacto text, notas text, creado timestamptz,
  usuarios bigint, dueno text, ventas_30d bigint, total_30d numeric, ultima_venta timestamptz, productos bigint
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _exigir_superadmin();
  return query
  select c.id, c.nombre, c.plan, c.vence, c.en_prueba, c.activo, c.contacto, c.notas, c.creado,
         (select count(*) from perfiles p where p.comercio_id = c.id and p.activo),
         (select p.email from perfiles p where p.comercio_id = c.id and p.rol = 'admin' order by p.creado limit 1),
         (select count(*) from ventas v where v.comercio_id = c.id and v.estado = 'completada' and v.fecha > now() - interval '30 days'),
         (select coalesce(sum(v.total), 0) from ventas v where v.comercio_id = c.id and v.estado = 'completada' and v.fecha > now() - interval '30 days'),
         (select max(v.fecha) from ventas v where v.comercio_id = c.id),
         (select count(*) from productos pr where pr.comercio_id = c.id)
  from comercios c
  order by c.creado;
end $$;

drop function if exists admin_crear_comercio(text, text, date, text, text, text);
create or replace function admin_crear_comercio(
  p_nombre text, p_plan text, p_vence date, p_contacto text, p_dueno_email text, p_dueno_nombre text, p_en_prueba boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_existia boolean;
begin
  perform _exigir_superadmin();
  v_id := _crear_comercio(p_nombre, p_plan, p_vence, p_contacto, p_en_prueba);
  v_existia := _invitar(v_id, p_dueno_email, p_dueno_nombre, 'admin');
  return jsonb_build_object('id', v_id, 'ya_existia', v_existia);
end $$;

drop function if exists admin_actualizar_comercio(uuid, text, text, date, boolean, text, text);
create or replace function admin_actualizar_comercio(
  p_id uuid, p_nombre text, p_plan text, p_vence date, p_activo boolean, p_contacto text, p_notas text, p_en_prueba boolean default false
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _exigir_superadmin();
  if p_plan not in ('basico', 'completo') then raise exception 'Plan inválido'; end if;
  update comercios set nombre = coalesce(nullif(trim(p_nombre), ''), nombre), plan = p_plan, vence = p_vence,
         activo = coalesce(p_activo, true), contacto = coalesce(p_contacto, ''), notas = coalesce(p_notas, ''),
         en_prueba = coalesce(p_en_prueba, false)
  where id = p_id;
  if not found then raise exception 'Comercio inexistente'; end if;
end $$;

revoke all on function _crear_comercio from public, anon, authenticated;
revoke all on function admin_comercios, admin_crear_comercio, admin_actualizar_comercio from public, anon;
grant execute on function admin_comercios, admin_crear_comercio, admin_actualizar_comercio to authenticated;

notify pgrst, 'reload schema';
