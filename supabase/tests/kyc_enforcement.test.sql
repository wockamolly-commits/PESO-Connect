-- KYC enforcement tests (migration 202612100003). Run against the LOCAL database only.
--   docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/kyc_enforcement.test.sql
-- Everything runs in one transaction and is rolled back.
--
-- Note: these tests run with session_user = postgres, which the verification
-- guard trusts, so they cannot prove that a SECURITY DEFINER function uses
-- kyc_system_begin()/kyc_system_end(). That is checked separately through the
-- API login (see the task report).
BEGIN;

-- These fixtures insert public.users rows themselves; drop the signup trigger
-- (202612100004) for this transaction only, it comes back on ROLLBACK.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- The local stack has no pg_net, which the production "send-notification-email"
-- webhook trigger on notifications needs. Switch it off for this transaction
-- so no notification insert can reach production.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass
                                        AND tgname = 'send-notification-email') THEN
    ALTER TABLE public.notifications DISABLE TRIGGER "send-notification-email";
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000c5001', 'ke-emp-unv@test.local'),
  ('00000000-0000-0000-0000-0000000c5002', 'ke-emp-ver@test.local'),
  ('00000000-0000-0000-0000-0000000c5003', 'ke-emp-exp@test.local'),
  ('00000000-0000-0000-0000-0000000c5004', 'ke-emp-legacy@test.local'),
  ('00000000-0000-0000-0000-0000000c5011', 'ke-js-unv@test.local'),
  ('00000000-0000-0000-0000-0000000c5012', 'ke-js-ver@test.local'),
  ('00000000-0000-0000-0000-0000000c5013', 'ke-home@test.local'),
  ('00000000-0000-0000-0000-0000000c5014', 'ke-js-name@test.local'),
  ('00000000-0000-0000-0000-0000000c5016', 'ke-js-revoke@test.local'),
  ('00000000-0000-0000-0000-0000000c5017', 'ke-js-approve@test.local'),
  ('00000000-0000-0000-0000-0000000c5018', 'ke-js-cred@test.local'),
  ('00000000-0000-0000-0000-0000000c5019', 'ke-js-cred2@test.local'),
  ('00000000-0000-0000-0000-0000000c5021', 'ke-r-legacy@test.local'),
  ('00000000-0000-0000-0000-0000000c5022', 'ke-r-legrej@test.local'),
  ('00000000-0000-0000-0000-0000000c5023', 'ke-r-idexp@test.local'),
  ('00000000-0000-0000-0000-0000000c5024', 'ke-r-roll@test.local'),
  ('00000000-0000-0000-0000-0000000c5025', 'ke-r-home@test.local'),
  ('00000000-0000-0000-0000-0000000c5031', 'ke-s-start@test.local'),
  ('00000000-0000-0000-0000-0000000c5032', 'ke-s-claim@test.local'),
  ('00000000-0000-0000-0000-0000000c5033', 'ke-s-fresh@test.local'),
  ('00000000-0000-0000-0000-0000000c5041', 'ke-l-js@test.local'),
  ('00000000-0000-0000-0000-0000000c5042', 'ke-l-emp@test.local'),
  ('00000000-0000-0000-0000-0000000c5043', 'ke-l-home@test.local'),
  ('00000000-0000-0000-0000-0000000c5044', 'ke-l-jsunv@test.local'),
  ('00000000-0000-0000-0000-0000000c5045', 'ke-l-homeunv@test.local'),
  ('00000000-0000-0000-0000-0000000c5046', 'ke-l-noyear@test.local'),
  ('00000000-0000-0000-0000-0000000c5101', 'ke-adm-js@test.local'),
  ('00000000-0000-0000-0000-0000000c5102', 'ke-adm-legacyperm@test.local'),
  ('00000000-0000-0000-0000-0000000c5103', 'ke-adm-none@test.local');

INSERT INTO public.users (id, email, role, subtype, name, is_verified, kyc_status, kyc_verified_at,
                          kyc_id_expires_on, verified_for_year, verification_expires_at) VALUES
  -- posting / applying
  ('00000000-0000-0000-0000-0000000c5001', 'ke-emp-unv@test.local',   'employer', NULL, 'Ke EmpUnv', false, 'none',     NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c5002', 'ke-emp-ver@test.local',   'employer', NULL, 'Ke EmpVer', true,  'verified', now() - interval '30 days', '2035-01-01', 2026, now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000c5003', 'ke-emp-exp@test.local',   'employer', NULL, 'Ke EmpExp', true,  'verified', now() - interval '400 days', '2035-01-01', 2025, now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000c5004', 'ke-emp-legacy@test.local','employer', NULL, 'Ke EmpLeg', true,  'legacy',   NULL, NULL, 2026, now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000c5011', 'ke-js-unv@test.local',    'user', 'jobseeker', 'Ke JsUnv', false, 'none',   NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c5012', 'ke-js-ver@test.local',    'user', 'jobseeker', 'Ke JsVer', true, 'verified', now() - interval '30 days', '2035-01-01', 2026, now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000c5013', 'ke-home@test.local',      'user', 'homeowner', 'Ke Home',  true, 'exempt',   NULL, NULL, NULL, NULL),
  -- name change
  ('00000000-0000-0000-0000-0000000c5014', 'ke-js-name@test.local',   'user', 'jobseeker', 'Ke Name',  true, 'verified', now() - interval '30 days', '2035-01-01', 2026, now() + interval '30 days'),
  -- reverification
  ('00000000-0000-0000-0000-0000000c5016', 'ke-js-revoke@test.local', 'user', 'jobseeker', 'Ke Revoke', true, 'verified', now() - interval '30 days', '2035-01-01', 2026, now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000c5017', 'ke-js-approve@test.local','user', 'jobseeker', 'Ke Approve', true, 'verified', now() - interval '30 days', '2035-01-01', 2026, now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000c5018', 'ke-js-cred@test.local',   'user', 'jobseeker', 'Ke Cred',  true, 'verified', now() - interval '30 days', '2035-01-01', 2026, now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000c5019', 'ke-js-cred2@test.local',  'user', 'jobseeker', 'Ke Cred2', false, 'none',    NULL, NULL, NULL, NULL),
  -- renewal
  ('00000000-0000-0000-0000-0000000c5021', 'ke-r-legacy@test.local',  'user', 'jobseeker', 'Ke RLegacy', true, 'legacy',  NULL, NULL, 2026, '2027-01-01 00:00:00+08'),
  ('00000000-0000-0000-0000-0000000c5022', 'ke-r-legrej@test.local',  'employer', NULL,    'Ke RLegRej', true, 'rejected', NULL, NULL, 2026, '2027-01-01 00:00:00+08'),
  ('00000000-0000-0000-0000-0000000c5023', 'ke-r-idexp@test.local',   'user', 'jobseeker', 'Ke RIdExp', true, 'verified', '2026-03-01 10:00:00+08', '2027-01-14', 2026, '2027-01-01 00:00:00+08'),
  ('00000000-0000-0000-0000-0000000c5024', 'ke-r-roll@test.local',    'employer', NULL,    'Ke RRoll',  true, 'verified', '2026-03-01 10:00:00+08', '2030-01-01', 2026, '2027-01-01 00:00:00+08'),
  ('00000000-0000-0000-0000-0000000c5025', 'ke-r-home@test.local',    'user', 'homeowner', 'Ke RHome',  true, 'exempt',   NULL, NULL, 2025, '2026-01-01 00:00:00+08'),
  -- stale processing
  ('00000000-0000-0000-0000-0000000c5031', 'ke-s-start@test.local',   'user', 'jobseeker', 'Ke SStart', true,  'processing', NULL, NULL, 2026, now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000c5032', 'ke-s-claim@test.local',   'user', 'jobseeker', 'Ke SClaim', false, 'processing', NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c5033', 'ke-s-fresh@test.local',   'user', 'jobseeker', 'Ke SFresh', false, 'processing', NULL, NULL, NULL, NULL),
  -- legacy marking
  ('00000000-0000-0000-0000-0000000c5041', 'ke-l-js@test.local',      'user', 'jobseeker', 'Ke LJs',    true,  'none', NULL, NULL, 2026, '2027-01-01 00:00:00+08'),
  ('00000000-0000-0000-0000-0000000c5042', 'ke-l-emp@test.local',     'employer', NULL,    'Ke LEmp',   true,  'none', NULL, NULL, 2026, '2027-01-01 00:00:00+08'),
  ('00000000-0000-0000-0000-0000000c5043', 'ke-l-home@test.local',    'user', 'homeowner', 'Ke LHome',  true,  'none', NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c5044', 'ke-l-jsunv@test.local',   'user', 'jobseeker', 'Ke LJsUnv', false, 'none', NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c5045', 'ke-l-homeunv@test.local', 'user', 'homeowner', 'Ke LHomeU', false, 'none', NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c5046', 'ke-l-noyear@test.local',  'user', 'jobseeker', 'Ke LNoYr',  true,  'none', NULL, NULL, NULL, NULL),
  -- admins
  ('00000000-0000-0000-0000-0000000c5101', 'ke-adm-js@test.local',    'admin', NULL, 'Ke AdmJs',   false, 'none', NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c5102', 'ke-adm-legacyperm@test.local', 'admin', NULL, 'Ke AdmLeg', false, 'none', NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c5103', 'ke-adm-none@test.local',  'admin', NULL, 'Ke AdmNone', false, 'none', NULL, NULL, NULL, NULL);

INSERT INTO public.admin_access (user_id, admin_level, permissions) VALUES
  ('00000000-0000-0000-0000-0000000c5101', 'sub-admin', ARRAY['reverify_jobseeker_profiles']),
  ('00000000-0000-0000-0000-0000000c5102', 'sub-admin', ARRAY['reverify_profiles']),
  ('00000000-0000-0000-0000-0000000c5103', 'sub-admin', ARRAY[]::text[]);

INSERT INTO public.jobseeker_profiles (id, first_name, middle_name, surname, is_verified, jobseeker_status,
                                       registration_complete, credentials_status, course_or_field,
                                       profile_modified_since_verification) VALUES
  ('00000000-0000-0000-0000-0000000c5011', 'Ke', NULL, 'JsUnv',  false, 'pending',  true, 'unreviewed', NULL, false),
  ('00000000-0000-0000-0000-0000000c5012', 'Ke', NULL, 'JsVer',  true,  'verified', true, 'verified',   NULL, false),
  ('00000000-0000-0000-0000-0000000c5014', 'Juan', 'Reyes', 'Cruz', true, 'verified', true, 'verified', NULL, false),
  ('00000000-0000-0000-0000-0000000c5016', 'Ke', NULL, 'Revoke', true,  'verified', true, 'verified',   NULL, false),
  ('00000000-0000-0000-0000-0000000c5017', 'Ke', NULL, 'Approve', true, 'verified', true, 'unreviewed', 'Nursing', true),
  ('00000000-0000-0000-0000-0000000c5018', 'Ke', NULL, 'Cred',   true,  'verified', true, 'verified',   'Nursing', false),
  ('00000000-0000-0000-0000-0000000c5019', 'Ke', NULL, 'Cred2',  false, 'pending',  true, 'rejected',   'Nursing', true),
  ('00000000-0000-0000-0000-0000000c5021', 'Ke', NULL, 'RLegacy', true, 'verified', true, 'verified',   NULL, false),
  ('00000000-0000-0000-0000-0000000c5023', 'Ke', NULL, 'RIdExp', true,  'verified', true, 'verified',   NULL, false),
  ('00000000-0000-0000-0000-0000000c5031', 'Ke', NULL, 'SStart', true,  'verified', true, 'verified',   NULL, false),
  ('00000000-0000-0000-0000-0000000c5032', 'Ke', NULL, 'SClaim', false, 'pending',  true, 'unreviewed', NULL, false),
  ('00000000-0000-0000-0000-0000000c5033', 'Ke', NULL, 'SFresh', false, 'pending',  true, 'unreviewed', NULL, false),
  ('00000000-0000-0000-0000-0000000c5041', 'Ke', NULL, 'LJs',    true,  'verified', true, 'unreviewed', NULL, false),
  ('00000000-0000-0000-0000-0000000c5044', 'Ke', NULL, 'LJsUnv', false, 'pending',  true, 'unreviewed', NULL, false),
  ('00000000-0000-0000-0000-0000000c5046', 'Ke', NULL, 'LNoYr',  true,  'verified', true, 'unreviewed', NULL, false);

INSERT INTO public.employer_profiles (id, company_name, business_reg_number, representative_name, is_verified, employer_status) VALUES
  ('00000000-0000-0000-0000-0000000c5001', 'Ke Unv Trading',  'REG-1', 'Ke Rep', false, 'pending'),
  ('00000000-0000-0000-0000-0000000c5002', 'Ke Ver Trading',  'REG-2', 'Ke Rep', true,  'approved'),
  ('00000000-0000-0000-0000-0000000c5003', 'Ke Exp Trading',  'REG-3', 'Ke Rep', true,  'approved'),
  ('00000000-0000-0000-0000-0000000c5004', 'Ke Legacy Trading', 'REG-4', 'Ke Rep', true, 'approved'),
  ('00000000-0000-0000-0000-0000000c5022', 'Ke LegRej Trading', 'REG-22', 'Ke Rep', true, 'approved'),
  ('00000000-0000-0000-0000-0000000c5024', 'Ke Roll Trading', 'REG-24', 'Ke Rep', true,  'approved'),
  ('00000000-0000-0000-0000-0000000c5042', 'Ke L Trading',    'REG-42', 'Ke Rep', true,  'approved');

INSERT INTO public.homeowner_profiles (id, full_name, is_verified, registration_complete) VALUES
  ('00000000-0000-0000-0000-0000000c5013', 'Ke Home',   true,  true),
  ('00000000-0000-0000-0000-0000000c5025', 'Ke RHome',  true,  true),
  ('00000000-0000-0000-0000-0000000c5043', 'Ke LHome',  true,  true),
  ('00000000-0000-0000-0000-0000000c5045', 'Ke LHomeU', false, true);

-- an open job by the verified employer
INSERT INTO public.job_postings (id, employer_id, title, status, vacancies)
VALUES ('00000000-0000-0000-0000-0000000c5901', '00000000-0000-0000-0000-0000000c5002', 'Ke Welder', 'open', 3);

-- ---------------------------------------------------------------------------
-- 0. Structure and grants
-- ---------------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  -- internal: nobody but the owner
  FOREACH f IN ARRAY ARRAY[
    'public.reset_expired_verifications_at(timestamptz)',
    'public.kyc__reclaim_stale(uuid)',
    'public.kyc__mark_legacy()',
    'public.kyc_name_change()'
  ] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE')
       OR has_function_privilege('service_role', f, 'EXECUTE') THEN
      RAISE EXCEPTION '% must be internal', f;
    END IF;
  END LOOP;
  -- the daily reset: service role only
  IF has_function_privilege('anon', 'public.reset_expired_verifications()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.reset_expired_verifications()', 'EXECUTE') THEN
    RAISE EXCEPTION 'reset_expired_verifications must not be client-callable';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.reset_expired_verifications()', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role must execute reset_expired_verifications';
  END IF;
  -- reverification: admins (authenticated), never anon
  IF has_function_privilege('anon', 'public.admin_process_reverification(uuid,text,text,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.admin_process_reverification(uuid,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'admin_process_reverification grants wrong';
  END IF;
  -- policies call it as the client
  IF NOT has_function_privilege('authenticated', 'public.is_identity_verified(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must execute is_identity_verified';
  END IF;
  -- every new/changed DEFINER function pins search_path
  IF EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname IN ('is_identity_verified', 'kyc_name_change', 'reset_expired_verifications',
                         'reset_expired_verifications_at', 'admin_process_reverification',
                         'kyc__reclaim_stale', 'kyc__mark_legacy', 'kyc_start_submission', 'kyc_claim_submission')
       AND (NOT p.prosecdef OR NOT coalesce(p.proconfig, '{}') @> ARRAY['search_path=public']))
  THEN
    RAISE EXCEPTION 'an enforcement function is not SECURITY DEFINER with search_path=public';
  END IF;
  -- triggers exist
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.jobseeker_profiles'::regclass AND tgname = 'trg_kyc_name_change')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.employer_profiles'::regclass AND tgname = 'trg_kyc_name_change') THEN
    RAISE EXCEPTION 'trg_kyc_name_change missing';
  END IF;
END $$;

-- kyc_name_norm mirrors normalizePersonName
DO $$
BEGIN
  IF public.kyc_name_norm('  Dela Cruz, Jr. ') <> 'dela cruz' THEN RAISE EXCEPTION 'norm 1: %', public.kyc_name_norm('  Dela Cruz, Jr. '); END IF;
  IF public.kyc_name_norm('Peña') <> 'pena' THEN RAISE EXCEPTION 'norm 2: %', public.kyc_name_norm('Peña'); END IF;
  IF public.kyc_name_norm('MARIA  CLARA-SANTOS iii') <> 'maria clara santos' THEN RAISE EXCEPTION 'norm 3: %', public.kyc_name_norm('MARIA  CLARA-SANTOS iii'); END IF;
  IF public.kyc_name_norm(NULL) <> '' OR public.kyc_name_norm('   ') <> '' THEN RAISE EXCEPTION 'norm 4'; END IF;
  IF public.kyc_name_norm('cruz ') <> public.kyc_name_norm('Cruz') THEN RAISE EXCEPTION 'norm 5'; END IF;
END $$;

-- is_identity_verified
DO $$
BEGIN
  IF NOT public.is_identity_verified('00000000-0000-0000-0000-0000000c5002') THEN RAISE EXCEPTION 'verified employer not identity-verified'; END IF;
  IF public.is_identity_verified('00000000-0000-0000-0000-0000000c5001') THEN RAISE EXCEPTION 'unverified employer identity-verified'; END IF;
  IF public.is_identity_verified('00000000-0000-0000-0000-0000000c5003') THEN RAISE EXCEPTION 'expired employer identity-verified'; END IF;
  IF NOT public.is_identity_verified('00000000-0000-0000-0000-0000000c5004') THEN RAISE EXCEPTION 'legacy employer not identity-verified'; END IF;
  IF public.is_identity_verified('00000000-0000-0000-0000-0000000c5013') THEN RAISE EXCEPTION 'exempt homeowner must not count as identity-verified'; END IF;
  IF public.is_identity_verified('00000000-0000-0000-0000-00000000ffff') THEN RAISE EXCEPTION 'missing user identity-verified'; END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. RLS: posting and applying need a verified identity
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5001","role":"authenticated"}';
DO $$
BEGIN
  INSERT INTO public.job_postings (employer_id, title) VALUES ('00000000-0000-0000-0000-0000000c5001', 'Unverified job');
  RAISE EXCEPTION 'NOERROR: unverified employer posted a job';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5003","role":"authenticated"}';
DO $$
BEGIN
  INSERT INTO public.job_postings (employer_id, title) VALUES ('00000000-0000-0000-0000-0000000c5003', 'Expired job');
  RAISE EXCEPTION 'NOERROR: expired employer posted a job';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5002","role":"authenticated"}';
INSERT INTO public.job_postings (employer_id, title) VALUES ('00000000-0000-0000-0000-0000000c5002', 'Verified job');
-- a verified employer still cannot post as someone else
DO $$
BEGIN
  INSERT INTO public.job_postings (employer_id, title) VALUES ('00000000-0000-0000-0000-0000000c5001', 'Spoofed job');
  RAISE EXCEPTION 'NOERROR: posted for another employer';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5011","role":"authenticated"}';
DO $$
BEGIN
  INSERT INTO public.applications (job_id, user_id) VALUES ('00000000-0000-0000-0000-0000000c5901', '00000000-0000-0000-0000-0000000c5011');
  RAISE EXCEPTION 'NOERROR: unverified jobseeker applied';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5013","role":"authenticated"}';
DO $$
BEGIN
  INSERT INTO public.applications (job_id, user_id) VALUES ('00000000-0000-0000-0000-0000000c5901', '00000000-0000-0000-0000-0000000c5013');
  RAISE EXCEPTION 'NOERROR: exempt homeowner applied';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5012","role":"authenticated"}';
INSERT INTO public.applications (job_id, user_id) VALUES ('00000000-0000-0000-0000-0000000c5901', '00000000-0000-0000-0000-0000000c5012');
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.job_postings WHERE employer_id = '00000000-0000-0000-0000-0000000c5002' AND title = 'Verified job') THEN
    RAISE EXCEPTION 'verified employer job missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.applications WHERE user_id = '00000000-0000-0000-0000-0000000c5012') THEN
    RAISE EXCEPTION 'verified jobseeker application missing';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Name change sends a verified user back to KYC
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5014","role":"authenticated"}';
-- whitespace / case only: still verified
UPDATE public.jobseeker_profiles SET surname = 'cruz ', first_name = ' JUAN' WHERE id = '00000000-0000-0000-0000-0000000c5014';
RESET ROLE;
DO $$
BEGIN
  IF NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5014')
     OR (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5014') <> 'verified' THEN
    RAISE EXCEPTION 'case/whitespace-only change dropped verification';
  END IF;
  IF EXISTS (SELECT 1 FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-0000000c5014' AND type = 'kyc_status') THEN
    RAISE EXCEPTION 'case/whitespace-only change notified the user';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5014","role":"authenticated"}';
UPDATE public.jobseeker_profiles SET surname = 'Santos' WHERE id = '00000000-0000-0000-0000-0000000c5014';
RESET ROLE;
DO $$
DECLARE u public.users; p public.jobseeker_profiles;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5014';
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5014';
  IF u.is_verified OR u.kyc_status <> 'required' THEN
    RAISE EXCEPTION 'name change: user must be unverified/required, got % / %', u.is_verified, u.kyc_status;
  END IF;
  IF p.is_verified OR p.jobseeker_status <> 'pending' OR p.surname <> 'Santos' THEN
    RAISE EXCEPTION 'name change: profile wrong: %', p;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.notifications
                  WHERE user_id = '00000000-0000-0000-0000-0000000c5014' AND type = 'kyc_status'
                    AND data ->> 'outcome' = 'required' AND data ->> 'reason' = 'name_changed') THEN
    RAISE EXCEPTION 'name change notification missing';
  END IF;
  IF coalesce(current_setting('peso.kyc_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'system flag leaked after name change';
  END IF;
END $$;

-- employer (legacy): company rename -> required
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5004","role":"authenticated"}';
UPDATE public.employer_profiles SET company_name = 'Ke Legacy Trading' WHERE id = '00000000-0000-0000-0000-0000000c5004';
RESET ROLE;
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5004') <> 'legacy' THEN
    RAISE EXCEPTION 'unchanged company name triggered re-KYC';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5004","role":"authenticated"}';
UPDATE public.employer_profiles SET company_name = 'Other Name Corp' WHERE id = '00000000-0000-0000-0000-0000000c5004';
RESET ROLE;
DO $$
DECLARE u public.users; e public.employer_profiles;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5004';
  SELECT * INTO e FROM public.employer_profiles WHERE id = '00000000-0000-0000-0000-0000000c5004';
  IF u.is_verified OR u.kyc_status <> 'required' OR e.is_verified OR e.employer_status <> 'pending' THEN
    RAISE EXCEPTION 'employer rename: user % / %, profile % / %', u.is_verified, u.kyc_status, e.is_verified, e.employer_status;
  END IF;
END $$;

-- an unverified user's name change does nothing
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5011","role":"authenticated"}';
UPDATE public.jobseeker_profiles SET surname = 'Different' WHERE id = '00000000-0000-0000-0000-0000000c5011';
RESET ROLE;
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5011') <> 'none'
     OR EXISTS (SELECT 1 FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-0000000c5011' AND type = 'kyc_status') THEN
    RAISE EXCEPTION 'unverified user name change changed KYC state';
  END IF;
END $$;

-- a name change voids a check in flight, whatever the verified state
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000c5015', 'ke-js-inflight@test.local'),
  ('00000000-0000-0000-0000-0000000c5020', 'ke-js-inflight-leg@test.local');
INSERT INTO public.users (id, email, role, subtype, name, is_verified, kyc_status, verified_for_year, verification_expires_at) VALUES
  ('00000000-0000-0000-0000-0000000c5015', 'ke-js-inflight@test.local',     'user', 'jobseeker', 'Ke Inflight', false, 'processing', NULL, NULL),
  ('00000000-0000-0000-0000-0000000c5020', 'ke-js-inflight-leg@test.local', 'user', 'jobseeker', 'Ke InfLeg',   true,  'processing', 2026, now() + interval '30 days');
INSERT INTO public.jobseeker_profiles (id, first_name, surname, is_verified, jobseeker_status, registration_complete) VALUES
  ('00000000-0000-0000-0000-0000000c5015', 'Juan', 'Cruz',  false, 'pending',  true),
  ('00000000-0000-0000-0000-0000000c5020', 'Ana',  'Reyes', true,  'verified', true);
INSERT INTO public.kyc_submissions (id, user_id, role, id_type, pose_challenge, challenge_expires_at, status,
                                    prior_kyc_status, created_at, claimed_at) VALUES
  ('00000000-0000-0000-0000-0000000c7015', '00000000-0000-0000-0000-0000000c5015', 'jobseeker', 'philsys', 'p',
   now() + interval '8 minutes', 'processing', 'none', now() - interval '2 minutes', now() - interval '1 minute'),
  ('00000000-0000-0000-0000-0000000c7020', '00000000-0000-0000-0000-0000000c5020', 'jobseeker', 'philsys', 'p',
   now() + interval '8 minutes', 'processing', 'legacy', now() - interval '2 minutes', now() - interval '1 minute');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5015","role":"authenticated"}';
UPDATE public.jobseeker_profiles SET first_name = 'Pedro', surname = 'Santos' WHERE id = '00000000-0000-0000-0000-0000000c5015';
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5020","role":"authenticated"}';
UPDATE public.jobseeker_profiles SET surname = 'Santos' WHERE id = '00000000-0000-0000-0000-0000000c5020';
RESET ROLE;
DO $$
DECLARE s public.kyc_submissions; u public.users;
BEGIN
  SELECT * INTO s FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000c7015';
  IF s.status <> 'error' OR s.reason_code <> 'name_changed' OR s.decided_at IS NULL THEN
    RAISE EXCEPTION 'in-flight check not closed on rename: %', s;
  END IF;
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5015';
  IF u.kyc_status <> 'none' OR u.is_verified THEN
    RAISE EXCEPTION 'unverified in-flight rename: user % / %', u.is_verified, u.kyc_status;
  END IF;
  -- legacy user checking at the time: closed, and sent to KYC
  SELECT * INTO s FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000c7020';
  IF s.status <> 'error' OR s.reason_code <> 'name_changed' THEN
    RAISE EXCEPTION 'legacy in-flight check not closed on rename: %', s;
  END IF;
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5020';
  IF u.kyc_status <> 'required' OR u.is_verified THEN
    RAISE EXCEPTION 'legacy in-flight rename: user % / %', u.is_verified, u.kyc_status;
  END IF;
  IF coalesce(current_setting('peso.kyc_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'system flag leaked after in-flight rename';
  END IF;
END $$;
-- the checker's late approval is refused and verifies nobody
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
BEGIN
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000c7015', 'approved', 'ok', NULL,
    '{"id_number":"1234-5678-9012","full_name":"JUAN CRUZ"}', '{}', '2030-01-01');
  RAISE EXCEPTION 'NOERROR: late approval of a renamed user applied';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE 'kyc_not_processing%' THEN RAISE EXCEPTION 'expected kyc_not_processing, got %', SQLERRM; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5015')
     OR (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5015') = 'verified' THEN
    RAISE EXCEPTION 'renamed user ended verified';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Credential edits send the credentials back to review
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5018","role":"authenticated"}';
UPDATE public.jobseeker_profiles SET course_or_field = 'Civil Engineering' WHERE id = '00000000-0000-0000-0000-0000000c5018';
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5019","role":"authenticated"}';
UPDATE public.jobseeker_profiles SET course_or_field = 'Civil Engineering' WHERE id = '00000000-0000-0000-0000-0000000c5019';
RESET ROLE;
DO $$
DECLARE p public.jobseeker_profiles;
BEGIN
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5018';
  IF p.credentials_status <> 'unreviewed' OR NOT p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'credential edit: expected unreviewed + flagged, got % / %', p.credentials_status, p.profile_modified_since_verification;
  END IF;
  -- identity is untouched by a credential edit
  IF NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5018') THEN
    RAISE EXCEPTION 'credential edit unverified the user';
  END IF;
  -- an already-flagged / unverified profile with reviewed credentials goes back to unreviewed too
  IF (SELECT credentials_status FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5019') <> 'unreviewed' THEN
    RAISE EXCEPTION 'credential edit of a rejected review kept the old status';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. admin_process_reverification: per-role permission, revoke -> required,
--    approve -> credentials verified
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5103","role":"authenticated"}';
DO $$
BEGIN
  PERFORM public.admin_process_reverification('00000000-0000-0000-0000-0000000c5016', 'jobseeker', 'revoke', 'x');
  RAISE EXCEPTION 'NOERROR: admin without reverify permission revoked';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5101","role":"authenticated"}';
DO $$
BEGIN
  -- c5101 has reverify_jobseeker_profiles only
  BEGIN
    PERFORM public.admin_process_reverification('00000000-0000-0000-0000-0000000c5002', 'employer', 'revoke', 'x');
    RAISE EXCEPTION 'NOERROR: revoked an employer without reverify_employer_profiles';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM public.admin_process_reverification('00000000-0000-0000-0000-0000000c5016', 'jobseeker', 'revoke', 'Documents expired');
END $$;
-- the legacy umbrella permission still covers both roles
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5102","role":"authenticated"}';
SELECT public.admin_process_reverification('00000000-0000-0000-0000-0000000c5017', 'jobseeker', 'approve');
RESET ROLE;
DO $$
DECLARE u public.users; p public.jobseeker_profiles;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5016';
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5016';
  IF u.is_verified OR u.kyc_status <> 'required' OR p.is_verified OR p.jobseeker_status <> 'pending' THEN
    RAISE EXCEPTION 'revoke: user % / %, profile % / %', u.is_verified, u.kyc_status, p.is_verified, p.jobseeker_status;
  END IF;
  IF NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5002') THEN
    RAISE EXCEPTION 'refused revoke still changed the employer';
  END IF;
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5017';
  IF p.credentials_status <> 'verified' OR p.credentials_reviewed_by <> '00000000-0000-0000-0000-0000000c5102'
     OR p.credentials_reviewed_at IS NULL OR p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'approve: credentials not verified: %', p;
  END IF;
  IF coalesce(current_setting('peso.kyc_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'system flag leaked after reverification';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Stale 'processing' attempts are reclaimed (never a lock-out)
-- ---------------------------------------------------------------------------
INSERT INTO public.kyc_submissions (id, user_id, role, id_type, pose_challenge, challenge_expires_at, status,
                                    prior_kyc_status, created_at, claimed_at) VALUES
  -- c5031: legacy user whose check hung 25 minutes ago
  ('00000000-0000-0000-0000-0000000c7031', '00000000-0000-0000-0000-0000000c5031', 'jobseeker', 'philsys', 'p',
   now() - interval '20 minutes', 'processing', 'legacy', now() - interval '30 minutes', now() - interval '25 minutes'),
  -- c5032: a hung row from before claimed_at existed (falls back to created_at) + a fresh upload
  ('00000000-0000-0000-0000-0000000c7032', '00000000-0000-0000-0000-0000000c5032', 'jobseeker', 'philsys', 'p',
   now() - interval '10 minutes', 'processing', 'rejected', now() - interval '20 minutes', NULL),
  ('00000000-0000-0000-0000-0000000c7033', '00000000-0000-0000-0000-0000000c5032', 'jobseeker', 'philsys', 'p',
   now() + interval '9 minutes', 'awaiting_upload', NULL, now() - interval '1 minute', NULL),
  -- c5033: claimed 4 minutes ago - still genuinely in flight
  ('00000000-0000-0000-0000-0000000c7034', '00000000-0000-0000-0000-0000000c5033', 'jobseeker', 'philsys', 'p',
   now() + interval '5 minutes', 'processing', 'none', now() - interval '5 minutes', now() - interval '4 minutes');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5031","role":"authenticated"}';
SELECT set_config('test.s31', (SELECT submission_id::text FROM public.kyc_start_submission('jobseeker', 'philsys')), true);
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5033","role":"authenticated"}';
DO $$
BEGIN
  PERFORM public.kyc_start_submission('jobseeker', 'philsys');
  RAISE EXCEPTION 'NOERROR: start allowed while a fresh attempt is processing';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
  IF SQLERRM <> 'kyc_in_progress' THEN RAISE EXCEPTION 'expected kyc_in_progress, got %', SQLERRM; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
BEGIN
  IF NOT public.kyc_claim_submission('00000000-0000-0000-0000-0000000c7033') THEN
    RAISE EXCEPTION 'claim blocked by a stale processing attempt';
  END IF;
END $$;
RESET ROLE;
DO $$
DECLARE s public.kyc_submissions;
BEGIN
  SELECT * INTO s FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000c7031';
  IF s.status <> 'error' OR s.reason_code <> 'stale_processing' OR s.decided_at IS NULL OR coalesce(s.user_message, '') = '' THEN
    RAISE EXCEPTION 'stale row (start) not closed: %', s;
  END IF;
  IF current_setting('test.s31', true) IS NULL OR current_setting('test.s31') = '' THEN
    RAISE EXCEPTION 'start after a stale attempt returned nothing';
  END IF;
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5031') <> 'legacy'
     OR NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5031') THEN
    RAISE EXCEPTION 'stale reclaim (start) did not restore legacy: %',
      (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5031');
  END IF;

  SELECT * INTO s FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000c7032';
  IF s.status <> 'error' OR s.reason_code <> 'stale_processing' THEN
    RAISE EXCEPTION 'stale row (claim) not closed: %', s;
  END IF;
  SELECT * INTO s FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000c7033';
  IF s.status <> 'processing' OR s.prior_kyc_status <> 'rejected' OR s.claimed_at IS NULL THEN
    RAISE EXCEPTION 'claim after reclaim wrong (prior must be the restored status): %', s;
  END IF;

  SELECT * INTO s FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000c7034';
  IF s.status <> 'processing' THEN RAISE EXCEPTION 'a fresh processing attempt was reclaimed'; END IF;
  IF coalesce(current_setting('peso.kyc_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'system flag leaked after reclaim';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Legacy marking (kyc__mark_legacy, run once by the migration)
-- ---------------------------------------------------------------------------
SELECT public.kyc__mark_legacy();
DO $$
DECLARE u public.users; y int := extract(year FROM now() AT TIME ZONE 'Asia/Manila')::int;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5041';
  IF u.kyc_status <> 'legacy' OR NOT u.is_verified OR u.verification_expires_at <> '2027-02-01 00:00:00+08'::timestamptz THEN
    RAISE EXCEPTION 'legacy jobseeker: %', u;
  END IF;
  IF (SELECT credentials_status FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5041') <> 'verified' THEN
    RAISE EXCEPTION 'legacy jobseeker credentials not verified';
  END IF;
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5042') <> 'legacy' THEN
    RAISE EXCEPTION 'verified employer not legacy';
  END IF;
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5043') <> 'exempt' THEN
    RAISE EXCEPTION 'verified homeowner not exempt';
  END IF;
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5044') <> 'none'
     OR (SELECT credentials_status FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5044') <> 'unreviewed' THEN
    RAISE EXCEPTION 'unverified jobseeker was marked';
  END IF;
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5045') <> 'none' THEN
    RAISE EXCEPTION 'unverified homeowner was marked';
  END IF;
  -- no year on record: the current Manila year, so the window ends Feb 1 next year
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5046';
  IF u.kyc_status <> 'legacy' OR u.verified_for_year <> y
     OR u.verification_expires_at <> make_timestamptz(y + 1, 2, 1, 0, 0, 0, 'Asia/Manila') THEN
    RAISE EXCEPTION 'legacy without a year: %', u;
  END IF;
  -- KYC outcomes already recorded are kept
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5012') <> 'verified' THEN
    RAISE EXCEPTION 'marking overwrote a KYC-verified user';
  END IF;
END $$;
-- re-running never re-approves credentials edited since
UPDATE public.jobseeker_profiles SET credentials_status = 'unreviewed' WHERE id = '00000000-0000-0000-0000-0000000c5041';
SELECT public.kyc__mark_legacy();
DO $$
BEGIN
  IF (SELECT credentials_status FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5041') <> 'unreviewed' THEN
    RAISE EXCEPTION 'second marking re-approved credentials';
  END IF;
  IF coalesce(current_setting('peso.kyc_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'system flag leaked after marking';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Renewal (reset_expired_verifications_at)
-- ---------------------------------------------------------------------------
-- Jan 15 (Manila): legacy users keep access; expired ID -> required;
-- verified with last year's year and a valid ID -> rolled forward.
SELECT public.reset_expired_verifications_at('2027-01-15 10:00:00+08');
DO $$
DECLARE u public.users;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5021';
  IF NOT u.is_verified OR u.kyc_status <> 'legacy' THEN RAISE EXCEPTION 'Jan 15: legacy lost access: %', u.kyc_status; END IF;
  IF u.verification_expires_at <> '2027-02-01 00:00:00+08'::timestamptz THEN
    RAISE EXCEPTION 'Jan 15: legacy access must run to Feb 1 Manila, got %', u.verification_expires_at;
  END IF;
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5022';
  IF NOT u.is_verified OR u.kyc_status <> 'rejected' THEN RAISE EXCEPTION 'Jan 15: rejected legacy lost access early'; END IF;

  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5023';
  IF u.is_verified OR u.kyc_status <> 'required' OR u.verification_expired_at <> '2027-01-15 10:00:00+08'::timestamptz THEN
    RAISE EXCEPTION 'Jan 15: expired ID must be required: %', u;
  END IF;
  IF (SELECT is_verified FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5023')
     OR (SELECT jobseeker_status FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5023') <> 'expired' THEN
    RAISE EXCEPTION 'Jan 15: expired ID profile not expired';
  END IF;

  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5024';
  IF NOT u.is_verified OR u.kyc_status <> 'verified' OR u.verified_for_year <> 2027
     OR u.verification_expires_at <> '2028-01-01 00:00:00+08'::timestamptz THEN
    RAISE EXCEPTION 'Jan 15: verified user not rolled forward: %', u;
  END IF;
  IF (SELECT verified_for_year FROM public.employer_profiles WHERE id = '00000000-0000-0000-0000-0000000c5024') <> 2027
     OR NOT (SELECT is_verified FROM public.employer_profiles WHERE id = '00000000-0000-0000-0000-0000000c5024') THEN
    RAISE EXCEPTION 'Jan 15: employer profile not rolled forward';
  END IF;

  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5025';
  IF NOT u.is_verified OR u.kyc_status <> 'exempt' OR u.verified_for_year <> 2025 THEN
    RAISE EXCEPTION 'homeowners must never be reset: %', u;
  END IF;
  IF coalesce(current_setting('peso.kyc_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'system flag leaked after reset';
  END IF;
END $$;

-- Jan 31, 23:59 Manila: still inside the legacy window
SELECT public.reset_expired_verifications_at('2027-01-31 23:59:00+08');
DO $$
BEGIN
  IF NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5021') THEN
    RAISE EXCEPTION 'Jan 31: legacy lost access';
  END IF;
END $$;

-- Feb 1 Manila: legacy (and legacy later rejected) -> required, profile expired
DO $$
DECLARE n int; u public.users;
BEGIN
  n := public.reset_expired_verifications_at('2027-02-01 00:00:01+08');
  IF n < 2 THEN RAISE EXCEPTION 'Feb 1: expected at least 2 users reset, got %', n; END IF;
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5021';
  IF u.is_verified OR u.kyc_status <> 'required' THEN RAISE EXCEPTION 'Feb 1: legacy still verified: %', u; END IF;
  IF (SELECT jobseeker_status FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5021') <> 'expired'
     OR (SELECT is_verified FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c5021') THEN
    RAISE EXCEPTION 'Feb 1: legacy profile not expired';
  END IF;
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5022';
  IF u.is_verified OR u.kyc_status <> 'required' THEN RAISE EXCEPTION 'Feb 1: rejected legacy still verified: %', u; END IF;
  IF (SELECT employer_status FROM public.employer_profiles WHERE id = '00000000-0000-0000-0000-0000000c5022') <> 'expired' THEN
    RAISE EXCEPTION 'Feb 1: rejected legacy employer profile not expired';
  END IF;
  -- the KYC-verified, rolled-forward user is untouched
  IF NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c5024') THEN
    RAISE EXCEPTION 'Feb 1: KYC-verified user reset';
  END IF;
  -- idempotent: a second run at the same moment changes nothing
  n := public.reset_expired_verifications_at('2027-02-01 00:00:01+08');
  IF n <> 0 THEN RAISE EXCEPTION 'second run reset % users', n; END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 8. The no-argument reset (service role) runs at now()
-- ---------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
SELECT public.reset_expired_verifications();
RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c5012","role":"authenticated"}';
DO $$
BEGIN
  PERFORM public.reset_expired_verifications();
  RAISE EXCEPTION 'NOERROR: client ran the reset';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
DO $$
BEGIN
  PERFORM public.reset_expired_verifications_at(now() + interval '5 years');
  RAISE EXCEPTION 'NOERROR: client ran the reset at a chosen time';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;

ROLLBACK;
