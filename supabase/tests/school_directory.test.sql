-- School directory schema tests. Run against the LOCAL database only.
-- Every fixture school lives in the made-up location 'ZZ-T2 Province' / 'ZZ-T2 City'
-- (or 'ZZ-T2 Other City'), which cannot exist in the seeded directory, so the
-- assertions hold whether or not the seed migrations have been applied.
BEGIN;

-- 1. school_name_norm vectors (shared with src/utils/schoolName.test.js)
DO $$
DECLARE
  v record;
BEGIN
  FOR v IN
    SELECT * FROM (VALUES
      ('  CPSU - DJVV Campus ',            'cpsu djvv campus'),
      ('St. Paul University Dumaguete',    'st paul university dumaguete'),
      ('Tañon College',                    'tañon college'),
      ('Asian college of technology',      'asian college of technology'),
      ('Arts & Trades',                    'arts and trades'),
      ('',                                 ''),
      ('A&B Institute',                    'a and b institute'),
      (E'TAN\u0303ON College',             'tañon college')
    ) AS t(input, expected)
  LOOP
    IF public.school_name_norm(v.input) IS DISTINCT FROM v.expected THEN
      RAISE EXCEPTION 'school_name_norm(%) = %, expected %', v.input, public.school_name_norm(v.input), v.expected;
    END IF;
  END LOOP;
END $$;

-- Generated column agrees with the function
INSERT INTO public.schools (id, name, province, city, level, status, source)
VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'Approved Seed College', 'ZZ-T2 Province', 'ZZ-T2 City', 'tertiary', 'approved', 'seed'),
  ('00000000-0000-0000-0000-0000000000a2', 'Pending Place',         'ZZ-T2 Province', 'ZZ-T2 City', 'basic',    'pending',  'user_submitted'),
  ('00000000-0000-0000-0000-0000000000a3', 'Rejected Place',        'ZZ-T2 Province', 'ZZ-T2 City', 'basic',    'rejected', 'user_submitted'),
  ('00000000-0000-0000-0000-0000000000a4', 'Other City College',    'ZZ-T2 Province', 'ZZ-T2 Other City',    'tertiary', 'approved', 'seed');

DO $$
BEGIN
  IF (SELECT name_norm FROM public.schools WHERE id = '00000000-0000-0000-0000-0000000000a1') <> 'approved seed college' THEN
    RAISE EXCEPTION 'name_norm generated column is wrong';
  END IF;
END $$;

-- 2. RLS enabled, no client policies, no direct table access
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.schools'::regclass) THEN
    RAISE EXCEPTION 'RLS not enabled on schools';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'schools') THEN
    RAISE EXCEPTION 'schools must have no client policies';
  END IF;
  IF has_table_privilege('authenticated', 'public.schools', 'SELECT')
     OR has_table_privilege('anon', 'public.schools', 'SELECT') THEN
    RAISE EXCEPTION 'clients must not have direct table privileges on schools';
  END IF;
  IF has_function_privilege('anon', 'public.submit_school(text,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.list_schools(text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_school(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute school RPCs';
  END IF;
END $$;

-- 3. list_schools omits pending and rejected rows
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

DO $$
DECLARE
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.list_schools('ZZ-T2 Province', 'ZZ-T2 City');
  IF n <> 1 THEN
    RAISE EXCEPTION 'list_schools returned % rows, expected 1 approved', n;
  END IF;
  IF (SELECT name FROM public.list_schools('ZZ-T2 Province', 'ZZ-T2 City')) <> 'Approved Seed College' THEN
    RAISE EXCEPTION 'list_schools returned the wrong school';
  END IF;
  IF (SELECT status FROM public.get_school('00000000-0000-0000-0000-0000000000a2')) <> 'pending' THEN
    RAISE EXCEPTION 'get_school did not return the pending row';
  END IF;
END $$;

-- 4. Duplicate submissions by a second user return the same row
DO $$
DECLARE
  first_id uuid;
  second_id uuid;
  n integer;
BEGIN
  SELECT id INTO first_id FROM public.submit_school('Colegio de Sta. Rita', 'ZZ-T2 Province', 'ZZ-T2 City');
  PERFORM set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
  SELECT id INTO second_id FROM public.submit_school('colegio de sta rita', 'ZZ-T2 Province', 'ZZ-T2 City');
  IF first_id IS NULL OR first_id IS DISTINCT FROM second_id THEN
    RAISE EXCEPTION 'duplicate submission created a new row (% vs %)', first_id, second_id;
  END IF;
END $$;

RESET ROLE;
DO $$
DECLARE
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.schools WHERE name_norm = 'colegio de sta rita' AND province = 'ZZ-T2 Province' AND city = 'ZZ-T2 City';
  IF n <> 1 THEN
    RAISE EXCEPTION 'expected 1 row for colegio de sta rita, found %', n;
  END IF;
  IF (SELECT status || '/' || source FROM public.schools WHERE name_norm = 'colegio de sta rita' AND province = 'ZZ-T2 Province' AND city = 'ZZ-T2 City') <> 'pending/user_submitted' THEN
    RAISE EXCEPTION 'submitted school must be pending/user_submitted';
  END IF;
  IF (SELECT submitted_by FROM public.schools WHERE name_norm = 'colegio de sta rita' AND province = 'ZZ-T2 Province' AND city = 'ZZ-T2 City') <> '11111111-1111-1111-1111-111111111111' THEN
    RAISE EXCEPTION 'submitted_by must be the first submitter';
  END IF;
END $$;

-- 5. Short names are rejected
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
DO $$
BEGIN
  BEGIN
    PERFORM public.submit_school('  ab ', 'ZZ-T2 Province', 'ZZ-T2 City');
    RAISE EXCEPTION 'short name should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'school_name_too_short' THEN
      RAISE EXCEPTION 'expected school_name_too_short, got %', SQLERRM;
    END IF;
  END;
END $$;

-- 5b. Punctuation-only names normalise to '' and are rejected
DO $$
BEGIN
  BEGIN
    PERFORM public.submit_school('---', 'ZZ-T2 Province', 'ZZ-T2 City');
    RAISE EXCEPTION 'punctuation-only name should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'school_name_too_short' THEN
      RAISE EXCEPTION 'expected school_name_too_short, got %', SQLERRM;
    END IF;
  END;
END $$;

-- 5c. Names over 200 characters are rejected cleanly
DO $$
BEGIN
  BEGIN
    PERFORM public.submit_school(repeat('a', 201), 'ZZ-T2 Province', 'ZZ-T2 City');
    RAISE EXCEPTION '201-character name should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'school_name_too_long' OR SQLSTATE <> '22023' THEN
      RAISE EXCEPTION 'expected school_name_too_long/22023, got % / %', SQLSTATE, SQLERRM;
    END IF;
  END;
END $$;

-- 5d. A name of exactly 3 normalised characters is accepted (separate user so
--     the limit test below still starts from zero for user 3333...)
SET LOCAL request.jwt.claims = '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}';
DO $$
BEGIN
  IF public.school_name_norm('a-b') <> 'a b' THEN
    RAISE EXCEPTION 'test premise wrong: a-b should normalise to 3 characters';
  END IF;
  IF (SELECT status FROM public.submit_school('a-b', 'ZZ-T2 Province', 'ZZ-T2 Other City')) <> 'pending' THEN
    RAISE EXCEPTION '3-character normalised name should be accepted';
  END IF;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';

-- 6. Limit: 5 created schools in 24h; the 6th raises. Duplicates do not count.
DO $$
DECLARE
  i integer;
BEGIN
  FOR i IN 1..5 LOOP
    PERFORM public.submit_school('Limit Test School ' || i, 'ZZ-T2 Province', 'ZZ-T2 City');
  END LOOP;
  -- returning an existing row is still allowed at the limit
  PERFORM public.submit_school('Limit Test School 1', 'ZZ-T2 Province', 'ZZ-T2 City');
  PERFORM public.submit_school('colegio de sta rita', 'ZZ-T2 Province', 'ZZ-T2 City');
  BEGIN
    PERFORM public.submit_school('Limit Test School 6', 'ZZ-T2 Province', 'ZZ-T2 City');
    RAISE EXCEPTION 'sixth submission should have been blocked';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'school_submission_limit' OR SQLSTATE <> 'P0001' THEN
      RAISE EXCEPTION 'expected school_submission_limit/P0001, got % / %', SQLSTATE, SQLERRM;
    END IF;
  END;
END $$;

-- Another user is not affected by that user's limit
SET LOCAL request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}';
DO $$
BEGIN
  PERFORM public.submit_school('Limit Test School 6', 'ZZ-T2 Province', 'ZZ-T2 City');
END $$;

-- 7. No signed-in user raises
SET LOCAL request.jwt.claims = '';
DO $$
BEGIN
  BEGIN
    PERFORM public.submit_school('Anonymous Academy', 'ZZ-T2 Province', 'ZZ-T2 City');
    RAISE EXCEPTION 'unauthenticated submission should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'not_authenticated' THEN
      RAISE EXCEPTION 'expected not_authenticated, got %', SQLERRM;
    END IF;
  END;
END $$;

RESET ROLE;

-- 8. Profile link column
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'jobseeker_profiles' AND column_name = 'school_id') THEN
    RAISE EXCEPTION 'jobseeker_profiles.school_id missing';
  END IF;
END $$;

ROLLBACK;
