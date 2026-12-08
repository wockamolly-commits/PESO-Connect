-- School review RPCs and re-verification bypass tests. Run against the LOCAL database only.
BEGIN;

-- Fixtures: two admins-in-waiting (one with manage_schools), four jobseekers
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-00000000a001', 'rev@test.local'),
  ('00000000-0000-0000-0000-00000000a002', 'noperm@test.local'),
  ('00000000-0000-0000-0000-00000000b101', 'js101@test.local'),
  ('00000000-0000-0000-0000-00000000b102', 'js102@test.local'),
  ('00000000-0000-0000-0000-00000000b103', 'js103@test.local'),
  ('00000000-0000-0000-0000-00000000b104', 'js104@test.local');
INSERT INTO public.users (id, email, role, subtype, name, is_verified) VALUES
  ('00000000-0000-0000-0000-00000000a001', 'rev@test.local',    'admin', NULL, 'Reviewer', false),
  ('00000000-0000-0000-0000-00000000a002', 'noperm@test.local', 'admin', NULL, 'No Perm',  false),
  ('00000000-0000-0000-0000-00000000b101', 'js101@test.local', 'user', 'jobseeker', 'Js 101', true),
  ('00000000-0000-0000-0000-00000000b102', 'js102@test.local', 'user', 'jobseeker', 'Js 102', true),
  ('00000000-0000-0000-0000-00000000b103', 'js103@test.local', 'user', 'jobseeker', 'Js 103', true),
  ('00000000-0000-0000-0000-00000000b104', 'js104@test.local', 'user', 'jobseeker', 'Js 104', true);
INSERT INTO public.admin_access (user_id, admin_level, permissions) VALUES
  ('00000000-0000-0000-0000-00000000a001', 'sub-admin', ARRAY['manage_schools']),
  ('00000000-0000-0000-0000-00000000a002', 'sub-admin', ARRAY[]::text[]);

INSERT INTO public.schools (id, name, province, city, level, status, source) VALUES
  ('00000000-0000-0000-0000-0000000005a1', 'CPSU - DJVV Campus',  'Negros Occidental', 'San Carlos City', 'tertiary', 'pending',  'user_submitted'),
  ('00000000-0000-0000-0000-0000000005a2', 'Merge Source',        'Negros Occidental', 'San Carlos City', 'tertiary', 'pending',  'user_submitted'),
  ('00000000-0000-0000-0000-0000000005a3', 'Merge Target',        'Negros Occidental', 'San Carlos City', 'tertiary', 'approved', 'seed'),
  ('00000000-0000-0000-0000-0000000005a4', 'Typed Nonsense',      'Negros Occidental', 'San Carlos City', 'basic',    'pending',  'user_submitted'),
  ('00000000-0000-0000-0000-0000000005a5', 'Dupe Target College', 'Negros Occidental', 'San Carlos City', 'tertiary', 'approved', 'seed'),
  ('00000000-0000-0000-0000-0000000005a6', 'Dupe Typo College',   'Negros Occidental', 'San Carlos City', 'tertiary', 'pending',  'user_submitted'),
  ('00000000-0000-0000-0000-0000000005a7', 'Verifier Typo',       'Negros Occidental', 'San Carlos City', 'tertiary', 'pending',  'user_submitted'),
  ('00000000-0000-0000-0000-0000000005a8', 'Admin Approve Typo',  'Negros Occidental', 'San Carlos City', 'tertiary', 'pending',  'user_submitted');

INSERT INTO public.jobseeker_profiles
  (id, surname, first_name, school_name, province, city, did_not_graduate, currently_in_school,
   school_id, is_verified, jobseeker_status, profile_modified_since_verification) VALUES
  ('00000000-0000-0000-0000-00000000b101', 'One',   'Js', 'CPSU - DJVV Campus', 'Negros Occidental', 'San Carlos City', false, true,
   '00000000-0000-0000-0000-0000000005a1', true, 'verified', false),
  ('00000000-0000-0000-0000-00000000b102', 'Two',   'Js', 'Merge Source',       'Negros Occidental', 'San Carlos City', false, true,
   '00000000-0000-0000-0000-0000000005a2', true, 'verified', false),
  ('00000000-0000-0000-0000-00000000b103', 'Three', 'Js', 'Typed Nonsense',     'Negros Occidental', 'San Carlos City', false, true,
   '00000000-0000-0000-0000-0000000005a4', true, 'verified', false),
  ('00000000-0000-0000-0000-00000000b104', 'Four',  'Js', 'Verifier Typo',      'Negros Occidental', 'San Carlos City', false, true,
   '00000000-0000-0000-0000-0000000005a7', true, 'verified', false);

-- Helper: current profile flag
CREATE FUNCTION pg_temp.flag(p uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT profile_modified_since_verification FROM public.jobseeker_profiles WHERE id = p
$$;

-- 0. Structure: grants
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.admin_review_school(uuid,text,text,text,text,text,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.admin_list_schools(text,text,integer,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.admin_add_school(text,text,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.school_apply_verification(uuid,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute school review RPCs';
  END IF;
  IF has_function_privilege('authenticated', 'public.school_apply_verification(uuid,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not execute school_apply_verification';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.school_apply_verification(uuid,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role must execute school_apply_verification';
  END IF;
  IF has_function_privilege('authenticated', 'public.school_relink_profiles(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.school_relink_profiles(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'school_relink_profiles must not be granted to clients';
  END IF;
END $$;

-- 1. AI verification renames the school and the verified profile, flag stays false
SET LOCAL ROLE service_role;
DO $$
DECLARE r text;
BEGIN
  r := public.school_apply_verification(
    '00000000-0000-0000-0000-0000000005a1',
    'Central Philippines State University - Don Jose Vicente Villaruz Campus',
    '{"source":"test"}'::jsonb);
  IF r <> 'approved' THEN RAISE EXCEPTION 'expected approved, got %', r; END IF;
END $$;
RESET ROLE;

DO $$
DECLARE s public.schools; p public.jobseeker_profiles;
BEGIN
  SELECT * INTO s FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000005a1';
  IF s.status <> 'approved' OR s.source <> 'ai_verified'
     OR s.name <> 'Central Philippines State University - Don Jose Vicente Villaruz Campus'
     OR s.evidence ->> 'source' IS DISTINCT FROM 'test' THEN
    RAISE EXCEPTION 'school not approved/renamed/evidenced correctly: %', s;
  END IF;
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000b101';
  IF p.school_name <> s.name THEN
    RAISE EXCEPTION 'profile school_name not synced: %', p.school_name;
  END IF;
  IF p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'system rename must not set profile_modified_since_verification';
  END IF;
  IF coalesce(current_setting('peso.school_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'bypass flag leaked: %', current_setting('peso.school_system_update', true);
  END IF;
END $$;

-- 1b. Already-approved row: nothing changes
SET LOCAL ROLE service_role;
DO $$
DECLARE r text;
BEGIN
  r := public.school_apply_verification(
    '00000000-0000-0000-0000-0000000005a1', 'Some Other Official Name', '{"source":"again"}'::jsonb);
  IF r <> 'unchanged' THEN RAISE EXCEPTION 'expected unchanged, got %', r; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT name FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000005a1')
       <> 'Central Philippines State University - Don Jose Vicente Villaruz Campus'
     OR (SELECT evidence ->> 'source' FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000005a1') <> 'test'
     OR (SELECT school_name FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000b101')
       <> 'Central Philippines State University - Don Jose Vicente Villaruz Campus' THEN
    RAISE EXCEPTION 'apply_verification on an approved row changed something';
  END IF;
END $$;

-- 1c. Official name that already exists as an approved school: merge
SET LOCAL ROLE service_role;
DO $$
DECLARE r text;
BEGIN
  r := public.school_apply_verification(
    '00000000-0000-0000-0000-0000000005a7', 'MERGE target', '{"source":"test"}'::jsonb);
  IF r <> 'merged' THEN RAISE EXCEPTION 'expected merged, got %', r; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE s public.schools; p public.jobseeker_profiles;
BEGIN
  SELECT * INTO s FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000005a7';
  IF s.status <> 'rejected' OR s.merged_into <> '00000000-0000-0000-0000-0000000005a3' THEN
    RAISE EXCEPTION 'pending row not rejected/merged_into: %', s;
  END IF;
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000b104';
  IF p.school_id <> '00000000-0000-0000-0000-0000000005a3' OR p.school_name <> 'Merge Target'
     OR p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'profile not relinked silently on verification merge: %', p;
  END IF;
END $$;

-- 2. Jobseeker edits under each trigger alone, then both together.
--    (trg_jobseeker_reverification = fn_set_jobseeker_reverification_flag,
--     trg_jobseeker_profiles_reverification_guard = jobseeker_profiles_reverification_guard)
DO $$
DECLARE
  t text;
  other text;
  i int := 0;
  sid uuid;
BEGIN
  FOREACH t IN ARRAY ARRAY['trg_jobseeker_reverification', 'trg_jobseeker_profiles_reverification_guard'] LOOP
    i := i + 1;
    other := CASE WHEN i = 1 THEN 'trg_jobseeker_profiles_reverification_guard' ELSE 'trg_jobseeker_reverification' END;
    sid := ('00000000-0000-0000-0000-00000000c00' || i)::uuid;

    -- reset: neither trigger, point profile at a fresh pending school
    EXECUTE 'ALTER TABLE public.jobseeker_profiles DISABLE TRIGGER ' || t;
    EXECUTE 'ALTER TABLE public.jobseeker_profiles DISABLE TRIGGER ' || other;
    INSERT INTO public.schools (id, name, province, city, level, status, source)
    VALUES (sid, 'Isolation Pending ' || i, 'Negros Occidental', 'San Carlos City', 'tertiary', 'pending', 'user_submitted');
    UPDATE public.jobseeker_profiles
       SET school_id = sid, school_name = 'Isolation Pending ' || i, profile_modified_since_verification = false
     WHERE id = '00000000-0000-0000-0000-00000000b101';
    EXECUTE 'ALTER TABLE public.jobseeker_profiles ENABLE TRIGGER ' || t;

    -- system rename leaves the flag false
    PERFORM public.school_apply_verification(sid, 'Isolation Official ' || i, NULL);
    IF pg_temp.flag('00000000-0000-0000-0000-00000000b101') THEN
      RAISE EXCEPTION '% alone: system rename set the flag', t;
    END IF;
    IF (SELECT school_name FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000b101') <> 'Isolation Official ' || i THEN
      RAISE EXCEPTION '% alone: profile not renamed', t;
    END IF;

    -- user switching to a different school sets the flag
    UPDATE public.jobseeker_profiles SET school_name = 'A Totally Different School'
     WHERE id = '00000000-0000-0000-0000-00000000b101';
    IF NOT pg_temp.flag('00000000-0000-0000-0000-00000000b101') THEN
      RAISE EXCEPTION '% alone: user school change did not set the flag', t;
    END IF;

    -- user changing only case/punctuation leaves it false
    EXECUTE 'ALTER TABLE public.jobseeker_profiles DISABLE TRIGGER ' || t;
    UPDATE public.jobseeker_profiles SET profile_modified_since_verification = false
     WHERE id = '00000000-0000-0000-0000-00000000b101';
    EXECUTE 'ALTER TABLE public.jobseeker_profiles ENABLE TRIGGER ' || t;
    UPDATE public.jobseeker_profiles SET school_name = '  A TOTALLY different school!! '
     WHERE id = '00000000-0000-0000-0000-00000000b101';
    IF pg_temp.flag('00000000-0000-0000-0000-00000000b101') THEN
      RAISE EXCEPTION '% alone: case/punctuation-only change set the flag', t;
    END IF;

    EXECUTE 'ALTER TABLE public.jobseeker_profiles ENABLE TRIGGER ' || other;
  END LOOP;
END $$;

-- Both triggers enabled: a first_name change still sets the flag
DO $$
BEGIN
  UPDATE public.jobseeker_profiles SET profile_modified_since_verification = false
   WHERE id = '00000000-0000-0000-0000-00000000b101';
  UPDATE public.jobseeker_profiles SET first_name = 'Renamed'
   WHERE id = '00000000-0000-0000-0000-00000000b101';
  IF NOT pg_temp.flag('00000000-0000-0000-0000-00000000b101') THEN
    RAISE EXCEPTION 'first_name change must still set the flag';
  END IF;
  -- and the same with only fn_set enabled
  UPDATE public.jobseeker_profiles SET profile_modified_since_verification = false
   WHERE id = '00000000-0000-0000-0000-00000000b101';
  ALTER TABLE public.jobseeker_profiles DISABLE TRIGGER trg_jobseeker_profiles_reverification_guard;
  UPDATE public.jobseeker_profiles SET first_name = 'Renamed Again'
   WHERE id = '00000000-0000-0000-0000-00000000b101';
  ALTER TABLE public.jobseeker_profiles ENABLE TRIGGER trg_jobseeker_profiles_reverification_guard;
  IF NOT pg_temp.flag('00000000-0000-0000-0000-00000000b101') THEN
    RAISE EXCEPTION 'first_name change must set the flag under fn_set_jobseeker_reverification_flag';
  END IF;
  -- point the profile back at the first school for the admin tests below
  UPDATE public.jobseeker_profiles
     SET school_id = '00000000-0000-0000-0000-0000000005a1',
         school_name = (SELECT name FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000005a1')
   WHERE id = '00000000-0000-0000-0000-00000000b101';
END $$;

-- 3. Admin RPCs require manage_schools (42501)
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000a002","role":"authenticated"}';
DO $$
DECLARE
  stmt text;
BEGIN
  FOREACH stmt IN ARRAY ARRAY[
    $q$select * from public.admin_list_schools('pending', null)$q$,
    $q$select public.admin_review_school('00000000-0000-0000-0000-0000000005a4', 'reject')$q$,
    $q$select public.admin_add_school('Nope College', 'Negros Occidental', 'San Carlos City', 'tertiary')$q$
  ] LOOP
    BEGIN
      EXECUTE stmt;
      RAISE EXCEPTION 'expected 42501 for: %', stmt;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END LOOP;
END $$;
-- no session at all
SET LOCAL request.jwt.claims = '';
DO $$
BEGIN
  BEGIN
    PERFORM public.admin_add_school('Nope College', 'Negros Occidental', 'San Carlos City', 'tertiary');
    RAISE EXCEPTION 'expected 42501 without a session';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- 4. Reviewer with manage_schools
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}';

-- 4a. merge relinks profiles and marks merged_into
SELECT public.admin_review_school('00000000-0000-0000-0000-0000000005a2', 'merge', p_merge_into => '00000000-0000-0000-0000-0000000005a3');
RESET ROLE;
DO $$
DECLARE s public.schools; p public.jobseeker_profiles;
BEGIN
  SELECT * INTO s FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000005a2';
  IF s.status <> 'rejected' OR s.merged_into <> '00000000-0000-0000-0000-0000000005a3'
     OR s.reviewed_by <> '00000000-0000-0000-0000-00000000a001' THEN
    RAISE EXCEPTION 'merge did not reject/mark merged_into/reviewed_by: %', s;
  END IF;
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000b102';
  IF p.school_id <> '00000000-0000-0000-0000-0000000005a3' OR p.school_name <> 'Merge Target'
     OR p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'merge did not relink the profile silently: %', p;
  END IF;
END $$;

-- 4b. reject nulls school_id and keeps school_name
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}';
SELECT public.admin_review_school('00000000-0000-0000-0000-0000000005a4', 'reject');
RESET ROLE;
DO $$
DECLARE p public.jobseeker_profiles;
BEGIN
  IF (SELECT status FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000005a4') <> 'rejected' THEN
    RAISE EXCEPTION 'reject did not set status';
  END IF;
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000b103';
  IF p.school_id IS NOT NULL OR p.school_name <> 'Typed Nonsense' OR p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'reject must null school_id, keep school_name and not set the flag: %', p;
  END IF;
END $$;

-- 4c. approve with a corrected name: source becomes admin; AI-verified source is kept on update
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}';
SELECT public.admin_review_school('00000000-0000-0000-0000-0000000005a8', 'approve', p_name => 'Admin Approved College', p_level => 'techvoc');
SELECT public.admin_review_school('00000000-0000-0000-0000-0000000005a1', 'update', p_name => 'CPSU Don Jose Vicente Villaruz Campus');
RESET ROLE;
DO $$
DECLARE s public.schools;
BEGIN
  SELECT * INTO s FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000005a8';
  IF s.status <> 'approved' OR s.source <> 'admin' OR s.name <> 'Admin Approved College'
     OR s.level <> 'techvoc' OR s.reviewed_by <> '00000000-0000-0000-0000-00000000a001' THEN
    RAISE EXCEPTION 'approve with corrections wrong: %', s;
  END IF;
  SELECT * INTO s FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000005a1';
  IF s.source <> 'ai_verified' OR s.name <> 'CPSU Don Jose Vicente Villaruz Campus' THEN
    RAISE EXCEPTION 'update wrong: %', s;
  END IF;
  IF (SELECT school_name FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000b101')
       <> 'CPSU Don Jose Vicente Villaruz Campus' THEN
    RAISE EXCEPTION 'admin rename did not sync linked profile school_name';
  END IF;
END $$;

-- 4d. approving/renaming onto an existing school gives school_already_exists / 23505
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}';
DO $$
BEGIN
  BEGIN
    PERFORM public.admin_review_school('00000000-0000-0000-0000-0000000005a6', 'approve', p_name => 'dupe target COLLEGE');
    RAISE EXCEPTION 'collision should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> '23505' OR SQLERRM NOT LIKE 'school_already_exists%' THEN
      RAISE EXCEPTION 'expected school_already_exists/23505, got % / %', SQLSTATE, SQLERRM;
    END IF;
  END;
  BEGIN
    PERFORM public.admin_add_school('Dupe Target College', 'Negros Occidental', 'San Carlos City', 'tertiary');
    RAISE EXCEPTION 'admin_add_school collision should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> '23505' OR SQLERRM NOT LIKE 'school_already_exists%' THEN
      RAISE EXCEPTION 'expected school_already_exists/23505 from add, got % / %', SQLSTATE, SQLERRM;
    END IF;
  END;
END $$;

-- 4e. invalid requests
DO $$
DECLARE
  stmt text;
BEGIN
  FOREACH stmt IN ARRAY ARRAY[
    $q$select public.admin_review_school('00000000-0000-0000-0000-0000000005a6', 'explode')$q$,
    $q$select public.admin_review_school('00000000-0000-0000-0000-0000000fffff', 'approve')$q$,
    $q$select public.admin_review_school('00000000-0000-0000-0000-0000000005a6', 'merge', p_merge_into => '00000000-0000-0000-0000-0000000005a6')$q$,
    $q$select public.admin_review_school('00000000-0000-0000-0000-0000000005a6', 'merge', p_merge_into => '00000000-0000-0000-0000-0000000005a4')$q$,
    $q$select public.admin_review_school('00000000-0000-0000-0000-0000000005a6', 'merge')$q$
  ] LOOP
    BEGIN
      EXECUTE stmt;
      RAISE EXCEPTION 'expected an error for: %', stmt;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM LIKE 'expected an error%' THEN RAISE; END IF;
      IF SQLERRM !~ '^(invalid_action|school_not_found|cannot_merge_into_self|merge_target_not_approved|merge_target_required)' THEN
        RAISE EXCEPTION 'unclear error for %: % / %', stmt, SQLSTATE, SQLERRM;
      END IF;
    END;
  END LOOP;
END $$;

-- 4f. admin_add_school and admin_list_schools
SELECT set_config('test.new_id',
  public.admin_add_school('  Brand New Institute ', 'Negros Occidental', 'Bacolod City', 'techvoc')::text, true);
RESET ROLE;
DO $$
DECLARE s public.schools;
BEGIN
  SELECT * INTO s FROM public.schools WHERE id = current_setting('test.new_id')::uuid;
  IF s.status <> 'approved' OR s.source <> 'admin' OR s.name <> 'Brand New Institute'
     OR s.reviewed_by <> '00000000-0000-0000-0000-00000000a001' THEN
    RAISE EXCEPTION 'admin_add_school wrong: %', s;
  END IF;
END $$;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
  n int;
  total bigint;
  lp bigint;
BEGIN
  SELECT count(*), max(total_count) INTO n, total FROM public.admin_list_schools('approved', 'brand new');
  IF n <> 1 OR total <> 1 THEN RAISE EXCEPTION 'list search returned % rows (total %)', n, total; END IF;

  SELECT linked_profiles INTO lp FROM public.admin_list_schools('approved', 'merge target');
  IF lp <> 2 THEN RAISE EXCEPTION 'linked_profiles expected 2, got %', lp; END IF;

  SELECT count(*), max(total_count) INTO n, total FROM public.admin_list_schools('approved', NULL, 1, 0);
  IF n <> 1 OR total < 2 THEN RAISE EXCEPTION 'paging wrong: % rows, total %', n, total; END IF;
  IF EXISTS (SELECT 1 FROM public.admin_list_schools('pending', NULL) WHERE status <> 'pending') THEN
    RAISE EXCEPTION 'status filter leaked other statuses';
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
