-- Secure one-minute WhatsApp outbox poller. The worker token is generated and stored only in Supabase Vault.
create schema if not exists extensions;
create extension if not exists pg_net with schema extensions;
do $$ begin
 if not exists(select 1 from vault.secrets where name='fieldflow_internal_event_secret') then
  perform vault.create_secret(encode(gen_random_bytes(32),'hex'),'fieldflow_internal_event_secret','Internal authentication secret for Fieldflow WhatsApp outbox');
 end if;
end $$;
create or replace function public.get_fieldflow_worker_secret()
returns text language sql stable security definer set search_path=''
as $$ select decrypted_secret from vault.decrypted_secrets where name='fieldflow_internal_event_secret' limit 1; $$;
revoke all on function public.get_fieldflow_worker_secret() from public,anon,authenticated;
grant execute on function public.get_fieldflow_worker_secret() to service_role;
do $$ begin
 if not exists(select 1 from cron.job where jobname='fieldflow-whatsapp-outbox') then
  perform cron.schedule('fieldflow-whatsapp-outbox','* * * * *',$job$
   select net.http_post(
    url := 'https://pldwrbjolcytodqedrqc.supabase.co/functions/v1/process-whatsapp-outbox',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-internal-secret',(select decrypted_secret from vault.decrypted_secrets where name='fieldflow_internal_event_secret' limit 1)),
    timeout_milliseconds := 10000
   );
  $job$);
 end if;
end $$;
