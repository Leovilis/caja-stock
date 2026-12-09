-- =====================================================================
-- Vencimiento de las facturas de proveedores (cuenta corriente)
-- Permite poner, cambiar o quitar la fecha de vencimiento de una compra a pagar
-- desde "Pagos a proveedores". Ejecutar una vez en Supabase → SQL Editor.
-- =====================================================================
create or replace function vencimiento_compra(p_compra uuid, p_vence date) returns void
language plpgsql security definer set search_path = public as $$
declare u perfiles; c compras;
begin
  u := _exigir_admin();
  perform _exigir_modulo('compras');
  select * into c from compras where id = p_compra and comercio_id = u.comercio_id for update;
  if not found then raise exception 'Compra inexistente'; end if;
  if c.medio <> 'cuenta_corriente' then raise exception 'Sólo las compras a cuenta corriente tienen vencimiento'; end if;
  update compras set vence = p_vence where id = p_compra;
end $$;
revoke all on function vencimiento_compra(uuid, date) from public, anon;
grant execute on function vencimiento_compra(uuid, date) to authenticated;
