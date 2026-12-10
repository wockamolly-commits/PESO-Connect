-- Daily jobs for annual-verification-reset and kyc-purge-images (pg_cron + pg_net).
-- The bearer is read from the Vault secret cron_service_key at run time (never stored in cron.job).
-- Create it once with your sb_secret_ key: select vault.create_secret('<sb_secret_...>', 'cron_service_key');
-- Needs the project_url Vault secret from 0005. Idempotent.

create extension if not exists pg_cron;

-- Both jobs read the bearer from Vault at run time, so no key is stored in cron.job.
create or replace function public.peso_call_cron_function(p_function text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  v_key text := (select decrypted_secret from vault.decrypted_secrets where name = 'cron_service_key');
begin
  if v_url is null or v_key is null then
    raise warning 'peso_call_cron_function(%): Vault secret project_url or cron_service_key is missing', p_function;
    return null;
  end if;
  return net.http_post(
    url := v_url || '/functions/v1/' || p_function,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;
revoke all on function public.peso_call_cron_function(text) from public, anon, authenticated;

select cron.unschedule(jobname) from cron.job where jobname in ('annual-verification-reset', 'kyc-purge-images');
select cron.schedule('annual-verification-reset', '5 16 * * *', $$select public.peso_call_cron_function('annual-verification-reset')$$);
select cron.schedule('kyc-purge-images', '15 16 * * *', $$select public.peso_call_cron_function('kyc-purge-images')$$);
