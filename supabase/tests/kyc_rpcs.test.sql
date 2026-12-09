-- KYC RPC tests. Run against the LOCAL database only.
BEGIN;

-- These fixtures insert public.users rows themselves; drop the signup trigger
-- (202612100004) for this transaction only, it comes back on ROLLBACK.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- The local stack has no pg_net, which the production "send-notification-email"
-- webhook trigger on notifications needs. Switch it off for this transaction.
DO $$
BEGIN
  IF to_regnamespace('net') IS NULL AND EXISTS (
       SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass
                                  AND tgname = 'send-notification-email') THEN
    ALTER TABLE public.notifications DISABLE TRIGGER "send-notification-email";
  END IF;
END $$;

-- Fixtures
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000c3001', 'kr-js1@test.local'),
  ('00000000-0000-0000-0000-0000000c3002', 'kr-js2@test.local'),
  ('00000000-0000-0000-0000-0000000c3003', 'kr-js3@test.local'),
  ('00000000-0000-0000-0000-0000000c3004', 'kr-emp@test.local'),
  ('00000000-0000-0000-0000-0000000c3005', 'kr-home@test.local'),
  ('00000000-0000-0000-0000-0000000c3006', 'kr-legacy@test.local'),
  ('00000000-0000-0000-0000-0000000c3007', 'kr-home2@test.local'),
  ('00000000-0000-0000-0000-0000000c3101', 'kr-admin@test.local'),
  ('00000000-0000-0000-0000-0000000c3102', 'kr-noperm@test.local');
INSERT INTO public.users (id, email, role, subtype, name, is_verified, kyc_status) VALUES
  ('00000000-0000-0000-0000-0000000c3001', 'kr-js1@test.local',    'user', 'jobseeker', 'Kr One',    false, 'none'),
  ('00000000-0000-0000-0000-0000000c3002', 'kr-js2@test.local',    'user', 'jobseeker', 'Kr Two',    false, 'under_review'),
  ('00000000-0000-0000-0000-0000000c3003', 'kr-js3@test.local',    'user', 'jobseeker', 'Kr Three',  true,  'verified'),
  ('00000000-0000-0000-0000-0000000c3004', 'kr-emp@test.local',    'employer', NULL,    'Kr Emp',    false, 'none'),
  ('00000000-0000-0000-0000-0000000c3005', 'kr-home@test.local',   'user', 'homeowner', 'Kr Home',   true,  'exempt'),
  ('00000000-0000-0000-0000-0000000c3006', 'kr-legacy@test.local', 'user', 'jobseeker', 'Kr Legacy', true,  'legacy'),
  ('00000000-0000-0000-0000-0000000c3007', 'kr-home2@test.local',  'user', 'homeowner', 'Kr Home2',  false, 'none'),
  ('00000000-0000-0000-0000-0000000c3101', 'kr-admin@test.local',  'admin', NULL,       'Kr Admin',  false, 'none'),
  ('00000000-0000-0000-0000-0000000c3102', 'kr-noperm@test.local', 'admin', NULL,       'Kr NoPerm', false, 'none');
INSERT INTO public.admin_access (user_id, admin_level, permissions) VALUES
  ('00000000-0000-0000-0000-0000000c3101', 'sub-admin', ARRAY['review_kyc', 'approve_jobseekers']),
  ('00000000-0000-0000-0000-0000000c3102', 'sub-admin', ARRAY[]::text[]);
INSERT INTO public.jobseeker_profiles (id, surname, first_name, is_verified, jobseeker_status, registration_complete) VALUES
  ('00000000-0000-0000-0000-0000000c3001', 'One',    'Kr', false, 'pending',  true),
  ('00000000-0000-0000-0000-0000000c3002', 'Two',    'Kr', false, 'pending',  true),
  ('00000000-0000-0000-0000-0000000c3003', 'Three',  'Kr', true,  'verified', true),
  ('00000000-0000-0000-0000-0000000c3005', 'Home',   'Kr', false, 'pending',  true),
  ('00000000-0000-0000-0000-0000000c3006', 'Legacy', 'Kr', true,  'verified', true);
INSERT INTO public.employer_profiles (id, company_name, business_reg_number, representative_name, is_verified, employer_status) VALUES
  ('00000000-0000-0000-0000-0000000c3004', 'Kr Trading', 'REG-77', 'Kr Rep', false, 'pending');
INSERT INTO public.homeowner_profiles (id, full_name, is_verified, registration_complete) VALUES
  ('00000000-0000-0000-0000-0000000c3005', 'Kr Home',  true,  true),
  ('00000000-0000-0000-0000-0000000c3007', 'Kr Home2', false, true);
-- js2 is waiting for an admin
INSERT INTO public.kyc_submissions (id, user_id, role, id_type, pose_challenge, challenge_expires_at, status, extracted, reason_code, prior_kyc_status)
VALUES ('00000000-0000-0000-0000-0000000c6002', '00000000-0000-0000-0000-0000000c3002', 'jobseeker', 'philsys', 'pose',
        now() + interval '10 minutes', 'needs_review', '{"id_number":"9999-8888-7777"}', 'low_confidence', 'none');
-- an errored attempt for js1 does not count towards the rate limit
INSERT INTO public.kyc_submissions (user_id, role, id_type, pose_challenge, challenge_expires_at, status, created_at)
VALUES ('00000000-0000-0000-0000-0000000c3001', 'jobseeker', 'philsys', 'pose', now() + interval '10 minutes', 'error',
        now() - interval '1 minute');

-- 0. Grants
DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.kyc_claim_submission(uuid)',
    'public.kyc_apply_decision(uuid,text,text,text,jsonb,jsonb,date,uuid)'
  ] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE') THEN
      RAISE EXCEPTION '% must be service-role only', f;
    END IF;
    IF NOT has_function_privilege('service_role', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'service_role must execute %', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.kyc__apply(uuid,text,text,text,jsonb,jsonb,date,uuid)',
    'public.kyc__verification_years(timestamptz)',
    'public.kyc_system_begin()',
    'public.kyc_system_end()'
  ] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE')
       OR has_function_privilege('service_role', f, 'EXECUTE') THEN
      RAISE EXCEPTION '% must be internal', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.kyc_start_submission(text,text,text)',
    'public.kyc_my_latest()',
    'public.admin_kyc_queue(text,text,integer,integer)',
    'public.admin_kyc_decide(uuid,text,text,date)',
    'public.verify_homeowner_self()',
    'public.switch_subtype(text)',
    'public.admin_review_credentials(uuid,text,text)'
  ] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon must not execute %', f;
    END IF;
    IF NOT has_function_privilege('authenticated', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated must execute %', f;
    END IF;
  END LOOP;
  -- every KYC function is SECURITY DEFINER with a pinned search_path
  IF EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname IN ('kyc_start_submission', 'kyc_my_latest', 'kyc_claim_submission', 'kyc_apply_decision',
                         'kyc__apply', 'admin_kyc_queue', 'admin_kyc_decide', 'verify_homeowner_self',
                         'switch_subtype', 'admin_review_credentials', 'kyc_system_begin', 'kyc_system_end',
                         'kyc_upload_allowed')
       AND (NOT p.prosecdef OR NOT coalesce(p.proconfig, '{}') @> ARRAY['search_path=public']))
  THEN
    RAISE EXCEPTION 'a KYC function is not SECURITY DEFINER with search_path=public';
  END IF;
END $$;

-- 1. Year rule (Asia/Manila): approvals from Dec 1 count for the next year
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.kyc__verification_years('2026-12-15 10:00:00+08');
  IF r.for_year <> 2027 OR r.expires_at <> '2028-01-01 00:00:00+08'::timestamptz THEN
    RAISE EXCEPTION 'Dec 15: expected 2027 / 2028-01-01+08, got % / %', r.for_year, r.expires_at;
  END IF;
  SELECT * INTO r FROM public.kyc__verification_years('2026-06-15 10:00:00+08');
  IF r.for_year <> 2026 OR r.expires_at <> '2027-01-01 00:00:00+08'::timestamptz THEN
    RAISE EXCEPTION 'Jun 15: expected 2026 / 2027-01-01+08, got % / %', r.for_year, r.expires_at;
  END IF;
  -- 16:30 UTC on Nov 30 is already Dec 1 in Manila
  SELECT * INTO r FROM public.kyc__verification_years('2026-11-30 16:30:00+00');
  IF r.for_year <> 2027 THEN RAISE EXCEPTION 'Nov 30 16:30Z is Dec 1 Manila, got %', r.for_year; END IF;
  -- 15:30 UTC on Nov 30 is still Nov 30 in Manila
  SELECT * INTO r FROM public.kyc__verification_years('2026-11-30 15:30:00+00');
  IF r.for_year <> 2026 THEN RAISE EXCEPTION 'Nov 30 15:30Z is Nov 30 Manila, got %', r.for_year; END IF;
  -- 16:30 UTC on Dec 31 is Jan 1 in Manila
  SELECT * INTO r FROM public.kyc__verification_years('2026-12-31 16:30:00+00');
  IF r.for_year <> 2027 OR r.expires_at <> '2028-01-01 00:00:00+08'::timestamptz THEN
    RAISE EXCEPTION 'Jan 1 Manila: got % / %', r.for_year, r.expires_at;
  END IF;
END $$;

-- 2. kyc_start_submission
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3001","role":"authenticated"}';
DO $$
DECLARE
  stmts text[] := ARRAY[
    $q$select * from public.kyc_start_submission('employer', 'philsys', 'dti')$q$,
    $q$select * from public.kyc_start_submission('jobseeker', 'library_card')$q$,
    $q$select * from public.kyc_start_submission('jobseeker', 'philsys', 'dti')$q$
  ];
  prefixes text[] := ARRAY['kyc_role_mismatch', 'kyc_invalid_id_type', 'kyc_invalid_business_doc_type'];
  i int;
BEGIN
  FOR i IN 1 .. array_length(stmts, 1) LOOP
    BEGIN
      EXECUTE stmts[i];
      RAISE EXCEPTION 'NOERROR: expected % for %', prefixes[i], stmts[i];
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
      IF left(SQLERRM, length(prefixes[i])) <> prefixes[i] THEN
        RAISE EXCEPTION 'for %: expected %, got % / %', stmts[i], prefixes[i], SQLSTATE, SQLERRM;
      END IF;
    END;
  END LOOP;
END $$;

-- One attempt at a time, and the rate limit. Runs as postgres (to age rows
-- between starts) with js1's JWT claims, so auth.uid() is js1.
RESET ROLE;
DO $$
DECLARE
  r record;
  a uuid; b uuid; c uuid;
BEGIN
  SELECT * INTO r FROM public.kyc_start_submission('jobseeker', 'philsys');
  IF r.submission_id IS NULL OR coalesce(r.pose_challenge, '') = ''
     OR r.challenge_expires_at <= now() OR r.challenge_expires_at > now() + interval '11 minutes' THEN
    RAISE EXCEPTION 'start returned a bad row: %', r;
  END IF;
  a := r.submission_id;

  -- a second start while the first is open is refused
  BEGIN
    PERFORM public.kyc_start_submission('jobseeker', 'philsys');
    RAISE EXCEPTION 'NOERROR: overlapping start allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
    IF SQLERRM <> 'kyc_in_progress' THEN RAISE EXCEPTION 'expected kyc_in_progress, got %', SQLERRM; END IF;
  END;

  -- once its challenge expired, a new start closes it (error/challenge_expired)
  UPDATE public.kyc_submissions SET challenge_expires_at = now() - interval '1 minute',
         created_at = now() - interval '3 minutes' WHERE id = a;
  SELECT submission_id INTO b FROM public.kyc_start_submission('jobseeker', 'philsys');
  IF (SELECT status || '/' || reason_code FROM public.kyc_submissions WHERE id = a) <> 'error/challenge_expired' THEN
    RAISE EXCEPTION 'expired attempt not closed: %', (SELECT status FROM public.kyc_submissions WHERE id = a);
  END IF;
  -- ...so it can never be claimed afterwards
  IF public.kyc_claim_submission(a) THEN RAISE EXCEPTION 'closed attempt was claimed'; END IF;

  UPDATE public.kyc_submissions SET challenge_expires_at = now() - interval '1 minute',
         created_at = now() - interval '2 minutes' WHERE id = b;
  SELECT submission_id INTO c FROM public.kyc_start_submission('jobseeker', 'philsys');

  -- a, b (expired, still counted) and c make 3; the errored fixture does not count
  UPDATE public.kyc_submissions SET challenge_expires_at = now() - interval '1 minute' WHERE id = c;
  BEGIN
    PERFORM public.kyc_start_submission('jobseeker', 'philsys');
    RAISE EXCEPTION 'NOERROR: 4th start allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
    IF SQLERRM <> 'kyc_rate_limited' THEN RAISE EXCEPTION 'expected kyc_rate_limited, got %', SQLERRM; END IF;
  END;

  -- c is the open attempt used below
  UPDATE public.kyc_submissions SET challenge_expires_at = now() + interval '10 minutes' WHERE id = c;
  PERFORM set_config('test.sub1', c::text, true);
END $$;
SET LOCAL ROLE authenticated;

-- kyc_my_latest: own latest row, user-facing fields only
DO $$
DECLARE n int; r record;
BEGIN
  SELECT count(*) INTO n FROM public.kyc_my_latest();
  IF n <> 1 THEN RAISE EXCEPTION 'kyc_my_latest returned % rows', n; END IF;
  SELECT * INTO r FROM public.kyc_my_latest();
  IF r.status <> 'awaiting_upload' THEN RAISE EXCEPTION 'kyc_my_latest status %', r.status; END IF;
  IF (SELECT array_agg(column_name::text ORDER BY column_name::text)
        FROM (SELECT unnest(proargnames) AS column_name, unnest(proargmodes) AS m
                FROM pg_proc WHERE oid = 'public.kyc_my_latest()'::regprocedure) a WHERE m = 't')
     <> ARRAY['business_doc_type', 'created_at', 'id', 'id_type', 'reason_code', 'status', 'user_message'] THEN
    RAISE EXCEPTION 'kyc_my_latest must return only the user-facing columns';
  END IF;
  -- 202612100007: the attempt's own type choices, for preselecting a retry
  IF r.id IS DISTINCT FROM current_setting('test.sub1')::uuid
     OR r.id_type IS DISTINCT FROM 'philsys' OR r.business_doc_type IS NOT NULL THEN
    RAISE EXCEPTION 'kyc_my_latest types % / %', r.id_type, r.business_doc_type;
  END IF;
END $$;

-- start blocked while under review / when already verified
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3002","role":"authenticated"}';
DO $$
BEGIN
  PERFORM public.kyc_start_submission('jobseeker', 'philsys');
  RAISE EXCEPTION 'NOERROR: start allowed while under review';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM <> 'kyc_under_review' THEN RAISE EXCEPTION 'expected kyc_under_review, got %', SQLERRM; END IF;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3003","role":"authenticated"}';
DO $$
BEGIN
  PERFORM public.kyc_start_submission('jobseeker', 'philsys');
  RAISE EXCEPTION 'NOERROR: start allowed when verified';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM <> 'kyc_already_verified' THEN RAISE EXCEPTION 'expected kyc_already_verified, got %', SQLERRM; END IF;
END $$;
-- a homeowner cannot start KYC
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3005","role":"authenticated"}';
DO $$
BEGIN
  PERFORM public.kyc_start_submission('jobseeker', 'philsys');
  RAISE EXCEPTION 'NOERROR: homeowner start allowed';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'kyc_role_mismatch%' THEN RAISE EXCEPTION 'expected kyc_role_mismatch, got %', SQLERRM; END IF;
END $$;
-- employer: business document type is required
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3004","role":"authenticated"}';
DO $$
DECLARE r record;
BEGIN
  BEGIN
    PERFORM public.kyc_start_submission('employer', 'philsys');
    RAISE EXCEPTION 'NOERROR: employer start without business doc allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'kyc_business_doc_required%' THEN
      RAISE EXCEPTION 'expected kyc_business_doc_required, got %', SQLERRM;
    END IF;
  END;
  SELECT * INTO r FROM public.kyc_start_submission('employer', 'drivers_license', 'dti');
  PERFORM set_config('test.sub_emp', r.submission_id::text, true);
END $$;

-- 3. Service-role functions refuse clients
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3001","role":"authenticated"}';
DO $$
BEGIN
  BEGIN
    PERFORM public.kyc_apply_decision(current_setting('test.sub1')::uuid, 'approved', NULL, NULL, '{}', '{}', NULL);
    RAISE EXCEPTION 'NOERROR: authenticated applied a decision';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.kyc_claim_submission(current_setting('test.sub1')::uuid);
    RAISE EXCEPTION 'NOERROR: authenticated claimed a submission';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

-- 4. Claim is single-use
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
BEGIN
  IF NOT public.kyc_claim_submission(current_setting('test.sub1')::uuid) THEN
    RAISE EXCEPTION 'first claim must return true';
  END IF;
  IF public.kyc_claim_submission(current_setting('test.sub1')::uuid) THEN
    RAISE EXCEPTION 'second claim must return false';
  END IF;
  IF public.kyc_claim_submission('00000000-0000-0000-0000-00000000ffff') THEN
    RAISE EXCEPTION 'claiming a missing submission must return false';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT status FROM public.kyc_submissions WHERE id = current_setting('test.sub1')::uuid) <> 'processing'
     OR (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3001') <> 'processing' THEN
    RAISE EXCEPTION 'claim did not move submission/user to processing';
  END IF;
END $$;

-- 5. Service role approves: user + profile verified, id number masked, side effects written
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
SELECT public.kyc_apply_decision(current_setting('test.sub1')::uuid, 'approved', 'ok', 'Your identity is verified.',
  '{"id_number":"1234-5678-9012","full_name":"KR ONE"}', '{"face":{"pass":true}}', '2030-05-01');
RESET ROLE;
DO $$
DECLARE
  u public.users;
  p public.jobseeker_profiles;
  s public.kyc_submissions;
  y record;
BEGIN
  SELECT * INTO y FROM public.kyc__verification_years(now());
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3001';
  IF NOT u.is_verified OR u.kyc_status <> 'verified' OR u.kyc_verified_at IS NULL
     OR u.kyc_id_expires_on <> '2030-05-01' OR u.kyc_submission_id <> current_setting('test.sub1')::uuid
     OR u.verified_for_year <> y.for_year OR u.verification_expires_at <> y.expires_at THEN
    RAISE EXCEPTION 'approve did not update users correctly: %', u;
  END IF;
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c3001';
  IF NOT p.is_verified OR p.jobseeker_status <> 'verified' OR p.rejection_reason <> ''
     OR p.profile_modified_since_verification OR p.verified_for_year <> y.for_year THEN
    RAISE EXCEPTION 'approve did not update the profile correctly: %', p;
  END IF;
  SELECT * INTO s FROM public.kyc_submissions WHERE id = current_setting('test.sub1')::uuid;
  IF s.status <> 'approved' OR s.decided_by IS NOT NULL OR s.decided_at IS NULL OR s.reason_code <> 'ok'
     OR s.checks -> 'face' ->> 'pass' <> 'true' OR s.extracted ->> 'full_name' <> 'KR ONE' THEN
    RAISE EXCEPTION 'submission row wrong: %', s;
  END IF;
  IF s.extracted ->> 'id_number' <> '****9012' THEN
    RAISE EXCEPTION 'id_number not masked: %', s.extracted ->> 'id_number';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.notifications
                  WHERE user_id = '00000000-0000-0000-0000-0000000c3001' AND type = 'kyc_status'
                    AND data ->> 'outcome' = 'approved' AND data ->> 'reason_code' = 'ok') THEN
    RAISE EXCEPTION 'approve notification missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_audit_log
                  WHERE action = 'kyc_approved' AND actor_id IS NULL
                    AND target_id = '00000000-0000-0000-0000-0000000c3001'
                    AND snapshot ->> 'submission_id' = current_setting('test.sub1')
                    AND snapshot ->> 'reason_code' = 'ok') THEN
    RAISE EXCEPTION 'approve audit row missing';
  END IF;
  IF coalesce(current_setting('peso.kyc_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'system flag leaked: %', current_setting('peso.kyc_system_update', true);
  END IF;
END $$;

-- applying to a decided submission is refused
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
BEGIN
  PERFORM public.kyc_apply_decision(current_setting('test.sub1')::uuid, 'rejected', 'x', 'x', '{}', '{}', NULL);
  RAISE EXCEPTION 'NOERROR: re-applied a decided submission';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE 'kyc_not_processing%' THEN RAISE EXCEPTION 'expected kyc_not_processing, got %', SQLERRM; END IF;
END $$;

-- 6. Employer needs_review: status under_review, admins with review_kyc notified
DO $$
BEGIN
  IF NOT public.kyc_claim_submission(current_setting('test.sub_emp')::uuid) THEN
    RAISE EXCEPTION 'employer claim failed';
  END IF;
  PERFORM public.kyc_apply_decision(current_setting('test.sub_emp')::uuid, 'needs_review', 'name_mismatch_business',
    'We are checking your documents.', '{"id_number":"N01-23-456789","expiry_date":"2031-02-03"}', '{}', NULL);
END $$;
RESET ROLE;
DO $$
DECLARE s public.kyc_submissions;
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3004') <> 'under_review'
     OR (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3004') THEN
    RAISE EXCEPTION 'needs_review must set under_review and leave the user unverified';
  END IF;
  SELECT * INTO s FROM public.kyc_submissions WHERE id = current_setting('test.sub_emp')::uuid;
  IF s.status <> 'needs_review' OR s.extracted ->> 'id_number' <> 'N01-23-456789' THEN
    RAISE EXCEPTION 'needs_review row wrong (id_number must stay readable for the admin): %', s;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_notifications
                  WHERE recipient_admin_id = '00000000-0000-0000-0000-0000000c3101'
                    AND type = 'kyc_review_pending'
                    AND reference_link = '/admin?section=kyc&submissionId=' || current_setting('test.sub_emp')) THEN
    RAISE EXCEPTION 'admin with review_kyc was not notified';
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_notifications
              WHERE recipient_admin_id = '00000000-0000-0000-0000-0000000c3102' AND type = 'kyc_review_pending') THEN
    RAISE EXCEPTION 'admin without review_kyc was notified';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_audit_log
                  WHERE action = 'kyc_needs_review' AND target_id = '00000000-0000-0000-0000-0000000c3004') THEN
    RAISE EXCEPTION 'needs_review audit row missing';
  END IF;
END $$;

-- 7. Admin queue and decisions need review_kyc
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  who text;
  stmt text;
BEGIN
  FOREACH who IN ARRAY ARRAY['00000000-0000-0000-0000-0000000c3102', '00000000-0000-0000-0000-0000000c3001'] LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
    FOREACH stmt IN ARRAY ARRAY[
      $q$select * from public.admin_kyc_queue()$q$,
      format($q$select public.admin_kyc_decide(%L, 'approve')$q$, current_setting('test.sub_emp'))
    ] LOOP
      BEGIN
        EXECUTE stmt;
        RAISE EXCEPTION 'NOERROR: % ran % without review_kyc', who, stmt;
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END LOOP;
  END LOOP;
END $$;

SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3101","role":"authenticated"}';
DO $$
DECLARE r record; n int;
BEGIN
  SELECT * INTO r FROM public.admin_kyc_queue() q WHERE q.id = current_setting('test.sub_emp')::uuid;
  IF r.id IS NULL THEN RAISE EXCEPTION 'queue does not list the employer submission'; END IF;
  IF r.company_name <> 'Kr Trading' OR r.business_reg_number <> 'REG-77' OR r.email <> 'kr-emp@test.local'
     OR r.user_name <> 'Kr Emp' OR r.attempt_count <> 1 OR r.status <> 'needs_review' THEN
    RAISE EXCEPTION 'queue row wrong: %', r;
  END IF;
  SELECT count(*) INTO n FROM public.admin_kyc_queue() q WHERE q.status <> 'needs_review';
  IF n <> 0 THEN RAISE EXCEPTION 'default queue leaked other statuses'; END IF;
  SELECT count(*) INTO n FROM public.admin_kyc_queue('needs_review', 'jobseeker') q WHERE q.role <> 'jobseeker';
  IF n <> 0 THEN RAISE EXCEPTION 'role filter leaked'; END IF;
  SELECT count(*) INTO n FROM public.admin_kyc_queue('all') q WHERE q.user_id = '00000000-0000-0000-0000-0000000c3001';
  IF n < 4 THEN RAISE EXCEPTION 'all-status queue should list js1''s 4 rows, got %', n; END IF;

  -- reject needs a reason; bad action refused
  BEGIN
    PERFORM public.admin_kyc_decide(current_setting('test.sub_emp')::uuid, 'reject');
    RAISE EXCEPTION 'NOERROR: reject without reason';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'kyc_reject_reason_required%' THEN RAISE EXCEPTION 'got %', SQLERRM; END IF;
  END;
  BEGIN
    PERFORM public.admin_kyc_decide(current_setting('test.sub_emp')::uuid, 'explode');
    RAISE EXCEPTION 'NOERROR: bad action';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'kyc_invalid_action%' THEN RAISE EXCEPTION 'got %', SQLERRM; END IF;
  END;

  PERFORM public.admin_kyc_decide(current_setting('test.sub_emp')::uuid, 'approve');

  -- only needs_review rows can be decided
  BEGIN
    PERFORM public.admin_kyc_decide(current_setting('test.sub_emp')::uuid, 'approve');
    RAISE EXCEPTION 'NOERROR: decided twice';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'kyc_not_reviewable%' THEN RAISE EXCEPTION 'got %', SQLERRM; END IF;
  END;
  BEGIN
    PERFORM public.admin_kyc_decide(current_setting('test.sub1')::uuid, 'approve');
    RAISE EXCEPTION 'NOERROR: decided an auto-approved row';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'kyc_not_reviewable%' THEN RAISE EXCEPTION 'got %', SQLERRM; END IF;
  END;

  -- admin reject of js2's queued submission
  PERFORM public.admin_kyc_decide('00000000-0000-0000-0000-0000000c6002', 'reject', 'Photo of a photo');
END $$;
RESET ROLE;
DO $$
DECLARE u public.users; e public.employer_profiles; s public.kyc_submissions;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3004';
  SELECT * INTO e FROM public.employer_profiles WHERE id = '00000000-0000-0000-0000-0000000c3004';
  SELECT * INTO s FROM public.kyc_submissions WHERE id = current_setting('test.sub_emp')::uuid;
  IF NOT u.is_verified OR u.kyc_status <> 'verified' OR u.kyc_id_expires_on <> '2031-02-03' THEN
    RAISE EXCEPTION 'admin approve did not verify the user: %', u;
  END IF;
  IF NOT e.is_verified OR e.employer_status <> 'approved' OR e.verified_snapshot ->> 'company_name' <> 'Kr Trading' THEN
    RAISE EXCEPTION 'admin approve did not verify the employer profile: %', e;
  END IF;
  IF s.status <> 'approved' OR s.decided_by <> '00000000-0000-0000-0000-0000000c3101'
     OR s.extracted ->> 'id_number' <> '****6789' THEN
    RAISE EXCEPTION 'admin-approved submission wrong: %', s;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_audit_log
                  WHERE action = 'kyc_approved' AND actor_id = '00000000-0000-0000-0000-0000000c3101'
                    AND actor_email = 'kr-admin@test.local'
                    AND target_id = '00000000-0000-0000-0000-0000000c3004') THEN
    RAISE EXCEPTION 'admin approve audit row missing';
  END IF;

  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3002';
  SELECT * INTO s FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000c6002';
  IF u.is_verified OR u.kyc_status <> 'rejected' OR s.status <> 'rejected' OR s.user_message <> 'Photo of a photo'
     OR s.extracted ->> 'id_number' <> '****7777' THEN
    RAISE EXCEPTION 'admin reject wrong: user %, submission %', u, s;
  END IF;
END $$;

-- 8. Legacy user: rejection keeps is_verified; an error restores the previous kyc_status
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3006","role":"authenticated"}';
SELECT set_config('test.sub_leg1', (SELECT submission_id::text FROM public.kyc_start_submission('jobseeker', 'umid')), true);
RESET ROLE;
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
BEGIN
  PERFORM public.kyc_claim_submission(current_setting('test.sub_leg1')::uuid);
  PERFORM public.kyc_apply_decision(current_setting('test.sub_leg1')::uuid, 'rejected', 'name_mismatch',
    'Name on ID does not match your profile.', '{"id_number":"0123-4567890-1"}', '{}', NULL);
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3006') <> 'rejected'
     OR NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3006')
     OR NOT (SELECT is_verified FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c3006') THEN
    RAISE EXCEPTION 'legacy rejection must keep is_verified';
  END IF;
  IF (SELECT extracted ->> 'id_number' FROM public.kyc_submissions WHERE id = current_setting('test.sub_leg1')::uuid) <> '****90-1' THEN
    RAISE EXCEPTION 'rejected id_number not masked';
  END IF;
END $$;
-- the decided attempt no longer blocks a new one
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3006","role":"authenticated"}';
SELECT set_config('test.sub_leg2', (SELECT submission_id::text FROM public.kyc_start_submission('jobseeker', 'umid')), true);
RESET ROLE;
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
BEGIN
  PERFORM public.kyc_claim_submission(current_setting('test.sub_leg2')::uuid);
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3006') <> 'processing' THEN
    RAISE EXCEPTION 'premise: claim should set processing';
  END IF;
  PERFORM public.kyc_apply_decision(current_setting('test.sub_leg2')::uuid, 'error', 'checker_error',
    'Something went wrong. Please try again.', NULL, NULL, NULL);
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3006') <> 'rejected' THEN
    RAISE EXCEPTION 'error must restore the previous kyc_status, got %',
      (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3006');
  END IF;
  IF (SELECT status FROM public.kyc_submissions WHERE id = current_setting('test.sub_leg2')::uuid) <> 'error' THEN
    RAISE EXCEPTION 'submission should be error';
  END IF;
END $$;

-- 8b. Overlap protection: a claim never records 'processing' as the prior
--     status, and never runs while another attempt of the user is processing.
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000c3008', 'kr-overlap@test.local');
INSERT INTO public.users (id, email, role, subtype, name, is_verified, kyc_status)
VALUES ('00000000-0000-0000-0000-0000000c3008', 'kr-overlap@test.local', 'user', 'jobseeker', 'Kr Overlap', true, 'processing');
INSERT INTO public.jobseeker_profiles (id, surname, first_name, registration_complete)
VALUES ('00000000-0000-0000-0000-0000000c3008', 'Overlap', 'Kr', true);
INSERT INTO public.kyc_submissions (id, user_id, role, id_type, pose_challenge, challenge_expires_at, status, decided_at, created_at, prior_kyc_status) VALUES
  ('00000000-0000-0000-0000-0000000c6081', '00000000-0000-0000-0000-0000000c3008', 'jobseeker', 'philsys', 'p',
   now() - interval '1 hour', 'approved', now() - interval '1 hour', now() - interval '2 hours', 'none'),
  ('00000000-0000-0000-0000-0000000c6082', '00000000-0000-0000-0000-0000000c3008', 'jobseeker', 'philsys', 'p',
   now() + interval '10 minutes', 'awaiting_upload', NULL, now() - interval '5 minutes', NULL),
  ('00000000-0000-0000-0000-0000000c6083', '00000000-0000-0000-0000-0000000c3008', 'jobseeker', 'philsys', 'p',
   now() + interval '10 minutes', 'awaiting_upload', NULL, now() - interval '4 minutes', NULL);
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
DO $$
BEGIN
  IF NOT public.kyc_claim_submission('00000000-0000-0000-0000-0000000c6082') THEN
    RAISE EXCEPTION 'overlap: first claim failed';
  END IF;
  IF (SELECT prior_kyc_status FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000c6082') <> 'verified' THEN
    RAISE EXCEPTION 'prior_kyc_status must fall back to the last decided state, got %',
      (SELECT prior_kyc_status FROM public.kyc_submissions WHERE id = '00000000-0000-0000-0000-0000000c6082');
  END IF;
  -- a second attempt cannot be claimed while the first is processing
  IF public.kyc_claim_submission('00000000-0000-0000-0000-0000000c6083') THEN
    RAISE EXCEPTION 'overlap: claimed a second attempt while one is processing';
  END IF;
  -- an error restores the last decided state, not 'processing'
  PERFORM public.kyc_apply_decision('00000000-0000-0000-0000-0000000c6082', 'error', 'checker_error', NULL, NULL, NULL, NULL);
  IF (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3008') <> 'verified'
     OR NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3008') THEN
    RAISE EXCEPTION 'overlap: error left kyc_status %',
      (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3008');
  END IF;
END $$;
RESET ROLE;
-- while an attempt is processing, the client cannot start another
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3006","role":"authenticated"}';
SELECT set_config('test.sub_leg3', (SELECT submission_id::text FROM public.kyc_start_submission('jobseeker', 'umid')), true);
RESET ROLE;
SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claims = '{"role":"service_role"}';
SELECT public.kyc_claim_submission(current_setting('test.sub_leg3')::uuid);
RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3006","role":"authenticated"}';
DO $$
BEGIN
  PERFORM public.kyc_start_submission('jobseeker', 'umid');
  RAISE EXCEPTION 'NOERROR: start allowed while processing';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
  IF SQLERRM <> 'kyc_in_progress' THEN RAISE EXCEPTION 'expected kyc_in_progress, got %', SQLERRM; END IF;
END $$;
RESET ROLE;

-- 9. switch_subtype and verify_homeowner_self
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3005","role":"authenticated"}';
SELECT public.switch_subtype('jobseeker');
RESET ROLE;
DO $$
DECLARE u public.users;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3005';
  IF u.subtype <> 'jobseeker' OR u.is_verified OR u.kyc_status <> 'none' OR NOT u.registration_complete THEN
    RAISE EXCEPTION 'homeowner (exempt) -> jobseeker must be unverified and need KYC: %', u;
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3005","role":"authenticated"}';
SELECT public.switch_subtype('homeowner');
RESET ROLE;
DO $$
DECLARE u public.users;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3005';
  IF u.subtype <> 'homeowner' OR NOT u.is_verified OR u.kyc_status <> 'exempt' THEN
    RAISE EXCEPTION 'jobseeker -> complete homeowner must be verified/exempt: %', u;
  END IF;
END $$;
-- a KYC-verified jobseeker keeps verification across the switch both ways
INSERT INTO public.homeowner_profiles (id, full_name, registration_complete)
VALUES ('00000000-0000-0000-0000-0000000c3003', 'Kr Three', true);
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3003","role":"authenticated"}';
SELECT public.switch_subtype('homeowner');
SELECT public.switch_subtype('jobseeker');
DO $$
BEGIN
  BEGIN
    PERFORM public.switch_subtype('employer');
    RAISE EXCEPTION 'NOERROR: switched to employer';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'invalid_subtype%' THEN RAISE EXCEPTION 'got %', SQLERRM; END IF;
  END;
  -- jobseekers cannot self-verify as homeowners
  BEGIN
    PERFORM public.verify_homeowner_self();
    RAISE EXCEPTION 'NOERROR: jobseeker self-verified';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'not_a_homeowner%' THEN RAISE EXCEPTION 'got %', SQLERRM; END IF;
  END;
END $$;
RESET ROLE;
DO $$
DECLARE u public.users;
BEGIN
  SELECT * INTO u FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3003';
  IF u.subtype <> 'jobseeker' OR NOT u.is_verified OR u.kyc_status <> 'verified' THEN
    RAISE EXCEPTION 'verified jobseeker lost verification across switches: %', u;
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3007","role":"authenticated"}';
SELECT public.verify_homeowner_self();
RESET ROLE;
DO $$
BEGIN
  IF NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3007')
     OR (SELECT kyc_status FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c3007') <> 'exempt'
     OR NOT (SELECT is_verified FROM public.homeowner_profiles WHERE id = '00000000-0000-0000-0000-0000000c3007') THEN
    RAISE EXCEPTION 'verify_homeowner_self did not verify the homeowner';
  END IF;
END $$;

-- 10. admin_review_credentials
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3102","role":"authenticated"}';
DO $$
BEGIN
  PERFORM public.admin_review_credentials('00000000-0000-0000-0000-0000000c3001', 'approve');
  RAISE EXCEPTION 'NOERROR: approved credentials without permission';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c3101","role":"authenticated"}';
DO $$
BEGIN
  -- c3101 has approve_jobseekers but not reject_jobseekers
  BEGIN
    PERFORM public.admin_review_credentials('00000000-0000-0000-0000-0000000c3001', 'reject', 'Blurry license');
    RAISE EXCEPTION 'NOERROR: rejected credentials without reject_jobseekers';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM public.admin_review_credentials('00000000-0000-0000-0000-0000000c3001', 'approve');
END $$;
RESET ROLE;
DO $$
DECLARE p public.jobseeker_profiles;
BEGIN
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c3001';
  IF p.credentials_status <> 'verified' OR p.credentials_reviewed_by <> '00000000-0000-0000-0000-0000000c3101'
     OR p.credentials_reviewed_at IS NULL OR p.credentials_rejection_reason IS NOT NULL THEN
    RAISE EXCEPTION 'credentials approve wrong: %', p;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_audit_log
                  WHERE action = 'credentials_approved' AND actor_id = '00000000-0000-0000-0000-0000000c3101'
                    AND target_id = '00000000-0000-0000-0000-0000000c3001') THEN
    RAISE EXCEPTION 'credentials audit row missing';
  END IF;
  IF coalesce(current_setting('peso.kyc_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'system flag leaked after credentials review';
  END IF;
END $$;

ROLLBACK;
