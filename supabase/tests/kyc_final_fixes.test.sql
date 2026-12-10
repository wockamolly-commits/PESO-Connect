-- KYC final-review fixes (migrations 202612100001-0003). LOCAL database only.
--   docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/kyc_final_fixes.test.sql
-- Everything runs in one transaction and is rolled back.
--
--  1. legacy access survives repeated rejections (auto and admin) until the deadline
--  2. kyc_status notifications say who decided (source auto / admin)
--  3. users name columns are watched; employer_name / applicant_name are server-set
--  4. image retention: abandoned attempts closed, purge candidates, failure ordering
--  5. kyc__assert_insert_policies refuses extra permissive INSERT/ALL policies
BEGIN;

-- These fixtures insert public.users rows themselves; drop the signup trigger
-- (202612100004) for this transaction only, it comes back on ROLLBACK.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- The production "send-notification-email" webhook trigger must never fire
-- from a test. Switched off for this transaction only (rolled back).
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
  ('00000000-0000-0000-0000-0000000c7001', 'kf-legacy@test.local'),
  ('00000000-0000-0000-0000-0000000c7002', 'kf-plain@test.local'),
  ('00000000-0000-0000-0000-0000000c7003', 'kf-js-name@test.local'),
  ('00000000-0000-0000-0000-0000000c7004', 'kf-emp-name@test.local'),
  ('00000000-0000-0000-0000-0000000c7005', 'kf-js-split@test.local'),
  ('00000000-0000-0000-0000-0000000c7006', 'kf-home@test.local'),
  ('00000000-0000-0000-0000-0000000c7007', 'kf-emp-post@test.local'),
  ('00000000-0000-0000-0000-0000000c7008', 'kf-js-apply@test.local'),
  ('00000000-0000-0000-0000-0000000c7009', 'kf-emp-noprof@test.local'),
  ('00000000-0000-0000-0000-0000000c7010', 'kf-purge@test.local'),
  ('00000000-0000-0000-0000-0000000c7011', 'kf-emp-same@test.local'),
  ('00000000-0000-0000-0000-0000000c7101', 'kf-admin@test.local');

INSERT INTO public.users (id, email, role, subtype, name, first_name, middle_name, surname,
                          is_verified, kyc_status, kyc_verified_at, kyc_id_expires_on,
                          verified_for_year, verification_expires_at) VALUES
  ('00000000-0000-0000-0000-0000000c7001', 'kf-legacy@test.local',     'user', 'jobseeker', 'Kf Legacy', 'Kf', NULL, 'Legacy',
     true,  'legacy',   NULL, NULL, extract(year FROM now() AT TIME ZONE 'Asia/Manila')::int, now() + interval '60 days'),
  ('00000000-0000-0000-0000-0000000c7002', 'kf-plain@test.local',      'user', 'jobseeker', 'Kf Plain', 'Kf', NULL, 'Plain',
     false, 'none',     NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c7003', 'kf-js-name@test.local',    'user', 'jobseeker', 'Juan Dela Cruz', 'Juan', 'Dela', 'Cruz',
     true,  'verified', now() - interval '10 days', '2035-01-01', 2026, now() + interval '60 days'),
  ('00000000-0000-0000-0000-0000000c7004', 'kf-emp-name@test.local',   'employer', NULL,    'Rep Person', NULL, NULL, NULL,
     true,  'verified', now() - interval '10 days', '2035-01-01', 2026, now() + interval '60 days'),
  ('00000000-0000-0000-0000-0000000c7005', 'kf-js-split@test.local',   'user', 'jobseeker', 'Ana Reyes', NULL, NULL, NULL,
     true,  'legacy',   NULL, NULL, 2099, now() + interval '60 days'),  -- far deadline: untouched by the reset in 1e
  ('00000000-0000-0000-0000-0000000c7006', 'kf-home@test.local',       'user', 'homeowner', 'Kf Home', NULL, NULL, NULL,
     true,  'exempt',   NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c7007', 'kf-emp-post@test.local',   'employer', NULL,    'Post Person', NULL, NULL, NULL,
     true,  'verified', now() - interval '10 days', '2035-01-01', 2026, now() + interval '60 days'),
  ('00000000-0000-0000-0000-0000000c7008', 'kf-js-apply@test.local',   'user', 'jobseeker', 'Display Override', 'Maria', 'Santos', 'Lopez',
     true,  'verified', now() - interval '10 days', '2035-01-01', 2026, now() + interval '60 days'),
  ('00000000-0000-0000-0000-0000000c7009', 'kf-emp-noprof@test.local', 'employer', NULL,    'No Profile Co', NULL, NULL, NULL,
     true,  'verified', now() - interval '10 days', '2035-01-01', 2026, now() + interval '60 days'),
  ('00000000-0000-0000-0000-0000000c7010', 'kf-purge@test.local',      'user', 'jobseeker', 'Kf Purge', NULL, NULL, NULL,
     false, 'none',     NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-0000000c7011', 'kf-emp-same@test.local',   'employer', NULL,    'Same Rep', NULL, NULL, NULL,
     true,  'verified', now() - interval '10 days', '2035-01-01', 2026, now() + interval '60 days'),
  ('00000000-0000-0000-0000-0000000c7101', 'kf-admin@test.local',      'admin', NULL,       'Kf Admin', NULL, NULL, NULL,
     false, 'none',     NULL, NULL, NULL, NULL);

INSERT INTO public.admin_access (user_id, admin_level, permissions) VALUES
  ('00000000-0000-0000-0000-0000000c7101', 'sub-admin', ARRAY['review_kyc']);

INSERT INTO public.jobseeker_profiles (id, first_name, middle_name, surname, is_verified, jobseeker_status, registration_complete) VALUES
  ('00000000-0000-0000-0000-0000000c7001', 'Kf',    NULL,     'Legacy', true,  'verified', true),
  ('00000000-0000-0000-0000-0000000c7002', 'Kf',    NULL,     'Plain',  false, 'pending',  true),
  ('00000000-0000-0000-0000-0000000c7003', 'Juan',  'Dela',   'Cruz',   true,  'verified', true),
  ('00000000-0000-0000-0000-0000000c7005', 'Ana',   NULL,     'Reyes',  true,  'verified', true),
  ('00000000-0000-0000-0000-0000000c7008', 'Maria', 'Santos', 'Lopez',  true,  'verified', true),
  ('00000000-0000-0000-0000-0000000c7010', 'Kf',    NULL,     'Purge',  false, 'pending',  true);

INSERT INTO public.employer_profiles (id, company_name, owner_name, representative_name, is_verified, employer_status) VALUES
  ('00000000-0000-0000-0000-0000000c7004', 'Kf Name Trading', 'Kf Owner', 'Rep Person', true, 'approved'),
  ('00000000-0000-0000-0000-0000000c7007', 'Kf Post Trading', 'Kf Owner', 'Post Person', true, 'approved'),
  ('00000000-0000-0000-0000-0000000c7011', 'Kf Same Trading', 'Kf Owner', 'Same Rep',   true, 'approved');

-- ===========================================================================
-- 1. Legacy access survives repeated rejections
-- ===========================================================================
INSERT INTO public.kyc_submissions (id, user_id, role, id_type, pose_challenge, challenge_expires_at, status) VALUES
  ('00000000-0000-0000-0000-0000000d7001', '00000000-0000-0000-0000-0000000c7001', 'jobseeker', 'philsys', 'pose', now() + interval '5 minutes', 'awaiting_upload'),
  ('00000000-0000-0000-0000-0000000d7002', '00000000-0000-0000-0000-0000000c7001', 'jobseeker', 'philsys', 'pose', now() + interval '5 minutes', 'awaiting_upload'),
  ('00000000-0000-0000-0000-0000000d7003', '00000000-0000-0000-0000-0000000c7001', 'jobseeker', 'philsys', 'pose', now() + interval '5 minutes', 'awaiting_upload'),
  ('00000000-0000-0000-0000-0000000d7004', '00000000-0000-0000-0000-0000000c7002', 'jobseeker', 'philsys', 'pose', now() + interval '5 minutes', 'awaiting_upload');

SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
DECLARE u record; p record;
BEGIN
  -- first attempt: auto-rejected
  IF NOT public.kyc_claim_submission('00000000-0000-0000-0000-0000000d7001') THEN
    RAISE EXCEPTION '1a: claim failed';
  END IF;
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000d7001', 'rejected', 'name_mismatch',
                                    'Name on ID does not match', '{}', '{}', NULL);
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7001';
  IF u.kyc_status <> 'rejected' OR NOT u.is_verified THEN
    RAISE EXCEPTION '1a: legacy user after first rejection: status % verified %', u.kyc_status, u.is_verified;
  END IF;

  -- second attempt: claimed while kyc_status is 'rejected', rejected again
  IF NOT public.kyc_claim_submission('00000000-0000-0000-0000-0000000d7002') THEN
    RAISE EXCEPTION '1b: claim failed';
  END IF;
  IF (SELECT prior_kyc_status FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000d7002') <> 'rejected' THEN
    RAISE EXCEPTION '1b: expected prior_kyc_status rejected (the case the old code got wrong)';
  END IF;
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000d7002', 'rejected', 'name_mismatch',
                                    'Name on ID does not match', '{}', '{}', NULL);
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7001';
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c7001';
  IF NOT u.is_verified OR NOT p.is_verified THEN
    RAISE EXCEPTION '1b: legacy user lost access on the second rejection (users %, profile %)', u.is_verified, p.is_verified;
  END IF;
  IF NOT public.is_identity_verified('00000000-0000-0000-0000-0000000c7001') THEN
    RAISE EXCEPTION '1b: legacy user should still pass is_identity_verified before the deadline';
  END IF;

  -- third attempt: goes to review
  IF NOT public.kyc_claim_submission('00000000-0000-0000-0000-0000000d7003') THEN
    RAISE EXCEPTION '1c: claim failed';
  END IF;
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000d7003', 'needs_review', 'low_confidence',
                                    NULL, '{}', '{}', NULL);

  -- control: a never-verified user is unverified by a rejection
  IF NOT public.kyc_claim_submission('00000000-0000-0000-0000-0000000d7004') THEN
    RAISE EXCEPTION '1d: claim failed';
  END IF;
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000d7004', 'rejected', 'name_mismatch',
                                    'Name on ID does not match', '{}', '{}', NULL);
  IF (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7002') THEN
    RAISE EXCEPTION '1d: a non-legacy user must stay unverified';
  END IF;
END $$;
RESET ROLE;

-- admin rejects the review: the legacy user still keeps access
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c7101","role":"authenticated"}';
SELECT public.admin_kyc_decide('00000000-0000-0000-0000-0000000d7003', 'reject', 'Blurry photo');
RESET ROLE;

DO $$
DECLARE u record;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7001';
  IF u.kyc_status <> 'rejected' OR NOT u.is_verified THEN
    RAISE EXCEPTION '1e: admin rejection removed legacy access (status %, verified %)', u.kyc_status, u.is_verified;
  END IF;
  -- after the deadline the daily reset still removes it
  IF public.reset_expired_verifications_at(make_timestamptz(u.verified_for_year + 1, 2, 1, 0, 0, 1, 'Asia/Manila')) < 1 THEN
    RAISE EXCEPTION '1e: reset removed nobody';
  END IF;
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7001';
  IF u.is_verified OR u.kyc_status <> 'required' THEN
    RAISE EXCEPTION '1e: rejected legacy user kept access after the deadline (status %, verified %)', u.kyc_status, u.is_verified;
  END IF;
END $$;

-- ===========================================================================
-- 2. kyc_status notifications say who decided
-- ===========================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.notifications
                  WHERE user_id = '00000000-0000-0000-0000-0000000c7002' AND type = 'kyc_status'
                    AND data ->> 'source' = 'auto' AND data ->> 'outcome' = 'rejected'
                    AND data ->> 'submission_id' = '00000000-0000-0000-0000-0000000d7004') THEN
    RAISE EXCEPTION '2a: checker notification should carry source auto';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.notifications
                  WHERE user_id = '00000000-0000-0000-0000-0000000c7001' AND type = 'kyc_status'
                    AND data ->> 'source' = 'admin' AND data ->> 'outcome' = 'rejected'
                    AND message = 'Blurry photo') THEN
    RAISE EXCEPTION '2b: admin decision notification should carry source admin and the reason';
  END IF;
  IF (SELECT count(*) FROM public.notifications
       WHERE user_id = '00000000-0000-0000-0000-0000000c7001' AND type = 'kyc_status' AND data ->> 'source' = 'admin') <> 1 THEN
    RAISE EXCEPTION '2c: exactly one admin-sourced notification expected';
  END IF;
END $$;

-- ===========================================================================
-- 3. Names
-- ===========================================================================
-- 3a. jobseeker: the profile edit page rewrites users names to the same name
--     (another spelling of it) -> nothing happens
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c7003","role":"authenticated"}';
UPDATE public.users SET name = 'JUAN  dela cruz', first_name = 'Juan', middle_name = 'Dela', surname = 'Cruz'
 WHERE id = '00000000-0000-0000-0000-0000000c7003';
UPDATE public.users SET name = 'Juan D. Cruz' WHERE id = '00000000-0000-0000-0000-0000000c7003';
RESET ROLE;
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7003') <> 'verified'
     OR NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7003') THEN
    RAISE EXCEPTION '3a: a profile-consistent users.name must not trigger re-KYC';
  END IF;
END $$;

-- 3b. jobseeker: users.name set to someone else -> KYC required, unverified, notified
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c7003","role":"authenticated"}';
UPDATE public.users SET name = 'Manny Pacquiao' WHERE id = '00000000-0000-0000-0000-0000000c7003';
RESET ROLE;
DO $$
DECLARE u record; p record;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7003';
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c7003';
  IF u.kyc_status <> 'required' OR u.is_verified OR p.is_verified OR p.jobseeker_status <> 'pending' THEN
    RAISE EXCEPTION '3b: users.name rename not caught (status %, users %, profile % %)',
      u.kyc_status, u.is_verified, p.is_verified, p.jobseeker_status;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = u.id AND type = 'kyc_status'
                    AND data ->> 'reason' = 'name_changed') THEN
    RAISE EXCEPTION '3b: name-change notification missing';
  END IF;
END $$;

-- 3c. employer: users.name = company_name / rep name (EmployerProfileEdit) is fine,
--     anything else is a rename
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c7004","role":"authenticated"}';
UPDATE public.users SET name = 'Kf Name Trading' WHERE id = '00000000-0000-0000-0000-0000000c7004';
RESET ROLE;
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7004') <> 'verified' THEN
    RAISE EXCEPTION '3c: users.name = company_name must not trigger re-KYC';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c7004","role":"authenticated"}';
UPDATE public.users SET name = 'Jollibee Foods Corporation' WHERE id = '00000000-0000-0000-0000-0000000c7004';
RESET ROLE;
DO $$
DECLARE u record; e record;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7004';
  SELECT * INTO e FROM public.employer_profiles WHERE id = '00000000-0000-0000-0000-0000000c7004';
  IF u.kyc_status <> 'required' OR u.is_verified OR e.is_verified OR e.employer_status <> 'pending' THEN
    RAISE EXCEPTION '3c: employer users.name rename not caught (status %, users %, profile % %)',
      u.kyc_status, u.is_verified, e.is_verified, e.employer_status;
  END IF;
END $$;

-- 3d. split columns: filling them in with the profile's names is fine (legacy
--     row had NULLs); a different first_name is a rename
UPDATE public.users SET first_name = 'Ana', surname = 'Reyes' WHERE id = '00000000-0000-0000-0000-0000000c7005';
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7005') <> 'legacy' THEN
    RAISE EXCEPTION '3d: users split names equal to the profile must not trigger re-KYC';
  END IF;
END $$;
UPDATE public.users SET first_name = 'Anabelle' WHERE id = '00000000-0000-0000-0000-0000000c7005';
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7005') <> 'required'
     OR (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7005') THEN
    RAISE EXCEPTION '3d: users.first_name rename of a legacy user not caught';
  END IF;
END $$;

-- 3e. homeowners and admins are not affected
UPDATE public.users SET name = 'Someone Else' WHERE id IN ('00000000-0000-0000-0000-0000000c7006', '00000000-0000-0000-0000-0000000c7101');
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7006') <> 'exempt'
     OR NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7006')
     OR (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7101') <> 'none' THEN
    RAISE EXCEPTION '3e: homeowner/admin rename must not change KYC state';
  END IF;
END $$;

-- 3f. job_postings.employer_name is the company name, whatever the client sends
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c7007","role":"authenticated"}';
INSERT INTO public.job_postings (id, employer_id, employer_name, title, status, vacancies)
VALUES ('00000000-0000-0000-0000-0000000e7001', '00000000-0000-0000-0000-0000000c7007', 'Jollibee Foods Corporation',
        'Kf Cook', 'open', 2);
UPDATE public.job_postings SET employer_name = 'San Miguel Corporation', title = 'Kf Head Cook'
 WHERE id = '00000000-0000-0000-0000-0000000e7001';
RESET ROLE;
DO $$
BEGIN
  IF (SELECT employer_name FROM public.job_postings WHERE id = '00000000-0000-0000-0000-0000000e7001') <> 'Kf Post Trading' THEN
    RAISE EXCEPTION '3f: employer_name should be the company name, got %',
      (SELECT employer_name FROM public.job_postings WHERE id = '00000000-0000-0000-0000-0000000e7001');
  END IF;
END $$;

-- employer without a profile row: falls back to users.name (the old client value)
INSERT INTO public.job_postings (id, employer_id, employer_name, title, status, vacancies)
VALUES ('00000000-0000-0000-0000-0000000e7002', '00000000-0000-0000-0000-0000000c7009', 'Fake Co', 'Kf Job', 'open', 1);
DO $$
BEGIN
  IF (SELECT employer_name FROM public.job_postings WHERE id = '00000000-0000-0000-0000-0000000e7002') <> 'No Profile Co' THEN
    RAISE EXCEPTION '3f: employer_name fallback should be users.name';
  END IF;
END $$;

-- 3g. applications.applicant_name is the jobseeker's profile name
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c7008","role":"authenticated"}';
INSERT INTO public.applications (id, job_id, user_id, applicant_name, job_title)
VALUES ('00000000-0000-0000-0000-0000000f7001', '00000000-0000-0000-0000-0000000e7001',
        '00000000-0000-0000-0000-0000000c7008', 'Manny Pacquiao', 'Kf Head Cook');
UPDATE public.applications SET applicant_name = 'Someone Else' WHERE id = '00000000-0000-0000-0000-0000000f7001';
RESET ROLE;
-- the employer cannot rename the applicant either
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c7007","role":"authenticated"}';
UPDATE public.applications SET applicant_name = 'Renamed By Employer', status = 'shortlisted'
 WHERE id = '00000000-0000-0000-0000-0000000f7001';
RESET ROLE;
DO $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM public.applications WHERE id = '00000000-0000-0000-0000-0000000f7001';
  IF a.applicant_name <> 'Maria Santos Lopez' OR a.status <> 'shortlisted' THEN
    RAISE EXCEPTION '3g: applicant_name should be the profile name, got % (status %)', a.applicant_name, a.status;
  END IF;
END $$;

-- 3h. the employer whose users.name equals the representative name is fine
UPDATE public.users SET name = 'same rep' WHERE id = '00000000-0000-0000-0000-0000000c7011';
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c7011') <> 'verified' THEN
    RAISE EXCEPTION '3h: users.name = representative_name must not trigger re-KYC';
  END IF;
END $$;

-- ===========================================================================
-- 4. Image retention
-- ===========================================================================
INSERT INTO public.kyc_submissions (id, user_id, role, id_type, pose_challenge, challenge_expires_at, status,
                                    reason_code, decided_at, created_at, images_purged_at, purge_failed_at) VALUES
  -- abandoned long ago -> closed, then purged at once
  ('00000000-0000-0000-0000-0000000d7101', '00000000-0000-0000-0000-0000000c7010', 'jobseeker', 'philsys', 'p',
     now() - interval '3 days', 'awaiting_upload', NULL, NULL, now() - interval '3 days', NULL, NULL),
  -- expired only minutes ago -> left alone
  ('00000000-0000-0000-0000-0000000d7102', '00000000-0000-0000-0000-0000000c7010', 'jobseeker', 'philsys', 'p',
     now() - interval '5 minutes', 'awaiting_upload', NULL, NULL, now() - interval '15 minutes', NULL, NULL),
  -- error 100 days ago (checker error) -> purge
  ('00000000-0000-0000-0000-0000000d7103', '00000000-0000-0000-0000-0000000c7010', 'jobseeker', 'philsys', 'p',
     now() - interval '100 days', 'error', 'checker_error', now() - interval '100 days', now() - interval '100 days', NULL, NULL),
  -- error 10 days ago -> not yet
  ('00000000-0000-0000-0000-0000000d7104', '00000000-0000-0000-0000-0000000c7010', 'jobseeker', 'philsys', 'p',
     now() - interval '10 days', 'error', 'stale_processing', now() - interval '10 days', now() - interval '10 days', NULL, NULL),
  -- approved 95 days ago -> purge
  ('00000000-0000-0000-0000-0000000d7105', '00000000-0000-0000-0000-0000000c7010', 'jobseeker', 'philsys', 'p',
     now() - interval '95 days', 'approved', 'ok', now() - interval '95 days', now() - interval '95 days', NULL, NULL),
  -- rejected 200 days ago, but its last purge failed -> purge, after the others
  ('00000000-0000-0000-0000-0000000d7106', '00000000-0000-0000-0000-0000000c7010', 'jobseeker', 'philsys', 'p',
     now() - interval '200 days', 'rejected', 'name_mismatch', now() - interval '200 days', now() - interval '200 days', NULL, now() - interval '1 day'),
  -- already purged -> never again
  ('00000000-0000-0000-0000-0000000d7107', '00000000-0000-0000-0000-0000000c7010', 'jobseeker', 'philsys', 'p',
     now() - interval '300 days', 'approved', 'ok', now() - interval '300 days', now() - interval '300 days', now() - interval '200 days', NULL),
  -- needs_review for a year -> never purged while pending
  ('00000000-0000-0000-0000-0000000d7108', '00000000-0000-0000-0000-0000000c7010', 'jobseeker', 'philsys', 'p',
     now() - interval '365 days', 'needs_review', 'low_confidence', now() - interval '365 days', now() - interval '365 days', NULL, NULL);

SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
DECLARE n int; ids uuid[];
BEGIN
  n := public.kyc_close_abandoned_attempts();
  IF n < 1 THEN
    RAISE EXCEPTION '4a: nothing closed';
  END IF;
  IF (SELECT status || '/' || reason_code FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000d7101')
     <> 'error/challenge_expired'
     OR (SELECT decided_at FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000d7101') IS NULL THEN
    RAISE EXCEPTION '4a: abandoned attempt not closed as error/challenge_expired';
  END IF;
  IF (SELECT status FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000d7102') <> 'awaiting_upload' THEN
    RAISE EXCEPTION '4a: a recently expired attempt must stay open';
  END IF;

  SELECT array_agg(c.id) INTO ids FROM public.kyc_purge_candidates(1000) c
   WHERE c.user_id = '00000000-0000-0000-0000-0000000c7010';
  IF NOT (ids @> ARRAY['00000000-0000-0000-0000-0000000d7101', '00000000-0000-0000-0000-0000000d7103',
                       '00000000-0000-0000-0000-0000000d7105', '00000000-0000-0000-0000-0000000d7106']::uuid[])
     OR ids && ARRAY['00000000-0000-0000-0000-0000000d7102', '00000000-0000-0000-0000-0000000d7104',
                     '00000000-0000-0000-0000-0000000d7107', '00000000-0000-0000-0000-0000000d7108']::uuid[] THEN
    RAISE EXCEPTION '4b: wrong purge candidates: %', ids;
  END IF;
  -- the row whose purge failed comes after every row that never failed
  IF ids[array_length(ids, 1)] <> '00000000-0000-0000-0000-0000000d7106' THEN
    RAISE EXCEPTION '4c: failed row should be last, order %', ids;
  END IF;
END $$;
RESET ROLE;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.kyc_close_abandoned_attempts()', 'public.kyc_purge_candidates(integer)'] LOOP
    IF has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('anon', f, 'EXECUTE')
       OR NOT has_function_privilege('service_role', f, 'EXECUTE') THEN
      RAISE EXCEPTION '4d: % must be service-role only', f;
    END IF;
  END LOOP;
END $$;

-- ===========================================================================
-- 5. Extra permissive INSERT/ALL policies are refused
-- ===========================================================================
DO $$
BEGIN
  PERFORM public.kyc__assert_insert_policies();  -- clean schema passes

  -- a restrictive policy narrows access: fine
  CREATE POLICY "kf restrictive" ON public.job_postings AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (true);
  PERFORM public.kyc__assert_insert_policies();
  DROP POLICY "kf restrictive" ON public.job_postings;

  CREATE POLICY "kf rogue insert" ON public.job_postings FOR INSERT TO authenticated WITH CHECK (true);
  BEGIN
    PERFORM public.kyc__assert_insert_policies();
    RAISE EXCEPTION 'NOERROR: rogue INSERT policy on job_postings accepted';
  EXCEPTION WHEN SQLSTATE '42P17' THEN NULL;
  END;
  DROP POLICY "kf rogue insert" ON public.job_postings;

  CREATE POLICY "kf rogue all" ON public.applications FOR ALL TO authenticated USING (true) WITH CHECK (true);
  BEGIN
    PERFORM public.kyc__assert_insert_policies();
    RAISE EXCEPTION 'NOERROR: rogue ALL policy on applications accepted';
  EXCEPTION WHEN SQLSTATE '42P17' THEN NULL;
  END;
  DROP POLICY "kf rogue all" ON public.applications;

  PERFORM public.kyc__assert_insert_policies();
END $$;

DO $$ BEGIN RAISE NOTICE 'kyc_final_fixes: all tests passed'; END $$;

ROLLBACK;
