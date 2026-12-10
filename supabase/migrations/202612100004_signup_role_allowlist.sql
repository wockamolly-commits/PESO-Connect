-- ============================================================
-- Signup role allow-list.
--
-- handle_new_user() used to copy raw_user_meta_data->>'role' / 'subtype'
-- straight into public.users. That metadata is whatever the browser passes to
-- supabase.auth.signUp({ options: { data } }), so
--   signUp({ options: { data: { role: 'admin' } } })
-- created an admin.
--
--  1. handle_new_user() now accepts only the self-service registrations the
--     app sends (src/contexts/AuthContext.jsx createAccount):
--        role 'employer'                        -> employer   (subtype NULL)
--        role 'user', subtype 'jobseeker'       -> user / jobseeker
--        role 'user', subtype 'homeowner'       -> user / homeowner
--     Anything else (admin, unknown, missing, a wrong pair) becomes the default
--     non-privileged account: user / jobseeker. It no longer sets is_verified
--     (the KYC guard already forced it to false on this INSERT; homeowners are
--     verified by verify_homeowner_self).
--     Admins are created by the invite-admin Edge Function, which promotes the
--     invited user with the service role after the invite (the KYC guard lets
--     only the service role / system functions change users.role).
--  2. The trigger on auth.users is (re)created idempotently: every trigger on
--     auth.users that runs handle_new_user() is dropped, then
--     on_auth_user_created is created. Local stacks built from a public-only
--     schema dump had no trigger at all; this makes local and production equal.
--  3. The INSERT policy "Users can insert own row" on public.users is dropped,
--     and so is any other INSERT policy on public.users (ALL policies are
--     reported, not dropped).
--     The trigger creates every users row; the client never inserts one, and
--     the KYC guard does not check users.role on INSERT, so the policy let a
--     user whose row was missing insert one with role 'admin'.
--
-- Idempotent - safe to re-run.
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role    text := lower(btrim(coalesce(NEW.raw_user_meta_data->>'role', '')));
  v_subtype text := lower(btrim(coalesce(NEW.raw_user_meta_data->>'subtype', '')));
BEGIN
  IF v_role = 'employer' THEN
    v_subtype := NULL;
  ELSIF v_role = 'user' AND v_subtype IN ('jobseeker', 'homeowner') THEN
    NULL; -- allowed as sent
  ELSE
    -- admin, unknown, missing or an invalid pair: never trust it
    v_role := 'user';
    v_subtype := 'jobseeker';
  END IF;

  INSERT INTO public.users (id, email, role, subtype)
  VALUES (NEW.id, NEW.email, v_role, v_subtype);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM anon, authenticated;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT tgname
      FROM pg_trigger
     WHERE tgrelid = 'auth.users'::regclass
       AND tgfoid = 'public.handle_new_user()'::regprocedure
       AND NOT tgisinternal
  LOOP
    EXECUTE format('DROP TRIGGER %I ON auth.users', r.tgname);
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

DROP POLICY IF EXISTS "Users can insert own row" ON public.users;

-- Any other INSERT policy on public.users, whatever its name, goes too. An ALL
-- policy is NOT dropped (it also grants reads/updates the app may rely on): it
-- is reported, and 202612100006's guard refuses a non-allow-listed role on
-- INSERT for every non-system caller anyway. Review and split such a policy.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT policyname, cmd
      FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'users' AND cmd IN ('INSERT', 'ALL')
  LOOP
    IF r.cmd = 'INSERT' THEN
      EXECUTE format('DROP POLICY %I ON public.users', r.policyname);
      RAISE NOTICE 'dropped INSERT policy % on public.users', r.policyname;
    ELSE
      RAISE WARNING 'public.users has an ALL policy % that also allows INSERT; review it (see supabase/migrations/README.md)', r.policyname;
    END IF;
  END LOOP;
END $$;

COMMIT;
