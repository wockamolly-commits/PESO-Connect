-- admin_kyc_decide records the ID expiry on approval (migration 202612100002). LOCAL database only.
--   docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/kyc_admin_expiry.test.sql
-- Everything runs in one transaction and is rolled back.
--
--  1. only the 4-argument signature exists; authenticated may execute it, anon may not
--  2. manual review (nothing extracted), ID type that expires: approve without a date is refused
--  3. a date in the past is refused; a future date is recorded in kyc_id_expires_on
--  4. a no-expiry ID type (philsys) approves without a date
--  5. the extracted expiry_date is used when no date is given; a given date wins
--  6. reject needs no date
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
-- 1. signature and grants
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public.admin_kyc_decide(uuid,text,text)') IS NOT NULL THEN
    RAISE EXCEPTION '1: the old 3-argument overload still exists';
  END IF;
  IF to_regprocedure('public.admin_kyc_decide(uuid,text,text,date)') IS NULL THEN
    RAISE EXCEPTION '1: admin_kyc_decide(uuid,text,text,date) is missing';
  END IF;
  IF has_function_privilege('anon', 'public.admin_kyc_decide(uuid,text,text,date)', 'EXECUTE') THEN
    RAISE EXCEPTION '1: anon must not execute admin_kyc_decide';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.admin_kyc_decide(uuid,text,text,date)', 'EXECUTE') THEN
    RAISE EXCEPTION '1: authenticated must execute admin_kyc_decide';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Fixtures: five jobseekers, each with one submission in needs_review
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000c8001', 'ke-manual@test.local'),
  ('00000000-0000-0000-0000-0000000c8002', 'ke-philsys@test.local'),
  ('00000000-0000-0000-0000-0000000c8003', 'ke-extracted@test.local'),
  ('00000000-0000-0000-0000-0000000c8004', 'ke-override@test.local'),
  ('00000000-0000-0000-0000-0000000c8005', 'ke-reject@test.local'),
  ('00000000-0000-0000-0000-0000000c8101', 'ke-admin@test.local');

INSERT INTO public.users (id, email, role, subtype, name, first_name, surname, is_verified, kyc_status) VALUES
  ('00000000-0000-0000-0000-0000000c8001', 'ke-manual@test.local',    'user',  'jobseeker', 'Ke Manual',    'Ke', 'Manual',    false, 'none'),
  ('00000000-0000-0000-0000-0000000c8002', 'ke-philsys@test.local',   'user',  'jobseeker', 'Ke Philsys',   'Ke', 'Philsys',   false, 'none'),
  ('00000000-0000-0000-0000-0000000c8003', 'ke-extracted@test.local', 'user',  'jobseeker', 'Ke Extracted', 'Ke', 'Extracted', false, 'none'),
  ('00000000-0000-0000-0000-0000000c8004', 'ke-override@test.local',  'user',  'jobseeker', 'Ke Override',  'Ke', 'Override',  false, 'none'),
  ('00000000-0000-0000-0000-0000000c8005', 'ke-reject@test.local',    'user',  'jobseeker', 'Ke Reject',    'Ke', 'Reject',    false, 'none'),
  ('00000000-0000-0000-0000-0000000c8101', 'ke-admin@test.local',     'admin', NULL,        'Ke Admin',     NULL, NULL,        false, 'none');

INSERT INTO public.admin_access (user_id, admin_level, permissions) VALUES
  ('00000000-0000-0000-0000-0000000c8101', 'sub-admin', ARRAY['review_kyc']);

INSERT INTO public.jobseeker_profiles (id, first_name, surname, is_verified, jobseeker_status, registration_complete) VALUES
  ('00000000-0000-0000-0000-0000000c8001', 'Ke', 'Manual',    false, 'pending', true),
  ('00000000-0000-0000-0000-0000000c8002', 'Ke', 'Philsys',   false, 'pending', true),
  ('00000000-0000-0000-0000-0000000c8003', 'Ke', 'Extracted', false, 'pending', true),
  ('00000000-0000-0000-0000-0000000c8004', 'Ke', 'Override',  false, 'pending', true),
  ('00000000-0000-0000-0000-0000000c8005', 'Ke', 'Reject',    false, 'pending', true);

INSERT INTO public.kyc_submissions (id, user_id, role, id_type, pose_challenge, challenge_expires_at, status) VALUES
  ('00000000-0000-0000-0000-0000000d8001', '00000000-0000-0000-0000-0000000c8001', 'jobseeker', 'drivers_license', 'pose', now() + interval '5 minutes', 'awaiting_upload'),
  ('00000000-0000-0000-0000-0000000d8002', '00000000-0000-0000-0000-0000000c8002', 'jobseeker', 'philsys',         'pose', now() + interval '5 minutes', 'awaiting_upload'),
  ('00000000-0000-0000-0000-0000000d8003', '00000000-0000-0000-0000-0000000c8003', 'jobseeker', 'passport',        'pose', now() + interval '5 minutes', 'awaiting_upload'),
  ('00000000-0000-0000-0000-0000000d8004', '00000000-0000-0000-0000-0000000c8004', 'jobseeker', 'passport',        'pose', now() + interval '5 minutes', 'awaiting_upload'),
  ('00000000-0000-0000-0000-0000000d8005', '00000000-0000-0000-0000-0000000c8005', 'jobseeker', 'umid',            'pose', now() + interval '5 minutes', 'awaiting_upload');

-- the checker sends each one to review (manual review: nothing extracted)
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
DECLARE
  s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['d8001', 'd8002', 'd8003', 'd8004', 'd8005'] LOOP
    IF NOT public.kyc_claim_submission(('00000000-0000-0000-0000-0000000' || s)::uuid) THEN
      RAISE EXCEPTION 'fixture: claim of % failed', s;
    END IF;
  END LOOP;
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000d8001', 'needs_review', 'manual_review', NULL, NULL, '{}', NULL);
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000d8002', 'needs_review', 'manual_review', NULL, NULL, '{}', NULL);
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000d8003', 'needs_review', 'low_confidence', NULL,
                                    '{"expiry_date":"2032-01-01"}', '{}', NULL);
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000d8004', 'needs_review', 'low_confidence', NULL,
                                    '{"expiry_date":"2032-01-01"}', '{}', NULL);
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000d8005', 'needs_review', 'manual_review', NULL, NULL, '{}', NULL);
END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 2-6. admin decisions
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c8101","role":"authenticated"}';
DO $$
BEGIN
  -- 2. expiring ID type, nothing extracted, no date: refused
  BEGIN
    PERFORM public.admin_kyc_decide('00000000-0000-0000-0000-0000000d8001', 'approve');
    RAISE EXCEPTION 'NOERROR: approved an expiring ID without an expiry date';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'kyc_id_expiry_required%' THEN RAISE EXCEPTION '2: got %', SQLERRM; END IF;
  END;

  -- 3. a past date is refused, a future date is recorded
  BEGIN
    PERFORM public.admin_kyc_decide('00000000-0000-0000-0000-0000000d8001', 'approve', NULL,
                                    (now() AT TIME ZONE 'Asia/Manila')::date - 1);
    RAISE EXCEPTION 'NOERROR: approved with a past expiry date';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'kyc_id_expiry_in_past%' THEN RAISE EXCEPTION '3: got %', SQLERRM; END IF;
  END;
  PERFORM public.admin_kyc_decide('00000000-0000-0000-0000-0000000d8001', 'approve', NULL, '2031-05-06');

  -- 4. philsys has no expiry: approves without a date
  PERFORM public.admin_kyc_decide('00000000-0000-0000-0000-0000000d8002', 'approve');

  -- 5. extracted expiry used; a given date wins over it
  PERFORM public.admin_kyc_decide('00000000-0000-0000-0000-0000000d8003', 'approve');
  PERFORM public.admin_kyc_decide('00000000-0000-0000-0000-0000000d8004', 'approve', NULL, '2033-03-03');

  -- 6. reject needs no date
  PERFORM public.admin_kyc_decide('00000000-0000-0000-0000-0000000d8005', 'reject', 'Blurry photo');
END $$;
RESET ROLE;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT u.id, u.is_verified, u.kyc_status, u.kyc_id_expires_on, s.status
      FROM public.users u
      JOIN public.kyc_submissions s ON s.user_id = u.id
     WHERE u.id::text LIKE '00000000-0000-0000-0000-0000000c80%'
  LOOP
    CASE r.id::text
      WHEN '00000000-0000-0000-0000-0000000c8001' THEN
        IF NOT r.is_verified OR r.status <> 'approved' OR r.kyc_id_expires_on IS DISTINCT FROM '2031-05-06' THEN
          RAISE EXCEPTION '3: admin date not recorded: %', r;
        END IF;
      WHEN '00000000-0000-0000-0000-0000000c8002' THEN
        IF NOT r.is_verified OR r.status <> 'approved' OR r.kyc_id_expires_on IS NOT NULL THEN
          RAISE EXCEPTION '4: philsys approval wrong: %', r;
        END IF;
      WHEN '00000000-0000-0000-0000-0000000c8003' THEN
        IF NOT r.is_verified OR r.kyc_id_expires_on IS DISTINCT FROM '2032-01-01' THEN
          RAISE EXCEPTION '5: extracted expiry not used: %', r;
        END IF;
      WHEN '00000000-0000-0000-0000-0000000c8004' THEN
        IF NOT r.is_verified OR r.kyc_id_expires_on IS DISTINCT FROM '2033-03-03' THEN
          RAISE EXCEPTION '5: admin date did not win: %', r;
        END IF;
      WHEN '00000000-0000-0000-0000-0000000c8005' THEN
        IF r.is_verified OR r.status <> 'rejected' THEN
          RAISE EXCEPTION '6: reject wrong: %', r;
        END IF;
    END CASE;
  END LOOP;
END $$;

DO $$ BEGIN RAISE NOTICE 'kyc_admin_expiry: all tests passed'; END $$;

ROLLBACK;
