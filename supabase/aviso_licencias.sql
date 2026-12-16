-- =====================================================================
--  AVISO DE LICENCIAS POR VENCER (para vos, el administrador general)
--  Todos los días a las 9:00 (hora Argentina) revisa los comercios y, si alguno
--  vence en 7, 3 o 1 días, hoy, o venció ayer, te manda un resumen por los mismos
--  canales que los avisos de demo (Telegram y/o mail con Resend).
--
--  Requisitos: haber corrido supabase/aviso_consultas.sql y cargado los datos
--  del canal en Vault (ver el final de ese archivo).
--
--  1) Supabase → Database → Extensions → activar "pg_cron" (si no está).
--  2) SQL Editor → pegar este archivo → Run. Se puede correr más de una vez.
--  3) Probar:  select avisar_licencias(true);   -- manda el resumen aunque no haya nada
-- =====================================================================

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Lee un dato guardado en Vault (igual que en aviso_consultas.sql)
create or replace function _aviso_secreto(p_nombre text) returns text
language sql stable security definer set search_path = public as $$
  select nullif(trim(decrypted_secret), '') from vault.decrypted_secrets where name = p_nombre limit 1;
$$;

create or replace function avisar_licencias(p_forzar boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_hoy      date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_tg_token text := _aviso_secreto('aviso_telegram_token');
  v_tg_chat  text := _aviso_secreto('aviso_telegram_chat');
  v_rs_key   text := _aviso_secreto('aviso_resend_key');
  v_mail     text := _aviso_secreto('aviso_email_para');
  v_de       text := coalesce(_aviso_secreto('aviso_email_de'), 'Mostrador <onboarding@resend.dev>');
  v_lineas   text := '';
  v_cant     int := 0;
  v_texto    text;
  v_canales  text[] := '{}';
  r          record;
begin
  for r in
    select c.nombre, c.plan, c.vence, c.en_prueba, (c.vence - v_hoy) as dias,
           (select p.email from perfiles p where p.comercio_id = c.id and p.rol = 'admin' order by p.creado limit 1) as dueno
      from comercios c
     where c.activo and c.vence is not null and (c.vence - v_hoy) in (7, 3, 1, 0, -1)
     order by c.vence, c.nombre
  loop
    v_cant := v_cant + 1;
    v_lineas := v_lineas || '• ' || r.nombre
      || ' (' || case when r.en_prueba then 'prueba' else 'abono' end || ', ' || case when r.plan = 'completo' then 'Completo' else 'Básico' end || '): '
      || case when r.dias = -1 then 'VENCIÓ AYER, quedó en modo consulta'
              when r.dias = 0 then 'vence HOY'
              when r.dias = 1 then 'vence mañana'
              else 'vence en ' || r.dias || ' días' end
      || ' (' || to_char(r.vence, 'DD/MM') || ')'
      || coalesce(' · ' || r.dueno, '') || E'\n';
  end loop;

  if v_cant = 0 and not p_forzar then return 'Sin licencias por vencer hoy'; end if;

  v_texto := case when v_cant = 0 then '✅ Prueba del aviso: hoy no hay licencias por vencer.'
                  else '⏰ Licencias por vencer' || E'\n\n' || v_lineas
                       || E'\nRenovalas en app.mikiosko.com.ar → Clientes.' end;

  if v_tg_token is not null and v_tg_chat is not null then
    perform net.http_post(
      url     := 'https://api.telegram.org/bot' || v_tg_token || '/sendMessage',
      body    := jsonb_build_object('chat_id', v_tg_chat, 'text', v_texto, 'disable_web_page_preview', true),
      headers := '{"Content-Type": "application/json"}'::jsonb);
    v_canales := array_append(v_canales, 'Telegram');
  end if;

  if v_rs_key is not null and v_mail is not null then
    perform net.http_post(
      url     := 'https://api.resend.com/emails',
      body    := jsonb_build_object('from', v_de, 'to', jsonb_build_array(v_mail),
                   'subject', case when v_cant = 0 then 'Prueba: aviso de licencias' else 'Licencias por vencer (' || v_cant || ')' end,
                   'text', v_texto),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_rs_key));
    v_canales := array_append(v_canales, 'mail');
  end if;

  return case when cardinality(v_canales) = 0 then 'No hay ningún canal configurado (faltan los datos en Vault: ver aviso_consultas.sql)'
              else 'Aviso enviado por ' || array_to_string(v_canales, ' y ') || ' (' || v_cant || ' comercios)' end;
end $$;

revoke all on function _aviso_secreto, avisar_licencias from public, anon, authenticated;

-- Todos los días a las 12:00 UTC = 9:00 hora Argentina
do $$ begin
  if exists (select 1 from cron.job where jobname = 'aviso-licencias') then
    perform cron.unschedule('aviso-licencias');
  end if;
  perform cron.schedule('aviso-licencias', '0 12 * * *', 'select public.avisar_licencias()');
end $$;

-- Ver si corrió:   select * from cron.job_run_details order by start_time desc limit 5;
-- Desactivar:      select cron.unschedule('aviso-licencias');
