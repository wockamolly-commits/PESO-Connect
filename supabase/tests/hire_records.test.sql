-- Hire records tests. Run against the LOCAL database only.
BEGIN;

-- These fixtures insert public.users rows themselves; drop the signup trigger
-- (202612100004) for this transaction only, it comes back on ROLLBACK.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- Fixtures: one employer, two jobseekers, two jobs
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-00000000e001', 'emp@test.local'),
  ('00000000-0000-0000-0000-00000000b001', 'js1@test.local'),
  ('00000000-0000-0000-0000-00000000b002', 'js2@test.local');
INSERT INTO public.users (id, email, role, subtype, name) VALUES
  ('00000000-0000-0000-0000-00000000e001', 'emp@test.local', 'employer', NULL, 'Emp Owner'),
  ('00000000-0000-0000-0000-00000000b001', 'js1@test.local', 'user', 'jobseeker', 'Js One'),
  ('00000000-0000-0000-0000-00000000b002', 'js2@test.local', 'user', 'jobseeker', 'Js Two');
INSERT INTO public.employer_profiles (id, company_name) VALUES
  ('00000000-0000-0000-0000-00000000e001', 'Acme Corp');
INSERT INTO public.schools (id, name, province, city, level, status, source) VALUES
  ('00000000-0000-0000-0000-0000000000f1', 'Hire Test College', 'Negros Occidental', 'San Carlos City', 'tertiary', 'approved', 'seed');
INSERT INTO public.jobseeker_profiles (id, surname, first_name, school_name, province, city, did_not_graduate, currently_in_school, school_id) VALUES
  ('00000000-0000-0000-0000-00000000b001', 'One', 'Js', 'Hire Test College', 'Negros Occidental', 'San Carlos City', false, true, '00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-00000000b002', 'Two', 'Js', 'Some Free Text School', 'Cebu', 'Cebu City', true, false, NULL);
INSERT INTO public.job_postings (id, employer_id, employer_name, title, status, vacancies) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000e001', 'Acme Corp', 'Cashier', 'open', 5),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-00000000e001', 'Acme Corp', 'Driver', 'open', 5);
INSERT INTO public.applications (id, job_id, user_id, job_title, status) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000b001', 'Cashier', 'pending'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-00000000b002', NULL, 'pending');

-- 0. Structure: RLS on, no policies, no client privileges
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.hire_records'::regclass) THEN
    RAISE EXCEPTION 'RLS not enabled on hire_records';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hire_records') THEN
    RAISE EXCEPTION 'hire_records must have no client policies';
  END IF;
  IF has_table_privilege('authenticated', 'public.hire_records', 'SELECT')
     OR has_table_privilege('anon', 'public.hire_records', 'SELECT') THEN
    RAISE EXCEPTION 'clients must not have table privileges on hire_records';
  END IF;
END $$;

-- 1. Hire -> exactly 1 record, not reversed; vacancy guard unaffected (still 5)
CREATE TEMP TABLE _vac_before AS
  SELECT vacancies, status FROM public.job_postings WHERE id = '00000000-0000-0000-0000-0000000000c1';
UPDATE public.applications SET status = 'hired'
 WHERE id = '00000000-0000-0000-0000-0000000000d1';
-- Existing guard (BEFORE INSERT only) neither decrements vacancies nor closes the job on a status
-- update, so the expected outcome is vacancies = 5, status = 'open', unchanged by the hire trigger.
DO $$
DECLARE v integer; st text;
BEGIN
  SELECT vacancies, status INTO v, st FROM public.job_postings WHERE id = '00000000-0000-0000-0000-0000000000c1';
  IF v IS DISTINCT FROM 5 OR st IS DISTINCT FROM 'open'
     OR (SELECT (vacancies, status) FROM _vac_before) IS DISTINCT FROM ROW(5, 'open'::text) THEN
    RAISE EXCEPTION 'vacancy outcome changed by hire: before/after = %, (%,%), expected 5/open', (SELECT row(vacancies,status) FROM _vac_before), v, st;
  END IF;
END $$;
-- Guard trigger still exists and still rejects inserts into a job with no vacancies
INSERT INTO public.job_postings (id, employer_id, employer_name, title, status, vacancies) VALUES
  ('00000000-0000-0000-0000-0000000000c9', '00000000-0000-0000-0000-00000000e001', 'Acme Corp', 'Full Job', 'open', 0);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_applications_guard_vacancies' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'vacancy guard trigger missing';
  END IF;
  BEGIN
    INSERT INTO public.applications (job_id, user_id, status)
    VALUES ('00000000-0000-0000-0000-0000000000c9', '00000000-0000-0000-0000-00000000b002', 'pending');
    RAISE EXCEPTION 'guard did not block insert into job with 0 vacancies';
  EXCEPTION WHEN check_violation THEN
    NULL; -- expected: job_full / job_closed (23514)
  END;
END $$;
DO $$
DECLARE r public.hire_records;
BEGIN
  SELECT * INTO r FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1';
  IF NOT FOUND THEN RAISE EXCEPTION 'no hire record after hire'; END IF;
  IF r.reversed_at IS NOT NULL THEN RAISE EXCEPTION 'reversed_at should be null'; END IF;
  IF r.employer_name IS DISTINCT FROM 'Acme Corp' OR r.job_title IS DISTINCT FROM 'Cashier'
     OR r.jobseeker_id <> '00000000-0000-0000-0000-00000000b001'
     OR r.employer_id <> '00000000-0000-0000-0000-00000000e001'
     OR r.job_id <> '00000000-0000-0000-0000-0000000000c1' THEN
    RAISE EXCEPTION 'hire record fields wrong: %', r;
  END IF;
END $$;

-- 2. Hire -> shortlisted sets reversed_at
UPDATE public.applications SET status = 'shortlisted'
 WHERE id = '00000000-0000-0000-0000-0000000000d1';
DO $$
BEGIN
  IF (SELECT reversed_at FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1') IS NULL THEN
    RAISE EXCEPTION 'reversed_at should be set after leaving hired';
  END IF;
END $$;

-- 3. Hired again -> still 1 record, reversed_at null, new hired_at
UPDATE public.hire_records SET hired_at = hired_at - interval '1 day'
 WHERE application_id = '00000000-0000-0000-0000-0000000000d1';
DO $$
DECLARE old_h timestamptz;
BEGIN
  SELECT hired_at INTO old_h FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1';
  UPDATE public.applications SET status = 'hired' WHERE id = '00000000-0000-0000-0000-0000000000d1';
  IF (SELECT count(*) FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1') <> 1 THEN
    RAISE EXCEPTION 'expected exactly 1 record after re-hire';
  END IF;
  IF (SELECT reversed_at FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1') IS NOT NULL THEN
    RAISE EXCEPTION 'reversed_at should be null after re-hire';
  END IF;
  IF (SELECT hired_at FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1') <= old_h THEN
    RAISE EXCEPTION 're-hire must set a new hired_at';
  END IF;
END $$;

-- 3b. Trigger firing again on an active record keeps original hired_at
UPDATE public.hire_records SET hired_at = hired_at - interval '1 day'
 WHERE application_id = '00000000-0000-0000-0000-0000000000d1';
DO $$
DECLARE h1 timestamptz; h2 timestamptz;
BEGIN
  SELECT hired_at INTO h1 FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1';
  UPDATE public.applications SET status = 'hired' WHERE id = '00000000-0000-0000-0000-0000000000d1';
  SELECT hired_at INTO h2 FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1';
  IF h1 IS DISTINCT FROM h2 THEN RAISE EXCEPTION 'active record must keep original hired_at'; END IF;
END $$;

-- 4. (finding 6) Employer-path update succeeds for ordinary missing data: no employer profile, null title
DELETE FROM public.employer_profiles WHERE id = '00000000-0000-0000-0000-00000000e001';
UPDATE public.applications SET status = 'hired' WHERE id = '00000000-0000-0000-0000-0000000000d2';
DO $$
DECLARE r public.hire_records;
BEGIN
  SELECT * INTO r FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d2';
  IF NOT FOUND THEN RAISE EXCEPTION 'no record without employer profile'; END IF;
  IF r.job_title IS DISTINCT FROM 'Driver' THEN RAISE EXCEPTION 'job_title should fall back to posting title, got %', r.job_title; END IF;
  IF r.employer_name IS DISTINCT FROM 'Acme Corp' THEN RAISE EXCEPTION 'employer_name should fall back, got %', r.employer_name; END IF;
END $$;

-- 5. Deleting the job posting cascades the application; record survives with job_title, not reversed
DELETE FROM public.job_postings WHERE id = '00000000-0000-0000-0000-0000000000c1';
DO $$
DECLARE r public.hire_records;
BEGIN
  IF EXISTS (SELECT 1 FROM public.applications WHERE id = '00000000-0000-0000-0000-0000000000d1') THEN
    RAISE EXCEPTION 'application should be cascade deleted';
  END IF;
  SELECT * INTO r FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1';
  IF NOT FOUND OR r.job_title IS DISTINCT FROM 'Cashier' OR r.reversed_at IS NOT NULL THEN
    RAISE EXCEPTION 'record must survive job deletion intact: %', r;
  END IF;
END $$;

-- 6. Deleting the jobseeker's users row keeps the record with snapshot filled
DELETE FROM public.users WHERE id = '00000000-0000-0000-0000-00000000b001';
DO $$
DECLARE r public.hire_records;
BEGIN
  SELECT * INTO r FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d1';
  IF NOT FOUND THEN RAISE EXCEPTION 'record lost after user deletion'; END IF;
  IF r.snap_school_name IS DISTINCT FROM 'Hire Test College' OR r.snap_city IS DISTINCT FROM 'San Carlos City'
     OR r.snap_province IS DISTINCT FROM 'Negros Occidental' OR r.snapshot_at IS NULL
     OR r.snap_school_id IS DISTINCT FROM '00000000-0000-0000-0000-0000000000f1'
     OR r.snap_currently_in_school IS DISTINCT FROM true OR r.snap_did_not_graduate IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'snapshot wrong: %', r;
  END IF;
  IF r.reversed_at IS NOT NULL THEN RAISE EXCEPTION 'cascade delete must not reverse the hire'; END IF;
END $$;

-- 6b. Profile with null school_id: snap_school_id stays null, name copied
DELETE FROM public.users WHERE id = '00000000-0000-0000-0000-00000000b002';
DO $$
DECLARE r public.hire_records;
BEGIN
  SELECT * INTO r FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d2';
  IF r.snap_school_id IS NOT NULL OR r.snap_school_name IS DISTINCT FROM 'Some Free Text School'
     OR r.snap_did_not_graduate IS DISTINCT FROM true OR r.snapshot_at IS NULL THEN
    RAISE EXCEPTION 'null school snapshot wrong: %', r;
  END IF;
END $$;

-- 7. Backfill is idempotent (same statement as the migration)
INSERT INTO public.job_postings (id, employer_id, employer_name, title, status, vacancies) VALUES
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-00000000e001', 'Acme Corp', 'Clerk', 'open', 5);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-00000000b003', 'js3@test.local');
INSERT INTO public.users (id, email, role, subtype, name) VALUES ('00000000-0000-0000-0000-00000000b003', 'js3@test.local', 'user', 'jobseeker', 'Js Three');
INSERT INTO public.applications (id, job_id, user_id, status) VALUES
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-00000000b003', 'hired');
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d3') THEN
    RAISE EXCEPTION 'insert as hired must create a record via the trigger';
  END IF;
END $$;
DELETE FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d3';
INSERT INTO public.application_status_history (application_id, status, changed_at)
VALUES ('00000000-0000-0000-0000-0000000000d3', 'hired', now() - interval '3 days');

DO $$
DECLARE n1 integer; n2 integer;
BEGIN
  n1 := public.reconcile_hire_records();
  n2 := public.reconcile_hire_records();
  IF n1 <> 1 OR n2 <> 0 THEN RAISE EXCEPTION 'reconcile not idempotent: first %, second %', n1, n2; END IF;
  IF (SELECT hired_at FROM public.hire_records WHERE application_id = '00000000-0000-0000-0000-0000000000d3') > now() - interval '2 days' THEN
    RAISE EXCEPTION 'reconcile hired_at should come from status history';
  END IF;
  IF has_function_privilege('authenticated', 'public.reconcile_hire_records()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.reconcile_hire_records()', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.reconcile_hire_records()', 'EXECUTE') THEN
    RAISE EXCEPTION 'reconcile_hire_records privileges wrong';
  END IF;
END $$;

ROLLBACK;
