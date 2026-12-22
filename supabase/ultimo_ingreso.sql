-- =====================================================================
--  ÚLTIMO INGRESO Y ÚLTIMA ACTIVIDAD DE LOS USUARIOS (panel Clientes)
--  * Último ingreso: cuándo inició sesión con usuario y contraseña (auth.users.last_sign_in_at).
--  * Última actividad: la app la marca al abrirse y cada 10 minutos mientras está abierta
--    (sirve porque la sesión queda iniciada y muchos días no vuelven a poner la contraseña).
--  Supabase → SQL Editor → pegar este archivo → Run. Se puede correr más de una vez.
-- =====================================================================

alter table perfiles add column if not exists ultima_actividad timestamptz;

-- La llama la app del usuario (como mucho guarda una vez cada 5 minutos)
create or replace function marcar_actividad() returns void
language plpgsql security definer set search_path = public as $$
begin
  update perfiles set ultima_actividad = now()
   where id = auth.uid() and (ultima_actividad is null or ultima_actividad < now() - interval '5 minutes');
end $$;

-- Panel de clientes: suma el último ingreso/actividad de cualquier usuario del comercio
drop function if exists admin_comercios();
create or replace function admin_comercios() returns table (
  id uuid, nombre text, plan text, vence date, en_prueba boolean, activo boolean, contacto text, notas text, creado timestamptz,
  usuarios bigint, dueno text, ventas_30d bigint, total_30d numeric, ultima_venta timestamptz, productos bigint,
  ultimo_ingreso timestamptz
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
         (select count(*) from productos pr where pr.comercio_id = c.id),
         (select max(greatest(u.last_sign_in_at, p.ultima_actividad))
            from perfiles p left join auth.users u on u.id = p.id
           where p.comercio_id = c.id)
  from comercios c
  order by c.creado;
end $$;

-- Usuarios de un comercio con su último ingreso y última actividad (sólo administrador general)
drop function if exists admin_usuarios(uuid);
create or replace function admin_usuarios(p_comercio uuid) returns table (
  nombre text, email text, rol text, activo boolean, ultimo_login timestamptz, ultima_actividad timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _exigir_superadmin();
  return query
  select p.nombre, p.email, p.rol, p.activo, u.last_sign_in_at, p.ultima_actividad
    from perfiles p left join auth.users u on u.id = p.id
   where p.comercio_id = p_comercio
   order by greatest(u.last_sign_in_at, p.ultima_actividad) desc nulls last, p.nombre;
end $$;

revoke all on function marcar_actividad, admin_comercios, admin_usuarios from public, anon;
grant execute on function marcar_actividad, admin_comercios, admin_usuarios to authenticated;

notify pgrst, 'reload schema';
