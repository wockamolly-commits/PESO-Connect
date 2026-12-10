-- Signup role allow-list tests (migration 202612100004). Run against the LOCAL database only.
--   docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/signup_role.test.sql
-- Everything runs in one transaction and is rolled back.
BEGIN;

-- 0. Structure: one trigger on auth.users runs handle_new_user, and nobody but
--    the owner can execute it.
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_trigger
       WHERE tgrelid = 'auth.users'::regclass
         AND tgfoid = 'public.handle_new_user()'::regprocedure
         AND NOT tgisinternal) <> 1 THEN
    RAISE EXCEPTION 'expected exactly one handle_new_user trigger on auth.users';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass
                   AND tgname = 'on_auth_user_created' AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'on_auth_user_created missing or disabled';
  END IF;
  IF has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE') THEN
    RAISE EXCEPTION 'handle_new_user must not be executable by anon/authenticated';
  END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.handle_new_user()'::regprocedure) THEN
    RAISE EXCEPTION 'handle_new_user must be SECURITY DEFINER';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users'
               AND cmd IN ('INSERT', 'ALL')) THEN
    RAISE EXCEPTION 'public.users must have no client INSERT policy';
  END IF;
END $$;

-- 1. Signups, as GoTrue writes them (metadata = signUp options.data)
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000005a001', 'sr-admin@test.local',     '{"role":"admin"}'),
  ('00000000-0000-0000-0000-00000005a002', 'sr-admin2@test.local',    '{"role":" ADMIN ","subtype":null}'),
  ('00000000-0000-0000-0000-00000005a003', 'sr-unknown@test.local',   '{"role":"superuser","subtype":"jobseeker"}'),
  ('00000000-0000-0000-0000-00000005a004', 'sr-missing@test.local',   '{}'),
  ('00000000-0000-0000-0000-00000005a005', 'sr-nullmeta@test.local',  NULL),
  ('00000000-0000-0000-0000-00000005a006', 'sr-badsub@test.local',    '{"role":"user","subtype":"admin"}'),
  ('00000000-0000-0000-0000-00000005a007', 'sr-nosub@test.local',     '{"role":"user"}'),
  ('00000000-0000-0000-0000-00000005a008', 'sr-individual@test.local','{"role":"individual"}'),
  ('00000000-0000-0000-0000-00000005a009', 'sr-verified@test.local',  '{"role":"user","subtype":"homeowner","is_verified":true}'),
  -- the legitimate ones (src/contexts/AuthContext.jsx createAccount)
  ('00000000-0000-0000-0000-00000005a011', 'sr-js@test.local',        '{"role":"user","subtype":"jobseeker"}'),
  ('00000000-0000-0000-0000-00000005a012', 'sr-home@test.local',      '{"role":"user","subtype":"homeowner"}'),
  ('00000000-0000-0000-0000-00000005a013', 'sr-emp@test.local',       '{"role":"employer","subtype":null}'),
  ('00000000-0000-0000-0000-00000005a014', 'sr-emp2@test.local',      '{"role":"employer","subtype":"homeowner"}'),
  -- what invite-admin sends (metadata role admin): also non-privileged
  ('00000000-0000-0000-0000-00000005a021', 'sr-invite@test.local',    '{"role":"admin","needs_password_setup":true}');

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('00000000-0000-0000-0000-00000005a001'::uuid, 'user', 'jobseeker'),
      ('00000000-0000-0000-0000-00000005a002'::uuid, 'user', 'jobseeker'),
      ('00000000-0000-0000-0000-00000005a003'::uuid, 'user', 'jobseeker'),
      ('00000000-0000-0000-0000-00000005a004'::uuid, 'user', 'jobseeker'),
      ('00000000-0000-0000-0000-00000005a005'::uuid, 'user', 'jobseeker'),
      ('00000000-0000-0000-0000-00000005a006'::uuid, 'user', 'jobseeker'),
      ('00000000-0000-0000-0000-00000005a007'::uuid, 'user', 'jobseeker'),
      ('00000000-0000-0000-0000-00000005a008'::uuid, 'user', 'jobseeker'),
      ('00000000-0000-0000-0000-00000005a009'::uuid, 'user', 'homeowner'),
      ('00000000-0000-0000-0000-00000005a011'::uuid, 'user', 'jobseeker'),
      ('00000000-0000-0000-0000-00000005a012'::uuid, 'user', 'homeowner'),
      ('00000000-0000-0000-0000-00000005a013'::uuid, 'employer', NULL),
      ('00000000-0000-0000-0000-00000005a014'::uuid, 'employer', NULL),
      ('00000000-0000-0000-0000-00000005a021'::uuid, 'user', 'jobseeker')
    ) AS t(id, role, subtype)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.users u
                    WHERE u.id = r.id AND u.role = r.role
                      AND u.subtype IS NOT DISTINCT FROM r.subtype
                      AND u.is_verified = false
                      AND u.kyc_status = 'none') THEN
      RAISE EXCEPTION 'signup % should be %/% unverified, got %', r.id, r.role, r.subtype,
        (SELECT row(u.role, u.subtype, u.is_verified, u.kyc_status) FROM public.users u WHERE u.id = r.id);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM public.users WHERE email LIKE 'sr-%@test.local' AND role = 'admin') THEN
    RAISE EXCEPTION 'no signup may create an admin';
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_access WHERE user_id IN
               (SELECT id FROM public.users WHERE email LIKE 'sr-%@test.local')) THEN
    RAISE EXCEPTION 'no signup may create admin_access';
  END IF;
END $$;

-- 2. A signed-up user cannot make themselves admin from the client
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000005a011","role":"authenticated"}';
DO $$
BEGIN
  BEGIN
    UPDATE public.users SET role = 'admin', subtype = NULL
     WHERE id = '00000000-0000-0000-0000-00000005a011';
    RAISE EXCEPTION 'client UPDATE of users.role must fail';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT role FROM public.users WHERE id = '00000000-0000-0000-0000-00000005a011') IS DISTINCT FROM 'user' THEN
    RAISE EXCEPTION 'jobseeker row must still be role user';
  END IF;
END $$;

-- A user whose users row is missing cannot insert one (with any role) from the client
DELETE FROM public.users WHERE id = '00000000-0000-0000-0000-00000005a012';
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000005a012","role":"authenticated"}';
DO $$
BEGIN
  BEGIN
    INSERT INTO public.users (id, email, role, subtype)
    VALUES ('00000000-0000-0000-0000-00000005a012', 'sr-home@test.local', 'admin', NULL);
    RAISE EXCEPTION 'client INSERT into users must fail';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE id = '00000000-0000-0000-0000-00000005a012') THEN
    RAISE EXCEPTION 'client must not have inserted a users row';
  END IF;
END $$;

-- 3. invite-admin: the service role promotes the invited user (the KYC guard lets it)
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
UPDATE public.users SET role = 'admin', subtype = NULL
 WHERE id = '00000000-0000-0000-0000-00000005a021' AND role = 'user';
RESET ROLE;

DO $$
BEGIN
  IF (SELECT role FROM public.users WHERE id = '00000000-0000-0000-0000-00000005a021') <> 'admin' THEN
    RAISE EXCEPTION 'service role must be able to promote an invited admin';
  END IF;
END $$;

SELECT 'signup_role tests passed' AS result;

ROLLBACK;
