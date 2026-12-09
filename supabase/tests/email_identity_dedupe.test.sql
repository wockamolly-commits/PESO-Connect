-- users.email mirror, users INSERT guard and notification dedupe (migration 202612100006).
-- Run against the LOCAL database only:
--   docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/email_identity_dedupe.test.sql
-- Everything runs in one transaction and is rolled back.
BEGIN;

-- 0. Structure
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.users'::regclass
                   AND tgname = 'trg_users_guard_identity' AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'trg_users_guard_identity missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass
                   AND tgname = 'on_auth_user_email_changed' AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'on_auth_user_email_changed missing';
  END IF;
  IF has_function_privilege('authenticated', 'public.sync_user_email()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.sync_user_email()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.users_guard_identity()', 'EXECUTE') THEN
    RAISE EXCEPTION 'guard / sync functions must not be executable by clients';
  END IF;
  IF has_column_privilege('authenticated', 'public.notifications', 'dedupe_key', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.notifications', 'user_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.notifications', 'type', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.notifications', 'is_read', 'UPDATE') THEN
    RAISE EXCEPTION 'clients may update notifications.is_read only';
  END IF;
END $$;

-- Fixtures (the signup trigger creates the users rows)
INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at) VALUES
  ('00000000-0000-0000-0000-00000006a001', 'ei-js@test.local',  '{"role":"user","subtype":"jobseeker"}', now()),
  ('00000000-0000-0000-0000-00000006a002', 'ei-emp@test.local', '{"role":"employer"}', now());

-- 1. A client cannot change users.email; other edits still work
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000006a001","role":"authenticated"}';
DO $$
BEGIN
  BEGIN
    UPDATE public.users SET email = 'victim@elsewhere.test'
     WHERE id = '00000000-0000-0000-0000-00000006a001';
    RAISE EXCEPTION 'NOERROR: client email change allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'email is system-managed' THEN
      RAISE EXCEPTION 'unexpected 42501: %', SQLERRM;
    END IF;
  END;
  -- same value + ordinary fields: fine
  UPDATE public.users SET email = 'ei-js@test.local', name = 'Ei Js'
   WHERE id = '00000000-0000-0000-0000-00000006a001';
END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT email FROM public.users WHERE id = '00000000-0000-0000-0000-00000006a001') <> 'ei-js@test.local'
     OR (SELECT name FROM public.users WHERE id = '00000000-0000-0000-0000-00000006a001') <> 'Ei Js' THEN
    RAISE EXCEPTION 'users row not as expected after client edits';
  END IF;
END $$;

-- 2. An auth email change (GoTrue) is mirrored into public.users
UPDATE auth.users SET email = 'ei-js-new@test.local' WHERE id = '00000000-0000-0000-0000-00000006a001';
DO $$
BEGIN
  IF (SELECT email FROM public.users WHERE id = '00000000-0000-0000-0000-00000006a001') <> 'ei-js-new@test.local' THEN
    RAISE EXCEPTION 'auth email change not mirrored';
  END IF;
  IF current_setting('peso.kyc_system_update', true) = '1' THEN
    RAISE EXCEPTION 'sync must reset the system flag';
  END IF;
END $$;

-- 3. Even with a permissive policy left over, a client INSERT into users fails:
--    a non-allow-listed role is refused by the guard, and any other row fails
--    because the guard reads auth.users with the caller's rights.
CREATE POLICY "tmp test all" ON public.users FOR ALL TO authenticated USING (true) WITH CHECK (true);
DELETE FROM public.users WHERE id = '00000000-0000-0000-0000-00000006a002';
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000006a002","role":"authenticated"}';
DO $$
BEGIN
  BEGIN
    INSERT INTO public.users (id, email, role, subtype)
    VALUES ('00000000-0000-0000-0000-00000006a002', 'x@evil.test', 'admin', NULL);
    RAISE EXCEPTION 'NOERROR: admin INSERT allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'role is system-managed' THEN
      RAISE EXCEPTION 'unexpected 42501 for admin insert: %', SQLERRM;
    END IF;
  END;
  BEGIN
    INSERT INTO public.users (id, email, role, subtype)
    VALUES ('00000000-0000-0000-0000-00000006a002', 'x@evil.test', 'employer', NULL);
    RAISE EXCEPTION 'NOERROR: client INSERT allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DROP POLICY "tmp test all" ON public.users;

-- the signup path (definer) still inserts, with the auth email
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000006a003', 'ei-home@test.local', '{"role":"user","subtype":"homeowner"}');
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = '00000000-0000-0000-0000-00000006a003'
                   AND email = 'ei-home@test.local' AND role = 'user' AND subtype = 'homeowner') THEN
    RAISE EXCEPTION 'signup insert broken by the guard';
  END IF;
END $$;

-- 4. Notification dedupe
INSERT INTO public.notifications (user_id, type, title, message, data, dedupe_key) VALUES
  ('00000000-0000-0000-0000-00000006a001', 'application_submitted', 't', 'm', '{}', 'application:a1');
DO $$
BEGIN
  BEGIN
    INSERT INTO public.notifications (user_id, type, title, message, data, dedupe_key) VALUES
      ('00000000-0000-0000-0000-00000006a001', 'application_submitted', 't', 'm', '{}', 'application:a1');
    RAISE EXCEPTION 'NOERROR: duplicate application_submitted allowed';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  -- another application, another type, or no key: fine
  INSERT INTO public.notifications (user_id, type, title, message, data, dedupe_key) VALUES
    ('00000000-0000-0000-0000-00000006a001', 'application_submitted', 't', 'm', '{}', 'application:a2'),
    ('00000000-0000-0000-0000-00000006a001', 'application_status_change', 't', 'm', '{}', 'application:a1:hired'),
    ('00000000-0000-0000-0000-00000006a001', 'account_status', 't', 'm', '{}', NULL),
    ('00000000-0000-0000-0000-00000006a001', 'account_status', 't', 'm', '{}', NULL);

  INSERT INTO public.notifications (user_id, type, title, message, data) VALUES
    ('00000000-0000-0000-0000-00000006a001', 'registration_received', 't', 'm', '{}');
  BEGIN
    -- even without a dedupe_key (double submit racing the first insert)
    INSERT INTO public.notifications (user_id, type, title, message, data) VALUES
      ('00000000-0000-0000-0000-00000006a001', 'registration_received', 't', 'm', '{}');
    RAISE EXCEPTION 'NOERROR: second registration_received allowed';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;

-- 5. A client can mark its notification read but not clear its dedupe_key
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000006a001","role":"authenticated"}';
DO $$
BEGIN
  UPDATE public.notifications SET is_read = true
   WHERE user_id = '00000000-0000-0000-0000-00000006a001' AND dedupe_key = 'application:a1';
  BEGIN
    UPDATE public.notifications SET dedupe_key = NULL
     WHERE user_id = '00000000-0000-0000-0000-00000006a001' AND dedupe_key = 'application:a1';
    RAISE EXCEPTION 'NOERROR: client cleared dedupe_key';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

SELECT 'email_identity_dedupe tests passed' AS result;

ROLLBACK;
