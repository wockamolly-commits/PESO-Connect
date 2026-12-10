-- KYC schema, verification guard and kyc-documents storage policy tests.
-- Run against the LOCAL database only.
BEGIN;

-- These fixtures insert public.users rows themselves; drop the signup trigger
-- (202612100004) for this transaction only, it comes back on ROLLBACK.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- Fixtures (written as postgres, which the guard lets through)
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000c2001', 'kyc-js1@test.local'),
  ('00000000-0000-0000-0000-0000000c2002', 'kyc-js2@test.local'),
  ('00000000-0000-0000-0000-0000000c2003', 'kyc-emp@test.local');
INSERT INTO public.users (id, email, role, subtype, name, is_verified) VALUES
  ('00000000-0000-0000-0000-0000000c2001', 'kyc-js1@test.local', 'user', 'jobseeker', 'Kyc One', false),
  ('00000000-0000-0000-0000-0000000c2002', 'kyc-js2@test.local', 'user', 'jobseeker', 'Kyc Two', false),
  ('00000000-0000-0000-0000-0000000c2003', 'kyc-emp@test.local', 'employer', NULL, 'Kyc Emp', false);
INSERT INTO public.jobseeker_profiles (id, surname, first_name, is_verified, jobseeker_status) VALUES
  ('00000000-0000-0000-0000-0000000c2001', 'One', 'Kyc', false, 'pending');
-- postgres may write verification columns directly (fixtures, cron, SQL editor)
DO $$
BEGIN
  IF (SELECT is_verified FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c2001') THEN
    RAISE EXCEPTION 'premise: fixture should be unverified';
  END IF;
  UPDATE public.jobseeker_profiles SET credentials_status = 'verified'
   WHERE id = '00000000-0000-0000-0000-0000000c2001';
  IF (SELECT credentials_status FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c2001') <> 'verified' THEN
    RAISE EXCEPTION 'postgres must be able to write verification columns';
  END IF;
END $$;

-- Submissions for the storage policy: one open, one processing, one with an
-- expired challenge, one owned by the second jobseeker
INSERT INTO public.kyc_submissions (id, user_id, role, id_type, pose_challenge, challenge_expires_at, status) VALUES
  ('00000000-0000-0000-0000-0000000c5001', '00000000-0000-0000-0000-0000000c2001', 'jobseeker', 'philsys', 'pose', now() + interval '10 minutes', 'awaiting_upload'),
  ('00000000-0000-0000-0000-0000000c5002', '00000000-0000-0000-0000-0000000c2001', 'jobseeker', 'philsys', 'pose', now() + interval '10 minutes', 'processing'),
  ('00000000-0000-0000-0000-0000000c5003', '00000000-0000-0000-0000-0000000c2001', 'jobseeker', 'philsys', 'pose', now() - interval '1 minute',   'awaiting_upload'),
  ('00000000-0000-0000-0000-0000000c5004', '00000000-0000-0000-0000-0000000c2002', 'jobseeker', 'philsys', 'pose', now() + interval '10 minutes', 'awaiting_upload');

-- 0. Structure
DO $$
BEGIN
  IF (SELECT column_default FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'kyc_status') IS DISTINCT FROM '''none''::text' THEN
    RAISE EXCEPTION 'users.kyc_status default must be none';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.kyc_submissions'::regclass) THEN
    RAISE EXCEPTION 'RLS must be enabled on kyc_submissions';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'kyc_submissions') THEN
    RAISE EXCEPTION 'kyc_submissions must have no policies';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'kyc-documents' AND public = false
                   AND file_size_limit = 8388608
                   AND allowed_mime_types @> ARRAY['image/jpeg', 'image/png', 'application/pdf']
                   AND array_length(allowed_mime_types, 1) = 3) THEN
    RAISE EXCEPTION 'kyc-documents bucket missing or misconfigured';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
               AND (coalesce(qual, '') || coalesce(with_check, '')) LIKE '%kyc-documents%'
               AND cmd <> 'INSERT') THEN
    RAISE EXCEPTION 'kyc-documents must have only an INSERT policy';
  END IF;
  -- the system-flag helpers are internal
  IF has_function_privilege('authenticated', 'public.kyc_system_begin()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.kyc_system_begin()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.kyc_system_end()', 'EXECUTE') THEN
    RAISE EXCEPTION 'kyc_system_begin/end must not be executable by clients';
  END IF;
  BEGIN
    INSERT INTO public.kyc_submissions (user_id, role, id_type, pose_challenge, challenge_expires_at, status)
    VALUES ('00000000-0000-0000-0000-0000000c2001', 'jobseeker', 'philsys', 'p', now(), 'bogus');
    RAISE EXCEPTION 'NOERROR: bad status accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.users SET kyc_status = 'bogus' WHERE id = '00000000-0000-0000-0000-0000000c2001';
    RAISE EXCEPTION 'NOERROR: bad kyc_status accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- 1. Client writes to verification columns are refused (42501)
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c2001","role":"authenticated"}';
DO $$
DECLARE
  stmt text;
BEGIN
  FOREACH stmt IN ARRAY ARRAY[
    $q$update public.users set is_verified = true where id = '00000000-0000-0000-0000-0000000c2001'$q$,
    $q$update public.users set kyc_status = 'verified' where id = '00000000-0000-0000-0000-0000000c2001'$q$,
    $q$update public.users set verified_for_year = 2099 where id = '00000000-0000-0000-0000-0000000c2001'$q$,
    $q$update public.jobseeker_profiles set is_verified = true where id = '00000000-0000-0000-0000-0000000c2001'$q$,
    $q$update public.jobseeker_profiles set jobseeker_status = 'verified' where id = '00000000-0000-0000-0000-0000000c2001'$q$,
    $q$update public.jobseeker_profiles set credentials_status = 'rejected' where id = '00000000-0000-0000-0000-0000000c2001'$q$,
    $q$update public.jobseeker_profiles set credentials_reviewed_at = now() where id = '00000000-0000-0000-0000-0000000c2001'$q$
  ] LOOP
    BEGIN
      EXECUTE stmt;
      RAISE EXCEPTION 'NOERROR: expected 42501 for: %', stmt;
    EXCEPTION WHEN insufficient_privilege THEN
      IF SQLERRM <> 'verification fields are system-managed' THEN
        RAISE EXCEPTION 'unexpected 42501 message for %: %', stmt, SQLERRM;
      END IF;
    END;
  END LOOP;
END $$;

-- 1b. Ordinary profile edits still work, and the credentials downgrade (R3) is allowed
DO $$
BEGIN
  UPDATE public.users SET name = 'Kyc One Renamed' WHERE id = '00000000-0000-0000-0000-0000000c2001';
  UPDATE public.jobseeker_profiles SET first_name = 'Kycc' WHERE id = '00000000-0000-0000-0000-0000000c2001';
  -- writing the same value is not a change
  UPDATE public.users SET is_verified = false WHERE id = '00000000-0000-0000-0000-0000000c2001';
  UPDATE public.jobseeker_profiles SET credentials_status = 'unreviewed'
   WHERE id = '00000000-0000-0000-0000-0000000c2001';
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT credentials_status FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c2001') <> 'unreviewed'
     OR (SELECT first_name FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c2001') <> 'Kycc'
     OR (SELECT name FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c2001') <> 'Kyc One Renamed' THEN
    RAISE EXCEPTION 'ordinary edits / credentials downgrade did not apply';
  END IF;
END $$;

-- 1b2. Role and subtype (R7): role is never client-writable; a subtype change drops is_verified
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000c2005', 'kyc-home@test.local');
INSERT INTO public.users (id, email, role, subtype, name, is_verified, kyc_status)
VALUES ('00000000-0000-0000-0000-0000000c2005', 'kyc-home@test.local', 'user', 'homeowner', 'Kyc Home', true, 'exempt');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c2005","role":"authenticated"}';
DO $$
DECLARE
  stmt text;
BEGIN
  FOREACH stmt IN ARRAY ARRAY[
    $q$update public.users set role = 'employer', subtype = null where id = '00000000-0000-0000-0000-0000000c2005'$q$,
    $q$update public.users set role = 'admin', subtype = null where id = '00000000-0000-0000-0000-0000000c2005'$q$
  ] LOOP
    BEGIN
      EXECUTE stmt;
      RAISE EXCEPTION 'NOERROR: role change allowed: %', stmt;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  -- writing the unchanged role (saveRegistrationStep's ...base) is fine
  UPDATE public.users SET role = 'user', subtype = 'homeowner', name = 'Kyc Home Again'
   WHERE id = '00000000-0000-0000-0000-0000000c2005';
  IF NOT (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c2005') THEN
    RAISE EXCEPTION 'unchanged role/subtype write must keep is_verified';
  END IF;
  -- homeowner -> jobseeker by a direct write: allowed, but unverified
  UPDATE public.users SET subtype = 'jobseeker' WHERE id = '00000000-0000-0000-0000-0000000c2005';
  IF (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c2005')
     OR (SELECT subtype FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c2005') <> 'jobseeker' THEN
    RAISE EXCEPTION 'direct subtype change must set is_verified=false';
  END IF;
  -- and setting is_verified back in the same statement as a subtype change is still coerced
  UPDATE public.users SET subtype = 'homeowner', is_verified = true WHERE id = '00000000-0000-0000-0000-0000000c2005';
  IF (SELECT is_verified FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c2005') THEN
    RAISE EXCEPTION 'subtype change with is_verified=true must still store false';
  END IF;
  -- switch_subtype (flagged) still works and computes its own value
  PERFORM public.switch_subtype('jobseeker');
  IF (SELECT subtype FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c2005') <> 'jobseeker' THEN
    RAISE EXCEPTION 'switch_subtype failed under the guard';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT role FROM public.users WHERE id = '00000000-0000-0000-0000-0000000c2005') <> 'user' THEN
    RAISE EXCEPTION 'role changed';
  END IF;
END $$;

-- 1c. An employer cannot approve itself either
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c2003","role":"authenticated"}';
INSERT INTO public.employer_profiles (id, company_name, is_verified, employer_status, verified_for_year)
VALUES ('00000000-0000-0000-0000-0000000c2003', 'Kyc Co', true, 'approved', 2099);
DO $$
BEGIN
  BEGIN
    UPDATE public.employer_profiles SET employer_status = 'approved' WHERE id = '00000000-0000-0000-0000-0000000c2003';
    RAISE EXCEPTION 'NOERROR: employer self-approval accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$
DECLARE e public.employer_profiles;
BEGIN
  SELECT * INTO e FROM public.employer_profiles WHERE id = '00000000-0000-0000-0000-0000000c2003';
  IF e.is_verified OR e.employer_status <> 'pending' OR e.verified_for_year IS NOT NULL THEN
    RAISE EXCEPTION 'employer INSERT not coerced: %', e;
  END IF;
END $$;

-- 2. A client INSERT with verification values set stores the safe defaults
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c2002","role":"authenticated"}';
INSERT INTO public.jobseeker_profiles (id, surname, first_name, is_verified, jobseeker_status, credentials_status, verified_for_year)
VALUES ('00000000-0000-0000-0000-0000000c2002', 'Two', 'Kyc', true, 'verified', 'verified', 2099);
RESET ROLE;
DO $$
DECLARE p public.jobseeker_profiles;
BEGIN
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-0000000c2002';
  IF p.is_verified OR p.jobseeker_status <> 'pending' OR p.credentials_status <> 'unreviewed'
     OR p.verified_for_year IS NOT NULL THEN
    RAISE EXCEPTION 'profile INSERT not coerced: is_verified %, status %, credentials %, year %',
      p.is_verified, p.jobseeker_status, p.credentials_status, p.verified_for_year;
  END IF;
END $$;

-- users INSERT as a client (own row) is refused outright since 202612100004
-- (the signup trigger creates every users row)
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000c2004', 'kyc-js4@test.local');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c2004","role":"authenticated"}';
DO $$
BEGIN
  INSERT INTO public.users (id, email, role, subtype, name, is_verified, kyc_status)
  VALUES ('00000000-0000-0000-0000-0000000c2004', 'kyc-js4@test.local', 'user', 'jobseeker', 'Kyc Four', true, 'verified');
  RAISE EXCEPTION 'NOERROR: client INSERT on users allowed';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;

-- 3. kyc_submissions is invisible and read-only to clients
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000c2001","role":"authenticated"}';
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.kyc_submissions;
  IF n <> 0 THEN RAISE EXCEPTION 'authenticated saw % kyc_submissions rows', n; END IF;
  BEGIN
    UPDATE public.kyc_submissions SET status = 'approved';
    RAISE EXCEPTION 'NOERROR: client UPDATE on kyc_submissions allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.kyc_submissions (user_id, role, id_type, pose_challenge, challenge_expires_at)
    VALUES ('00000000-0000-0000-0000-0000000c2001', 'jobseeker', 'philsys', 'p', now() + interval '1 hour');
    RAISE EXCEPTION 'NOERROR: client INSERT on kyc_submissions allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- 4. Storage INSERT policy on kyc-documents
DO $$
DECLARE
  bad text;
BEGIN
  -- own folder, own open submission: allowed
  INSERT INTO storage.objects (bucket_id, name, owner)
  VALUES ('kyc-documents', '00000000-0000-0000-0000-0000000c2001/00000000-0000-0000-0000-0000000c5001/selfie.jpg',
          '00000000-0000-0000-0000-0000000c2001');

  FOREACH bad IN ARRAY ARRAY[
    -- another user's folder (and their submission)
    '00000000-0000-0000-0000-0000000c2002/00000000-0000-0000-0000-0000000c5004/selfie.jpg',
    -- own folder, someone else's submission
    '00000000-0000-0000-0000-0000000c2001/00000000-0000-0000-0000-0000000c5004/selfie.jpg',
    -- own submission already processing
    '00000000-0000-0000-0000-0000000c2001/00000000-0000-0000-0000-0000000c5002/selfie.jpg',
    -- own submission whose challenge expired
    '00000000-0000-0000-0000-0000000c2001/00000000-0000-0000-0000-0000000c5003/selfie.jpg',
    -- not a submission id at all
    '00000000-0000-0000-0000-0000000c2001/not-a-uuid/selfie.jpg',
    -- no submission folder
    '00000000-0000-0000-0000-0000000c2001/selfie.jpg'
  ] LOOP
    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner)
      VALUES ('kyc-documents', bad, '00000000-0000-0000-0000-0000000c2001');
      RAISE EXCEPTION 'NOERROR: upload allowed for %', bad;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;

  -- the owner cannot read back what they uploaded
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'kyc-documents') THEN
    RAISE EXCEPTION 'owner must not be able to SELECT kyc-documents objects';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
