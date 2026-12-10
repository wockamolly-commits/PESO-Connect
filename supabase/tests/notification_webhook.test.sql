-- Notifications email webhook tests (migration 202612100005). Run against the LOCAL database only.
--   docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/notification_webhook.test.sql
-- Everything runs in one transaction and is rolled back. The vault secrets this
-- test creates point at http://webhook-test.invalid and are rolled back too, so
-- no request can leave the machine.
BEGIN;

-- 0. Structure
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger t
               JOIN pg_proc p ON p.oid = t.tgfoid
               JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE t.tgrelid = 'public.notifications'::regclass
                AND n.nspname = 'supabase_functions') THEN
    RAISE EXCEPTION 'the old supabase_functions webhook must be gone';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass
               AND pg_get_triggerdef(oid) ILIKE '%authorization%') THEN
    RAISE EXCEPTION 'no notifications trigger may carry an Authorization header';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass
                   AND tgname = 'notifications_email_webhook' AND tgenabled <> 'D'
                   AND tgfoid = 'public.notifications_email_webhook()'::regprocedure) THEN
    RAISE EXCEPTION 'notifications_email_webhook trigger missing';
  END IF;
  IF has_function_privilege('anon', 'public.notifications_email_webhook()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.notifications_email_webhook()', 'EXECUTE') THEN
    RAISE EXCEPTION 'notifications_email_webhook must not be executable by anon/authenticated';
  END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.notifications_email_webhook()'::regprocedure) THEN
    RAISE EXCEPTION 'notifications_email_webhook must be SECURITY DEFINER';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.notifications_email_webhook()'::regprocedure
                   AND proconfig @> ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'notifications_email_webhook must pin search_path';
  END IF;
END $$;

-- Fixture (the signup trigger creates the users row)
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000005b001', 'nw-user@test.local', '{"role":"user","subtype":"jobseeker"}');

-- 1. Vault secrets missing: the INSERT still succeeds and nothing is queued
DELETE FROM vault.secrets WHERE name IN ('project_url', 'notification_webhook_secret');

CREATE TEMP TABLE nw_queue_before ON COMMIT DROP AS
  SELECT coalesce(max(id), 0) AS max_id FROM net.http_request_queue;

INSERT INTO public.notifications (user_id, type, title, message, data)
VALUES ('00000000-0000-0000-0000-00000005b001', 'application_status_change', 't1', 'm1', '{}');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.notifications
                  WHERE user_id = '00000000-0000-0000-0000-00000005b001' AND title = 't1') THEN
    RAISE EXCEPTION 'notification must be saved without vault secrets';
  END IF;
  IF EXISTS (SELECT 1 FROM net.http_request_queue
              WHERE id > (SELECT max_id FROM nw_queue_before)) THEN
    RAISE EXCEPTION 'no request may be queued without vault secrets';
  END IF;
END $$;

-- Only one of the two secrets: still skipped
SELECT vault.create_secret('http://webhook-test.invalid', 'project_url');
INSERT INTO public.notifications (user_id, type, title, message, data)
VALUES ('00000000-0000-0000-0000-00000005b001', 'application_status_change', 't2', 'm2', '{}');
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM net.http_request_queue
              WHERE id > (SELECT max_id FROM nw_queue_before)) THEN
    RAISE EXCEPTION 'no request may be queued with only project_url';
  END IF;
END $$;

-- 2. Both secrets present: one request to <project_url>/functions/v1/send-notification-email
--    with x-webhook-secret and no Authorization header; the body names the row only.
SELECT vault.create_secret('test-webhook-secret-0123456789abcdef', 'notification_webhook_secret');

INSERT INTO public.notifications (user_id, type, title, message, data)
VALUES ('00000000-0000-0000-0000-00000005b001', 'application_status_change', 't3', 'm3', '{"job_title":"X"}');

DO $$
DECLARE
  q   record;
  n   int;
  b   jsonb;
  nid uuid;
BEGIN
  SELECT count(*) INTO n FROM net.http_request_queue WHERE id > (SELECT max_id FROM nw_queue_before);
  IF n <> 1 THEN
    RAISE EXCEPTION 'expected one queued request, got %', n;
  END IF;
  SELECT * INTO q FROM net.http_request_queue WHERE id > (SELECT max_id FROM nw_queue_before);
  IF q.url <> 'http://webhook-test.invalid/functions/v1/send-notification-email' OR q.method <> 'POST' THEN
    RAISE EXCEPTION 'wrong webhook target: % %', q.method, q.url;
  END IF;
  IF q.headers ->> 'x-webhook-secret' IS DISTINCT FROM 'test-webhook-secret-0123456789abcdef' THEN
    RAISE EXCEPTION 'x-webhook-secret header missing';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(q.headers) k WHERE lower(k) IN ('authorization', 'apikey')) THEN
    RAISE EXCEPTION 'the webhook must not send an Authorization / apikey header';
  END IF;
  SELECT id INTO nid FROM public.notifications WHERE title = 't3';
  b := convert_from(q.body, 'UTF8')::jsonb;
  IF b -> 'record' ->> 'id' IS DISTINCT FROM nid::text
     OR b -> 'record' ->> 'user_id' IS DISTINCT FROM '00000000-0000-0000-0000-00000005b001'
     OR b ->> 'table' IS DISTINCT FROM 'notifications'
     OR b -> 'record' ? 'title' OR b -> 'record' ? 'message' OR b -> 'record' ? 'data' THEN
    RAISE EXCEPTION 'unexpected webhook body: %', b;
  END IF;
END $$;

-- 3. A blank project_url (skipped) still never fails the INSERT
SELECT vault.update_secret((SELECT id FROM vault.secrets WHERE name = 'project_url'), ' ');
INSERT INTO public.notifications (user_id, type, title, message, data)
VALUES ('00000000-0000-0000-0000-00000005b001', 'application_status_change', 't4', 'm4', '{}');

SELECT 'notification_webhook tests passed' AS result;

ROLLBACK;
