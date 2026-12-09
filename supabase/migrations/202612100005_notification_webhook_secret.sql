-- ============================================================
-- Notifications email webhook without the service-role key.
--
-- The old dashboard webhook "send-notification-email" on public.notifications
-- called supabase_functions.http_request() with the production URL and a
-- hard-coded "Authorization: Bearer <service-role JWT>" header, so the key sat
-- in the trigger definition (visible to anyone who can read the schema, and
-- copied into every schema dump).
--
-- This migration replaces it:
--  1. pg_net is ensured (production already has it; the dashboard webhook
--     used it through supabase_functions.http_request).
--  2. public.notifications_email_webhook() - SECURITY DEFINER trigger function,
--     search_path pinned, EXECUTE revoked from PUBLIC / anon / authenticated.
--     It reads two Supabase Vault secrets at run time:
--        project_url                  e.g. https://<ref>.supabase.co
--        notification_webhook_secret  the shared secret send-notification-email
--                                     expects in the x-webhook-secret header
--                                     (env NOTIFICATION_WEBHOOK_SECRET)
--     and posts { type, table, schema, record: { id, user_id, type } } with
--     net.http_post (asynchronous). send-notification-email re-reads the row by
--     id and resolves the recipient itself, so the payload carries no content.
--     If a secret is missing, or pg_net / the call fails, it only raises a
--     WARNING: the notification INSERT never fails because of the email.
--  3. Every trigger on public.notifications that runs
--     supabase_functions.http_request() is dropped (the old webhook, whatever
--     its name), and so is any trigger on it whose function body or definition
--     holds a bearer token / JWT / sb_secret_ key (a hand-made pg_net webhook).
--     Other functions holding such a value are reported with a WARNING.
--     Then notifications_email_webhook is created.
--
-- No secret value is in this file. Create the vault secrets separately (see
-- supabase/migrations/README.md). Without them no email is sent from here.
--
-- Idempotent - safe to re-run.
-- ============================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.notifications_email_webhook()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_url    text;
  v_secret text;
BEGIN
  BEGIN
    SELECT s.decrypted_secret INTO v_url
      FROM vault.decrypted_secrets s
     WHERE s.name = 'project_url'
     LIMIT 1;
    SELECT s.decrypted_secret INTO v_secret
      FROM vault.decrypted_secrets s
     WHERE s.name = 'notification_webhook_secret'
     LIMIT 1;

    IF coalesce(btrim(v_url), '') = '' OR coalesce(v_secret, '') = '' THEN
      RAISE WARNING 'notifications_email_webhook: vault secret project_url or notification_webhook_secret missing; email skipped';
      RETURN NEW;
    END IF;

    PERFORM net.http_post(
      url := rtrim(btrim(v_url), '/') || '/functions/v1/send-notification-email',
      body := pg_catalog.jsonb_build_object(
        'type', TG_OP,
        'table', TG_TABLE_NAME,
        'schema', TG_TABLE_SCHEMA,
        'record', pg_catalog.jsonb_build_object(
          'id', NEW.id,
          'user_id', NEW.user_id,
          'type', NEW.type
        )
      ),
      headers := pg_catalog.jsonb_build_object(
        'Content-Type', 'application/json',
        'x-webhook-secret', v_secret
      ),
      timeout_milliseconds := 5000
    );
  EXCEPTION WHEN OTHERS THEN
    -- never the secret, only the error code
    RAISE WARNING 'notifications_email_webhook: request not queued (SQLSTATE %)', SQLSTATE;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notifications_email_webhook() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notifications_email_webhook() FROM anon, authenticated;

DO $$
DECLARE
  r record;
BEGIN
  IF to_regprocedure('supabase_functions.http_request()') IS NOT NULL THEN
    FOR r IN
      SELECT tgname
        FROM pg_trigger
       WHERE tgrelid = 'public.notifications'::regclass
         AND tgfoid = 'supabase_functions.http_request()'::regprocedure
         AND NOT tgisinternal
    LOOP
      EXECUTE format('DROP TRIGGER %I ON public.notifications', r.tgname);
    END LOOP;
  END IF;
END $$;

-- Hand-made webhook triggers: any trigger on public.notifications (other than
-- the one created below) whose function body holds a bearer token, a JWT or an
-- sb_secret_ key is dropped. Functions anywhere in the database whose body
-- holds such a value are reported (not dropped): review them by hand.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT t.tgname, p.oid::regprocedure AS fn
      FROM pg_trigger t
      JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE t.tgrelid = 'public.notifications'::regclass
       AND NOT t.tgisinternal
       AND t.tgname <> 'notifications_email_webhook'
       AND (p.prosrc ILIKE '%bearer%' OR p.prosrc ~ 'eyJ[A-Za-z0-9_-]{10,}' OR p.prosrc ILIKE '%sb_secret_%'
            OR pg_get_triggerdef(t.oid) ILIKE '%bearer%' OR pg_get_triggerdef(t.oid) ~ 'eyJ[A-Za-z0-9_-]{10,}')
  LOOP
    EXECUTE format('DROP TRIGGER %I ON public.notifications', r.tgname);
    RAISE NOTICE 'dropped trigger % on public.notifications (function % holds a key)', r.tgname, r.fn;
  END LOOP;

  FOR r IN
    SELECT p.oid::regprocedure AS fn
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'vault', 'net', 'supabase_functions', 'extensions', 'graphql', 'graphql_public', 'pgsodium', 'auth', 'storage', 'realtime')
       AND (p.prosrc ~ 'eyJ[A-Za-z0-9_-]{10,}' OR p.prosrc ILIKE '%sb_secret_%'
            OR p.prosrc ~* 'bearer\s+[A-Za-z0-9_.-]{20,}')
  LOOP
    RAISE WARNING 'function % holds what looks like a key in its body; review it', r.fn;
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS "send-notification-email" ON public.notifications;
DROP TRIGGER IF EXISTS notifications_email_webhook ON public.notifications;
CREATE TRIGGER notifications_email_webhook
  AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.notifications_email_webhook();

COMMIT;
