-- get_school_hiring_stats tests. Run against the LOCAL database only.
-- Everything is created inside one REPEATABLE READ transaction that rolls back.
-- Fixture schools are named 'ZZ-T10 ...'; assertions are made only on those rows,
-- on deltas against a baseline taken before the fixtures exist (for the shared
-- Unverified rows), or on totals computed in this same snapshot.
BEGIN ISOLATION LEVEL REPEATABLE READ;

-- These fixtures insert public.users rows themselves; drop the signup trigger
-- (202612100004) for this transaction only, it comes back on ROLLBACK.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('10a00000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

-- Admins: u(1) full admin, u(2) sub-admin with only manage_schools.
-- Jobseeker users: u(100+n).
INSERT INTO auth.users (id, email)
SELECT pg_temp.u(n), 'zz-t10-' || n || '@test.local' FROM unnest(ARRAY[1, 2]) n;
INSERT INTO auth.users (id, email)
SELECT pg_temp.u(100 + n), 'zz-t10-js' || n || '@test.local' FROM generate_series(1, 15) n
;
INSERT INTO public.users (id, email, role, subtype, name, is_verified) VALUES
  (pg_temp.u(1), 'zz-t10-1@test.local', 'admin', NULL, 'ZZ-T10 Full Admin', false),
  (pg_temp.u(2), 'zz-t10-2@test.local', 'admin', NULL, 'ZZ-T10 Sub Admin',  false);
INSERT INTO public.users (id, email, role, subtype, name, is_verified)
SELECT pg_temp.u(100 + n), 'zz-t10-js' || n || '@test.local', 'user', 'jobseeker', 'ZZ-T10 Js ' || n, true
  FROM generate_series(1, 15) n;
INSERT INTO public.admin_access (user_id, admin_level, permissions) VALUES
  (pg_temp.u(1), 'admin',     ARRAY[]::text[]),
  (pg_temp.u(2), 'sub-admin', ARRAY['manage_schools']);

-- Baseline of the shared Unverified rows (the directory/hire tables may hold other data).
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"10a00000-0000-0000-0000-000000000001","role":"authenticated"}';
CREATE TEMP TABLE b_off AS SELECT * FROM public.get_school_hiring_stats(false);
CREATE TEMP TABLE b_on  AS SELECT * FROM public.get_school_hiring_stats(true);
RESET ROLE;

-- Schools
--  A approved (San Carlos)   B approved (Cebu)   P pending   R rejected (not merged)
--  M rejected, merged into A            C1 -> C2 -> A (two hops)
--  X <-> Y merge cycle (never resolves)
INSERT INTO public.schools (id, name, province, city, level, status, source) VALUES
  (pg_temp.u(10), 'ZZ-T10 Alpha College',     'Negros Occidental', 'San Carlos City', 'tertiary', 'approved', 'seed'),
  (pg_temp.u(11), 'ZZ-T10 Beta Institute',    'Cebu',              'Cebu City',       'tertiary', 'approved', 'seed'),
  (pg_temp.u(12), 'ZZ-T10 Pending Academy',   'Negros Occidental', 'San Carlos City', 'tertiary', 'pending',  'user_submitted'),
  (pg_temp.u(13), 'ZZ-T10 Merged Old Alpha',  'Negros Occidental', 'San Carlos City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(14), 'ZZ-T10 Rejected School',   'Negros Occidental', 'San Carlos City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(15), 'ZZ-T10 Chain One',         'Negros Occidental', 'San Carlos City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(16), 'ZZ-T10 Chain Two',         'Negros Occidental', 'San Carlos City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(17), 'ZZ-T10 Cycle X',           'Negros Occidental', 'San Carlos City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(18), 'ZZ-T10 Cycle Y',           'Negros Occidental', 'San Carlos City', 'tertiary', 'rejected', 'user_submitted');
UPDATE public.schools SET merged_into = pg_temp.u(10) WHERE id IN (pg_temp.u(13), pg_temp.u(16));
UPDATE public.schools SET merged_into = pg_temp.u(16) WHERE id = pg_temp.u(15);
UPDATE public.schools SET merged_into = pg_temp.u(18) WHERE id = pg_temp.u(17);
UPDATE public.schools SET merged_into = pg_temp.u(17) WHERE id = pg_temp.u(18);

-- Jobseeker profiles. The school-link guard clears links to rejected schools, so insert
-- with the system-update bypass (as the merge RPC does).
SELECT set_config('peso.school_system_update', '1', true);
INSERT INTO public.jobseeker_profiles
  (id, surname, first_name, school_name, school_id, province, city, did_not_graduate, currently_in_school) VALUES
  -- js1 San Carlos resident, school A, two hires + one reversed
  (pg_temp.u(101), 'One',   'ZZ', 'ZZ-T10 Alpha College', pg_temp.u(10), 'Negros Occidental', 'San Carlos City', false, false),
  -- js2 city carries the province suffix
  (pg_temp.u(102), 'Two',   'ZZ', 'ZZ-T10 Alpha College', pg_temp.u(10), 'Negros Occidental', 'San Carlos City, Negros Occidental', false, false),
  -- js3 same city name, wrong province -> outside
  (pg_temp.u(103), 'Three', 'ZZ', 'ZZ-T10 Alpha College', pg_temp.u(10), 'Pangasinan', 'San Carlos City', false, false),
  -- js4 Cebu, did not graduate
  (pg_temp.u(104), 'Four',  'ZZ', 'ZZ-T10 Beta Institute', pg_temp.u(11), 'Cebu', 'Cebu City', true, false),
  -- js5 pending school, still in school
  (pg_temp.u(105), 'Five',  'ZZ', 'ZZ-T10 Pending Academy', pg_temp.u(12), 'Negros Occidental', 'San Carlos City', false, true),
  -- js6 odd casing in the city
  (pg_temp.u(106), 'Six',   'ZZ', 'ZZ-T10 Alpha College', pg_temp.u(10), 'Negros Occidental', 'sAn CARLOS city', false, false),
  -- js7 stray whitespace in the city (must still be counted exactly once)
  (pg_temp.u(107), 'Seven', 'ZZ', 'ZZ-T10 Alpha College', pg_temp.u(10), 'Negros Occidental', '   San  Carlos City  ', false, false),
  -- js8 linked to a merged-away school, js9 two hops from A, js10 in a merge cycle, js11 rejected
  (pg_temp.u(108), 'Eight', 'ZZ', 'ZZ-T10 Merged Old Alpha', pg_temp.u(13), 'Negros Occidental', 'San Carlos City', false, false),
  (pg_temp.u(109), 'Nine',  'ZZ', 'ZZ-T10 Chain One',        pg_temp.u(15), 'Negros Occidental', 'San Carlos City', false, false),
  (pg_temp.u(110), 'Ten',   'ZZ', 'ZZ-T10 Cycle X',          pg_temp.u(17), 'Negros Occidental', 'San Carlos City', false, false),
  (pg_temp.u(111), 'Eleven','ZZ', 'ZZ-T10 Rejected School',  pg_temp.u(14), 'Negros Occidental', 'San Carlos City', false, false),
  -- js12 / js13 will be deleted after hiring (snapshot fallback); js13 did not graduate
  (pg_temp.u(112), 'Twelve',  'ZZ', 'ZZ-T10 Beta Institute', pg_temp.u(11), 'Cebu', 'Cebu City', false, false),
  (pg_temp.u(113), 'Thirteen','ZZ', 'ZZ-T10 Alpha College',  pg_temp.u(10), 'Negros Occidental', 'San Carlos City', true, false),
  -- js14 live profile has no school and lives in Cebu; its hire record carries a STALE snapshot of A / San Carlos
  (pg_temp.u(114), 'Fourteen','ZZ', 'Typed School', NULL, 'Cebu', 'Cebu City', false, false),
  -- js15 only has a reversed hire
  (pg_temp.u(115), 'Fifteen','ZZ', 'ZZ-T10 Alpha College', pg_temp.u(10), 'Negros Occidental', 'San Carlos City', false, false);
SELECT set_config('peso.school_system_update', '', true);

CREATE FUNCTION pg_temp.hire(n int, js int, title text, emp text, rev boolean DEFAULT false) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.hire_records (id, application_id, jobseeker_id, job_title, employer_name, reversed_at)
  VALUES (pg_temp.u(5000 + n), pg_temp.u(6000 + n), pg_temp.u(100 + js), title, emp,
          CASE WHEN rev THEN now() END)
$$;

SELECT pg_temp.hire(1,  1,  'Cashier', 'Acme');
SELECT pg_temp.hire(2,  1,  'Driver',  'Acme');
SELECT pg_temp.hire(3,  1,  'Reversed Job', 'Acme', true);
SELECT pg_temp.hire(4,  2,  'Cashier', 'Acme');
SELECT pg_temp.hire(5,  3,  'Misc', 'Acme');
SELECT pg_temp.hire(6,  4,  'Misc', 'Acme');
SELECT pg_temp.hire(7,  5,  'Misc', 'Acme');
SELECT pg_temp.hire(8,  6,  NULL, NULL);
SELECT pg_temp.hire(9,  7,  'Misc', 'Acme');
SELECT pg_temp.hire(10, 8,  'Clerk', 'Beta Co');
SELECT pg_temp.hire(11, 9,  'Clerk', 'Beta Co');
SELECT pg_temp.hire(12, 10, 'Misc', 'Acme');
SELECT pg_temp.hire(13, 11, 'Misc', 'Acme');
SELECT pg_temp.hire(14, 12, 'Misc', 'Acme');
SELECT pg_temp.hire(15, 13, 'Cashier', 'Acme');
SELECT pg_temp.hire(16, 14, 'Misc', 'Acme');
SELECT pg_temp.hire(17, 16, 'Misc', 'Acme');          -- js16: no profile and no snapshot at all
SELECT pg_temp.hire(18, 15, 'Only Reversed', 'Acme', true);
UPDATE public.hire_records
   SET snap_school_id = pg_temp.u(10), snap_province = 'Negros Occidental', snap_city = 'San Carlos City',
       snap_did_not_graduate = false, snap_currently_in_school = false, snapshot_at = now()
 WHERE id = pg_temp.u(5000 + 16);

-- Deleting the profile snapshots its school data into the hire records (trigger)
DELETE FROM public.jobseeker_profiles WHERE id IN (pg_temp.u(112), pg_temp.u(113));
DO $$
BEGIN
  IF (SELECT count(*) FROM public.hire_records WHERE jobseeker_id IN (pg_temp.u(112), pg_temp.u(113))
        AND snap_school_id IS NOT NULL AND snapshot_at IS NOT NULL) <> 2 THEN
    RAISE EXCEPTION 'premise: deleting the profiles should have snapshotted two hire records';
  END IF;
END $$;

-- 0. Structure
DO $$
DECLARE p pg_proc;
BEGIN
  SELECT * INTO p FROM pg_proc WHERE oid = 'public.get_school_hiring_stats(boolean)'::regprocedure;
  IF p.provolatile <> 's' THEN RAISE EXCEPTION 'must be STABLE'; END IF;
  IF NOT p.prosecdef THEN RAISE EXCEPTION 'must be SECURITY DEFINER'; END IF;
  IF NOT ('search_path=public' = ANY (p.proconfig)) THEN RAISE EXCEPTION 'search_path must be pinned to public: %', p.proconfig; END IF;
  IF has_function_privilege('anon', 'public.get_school_hiring_stats(boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute get_school_hiring_stats';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_school_hiring_stats(boolean)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.get_school_hiring_stats(boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated and service_role must be granted execute (the permission is checked inside)';
  END IF;
END $$;

-- 1. Full admin: run both modes once, keep the result for the assertions
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"10a00000-0000-0000-0000-000000000001","role":"authenticated"}';
CREATE TEMP TABLE r_off AS SELECT * FROM public.get_school_hiring_stats(false);
CREATE TEMP TABLE r_on  AS SELECT * FROM public.get_school_hiring_stats(true);
CREATE TEMP TABLE r_def AS SELECT * FROM public.get_school_hiring_stats();
RESET ROLE;

-- helper: one fixture row (or nothing)
CREATE FUNCTION pg_temp.chk(tbl text, grp text, sid uuid, want_hires bigint, want_people bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE h bigint; p bigint; n int;
BEGIN
  EXECUTE format('SELECT count(*), max(hires), max(people) FROM %I WHERE resident_group = $1 AND school_id IS NOT DISTINCT FROM $2', tbl)
     INTO n, h, p USING grp, sid;
  IF want_hires = 0 THEN
    IF n <> 0 THEN RAISE EXCEPTION '%: expected no % row for school %, got %', tbl, grp, sid, n; END IF;
  ELSIF n <> 1 OR h <> want_hires OR p <> want_people THEN
    RAISE EXCEPTION '%: % / school %: expected hires % people %, got rows % hires % people %',
      tbl, grp, sid, want_hires, want_people, n, h, p;
  END IF;
END $$;

-- 2. Default argument is "all hires"
DO $$
BEGIN
  IF (SELECT count(*) FROM r_def) <> (SELECT count(*) FROM r_off)
     OR (SELECT coalesce(sum(hires), 0) FROM r_def) <> (SELECT coalesce(sum(hires), 0) FROM r_off) THEN
    RAISE EXCEPTION 'default p_graduates_only must be false';
  END IF;
END $$;

-- 3. School A, San Carlos: js1 x2, js2, js6, js8 (merged), js9 (two hops), js13 (deleted, snapshot) = 7 hires / 6 people.
--    js3 (Pangasinan) and js7 (whitespace city) are not San Carlos here; js15's only hire is reversed.
SELECT pg_temp.chk('r_off', 'san_carlos', pg_temp.u(10), 7, 6);
SELECT pg_temp.chk('r_off', 'outside',    pg_temp.u(10), 2, 2);
SELECT pg_temp.chk('r_off', 'outside',    pg_temp.u(11), 2, 2);   -- js4 live + js12 from snapshot
SELECT pg_temp.chk('r_off', 'san_carlos', pg_temp.u(11), 0, 0);   -- no row for an empty group
-- pending / rejected / merged-away / cycle schools never get a row of their own
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM r_off WHERE school_id IN (pg_temp.u(12), pg_temp.u(13), pg_temp.u(14), pg_temp.u(15),
                                                    pg_temp.u(16), pg_temp.u(17), pg_temp.u(18))) THEN
    RAISE EXCEPTION 'non-approved fixture school leaked into the output';
  END IF;
  IF EXISTS (SELECT 1 FROM r_off WHERE school_id IS NULL AND (school_name <> 'Unverified school' OR school_city IS NOT NULL)) THEN
    RAISE EXCEPTION 'Unverified row must have school_name Unverified school and null school_city';
  END IF;
  IF EXISTS (SELECT 1 FROM r_off WHERE resident_group NOT IN ('san_carlos', 'outside')) THEN
    RAISE EXCEPTION 'bad resident_group';
  END IF;
  IF (SELECT school_name || '|' || school_city FROM r_off WHERE school_id = pg_temp.u(10) AND resident_group = 'san_carlos')
       <> 'ZZ-T10 Alpha College|San Carlos City' THEN
    RAISE EXCEPTION 'approved row must carry the schools row name and city';
  END IF;
  IF (SELECT count(*) FROM r_off WHERE school_id IS NULL AND resident_group = 'san_carlos') > 1
     OR (SELECT count(*) FROM r_off WHERE school_id IS NULL AND resident_group = 'outside') > 1 THEN
    RAISE EXCEPTION 'at most one Unverified row per group';
  END IF;
END $$;

-- 4. Unverified deltas against the baseline.
--    san_carlos: js5 (pending), js10 (cycle), js11 (rejected) = +3 hires / +3 people
--    outside:    js14 (live profile has no school: the stale snapshot must NOT be used), js16 (no profile, no snapshot) = +2
CREATE FUNCTION pg_temp.unv(tbl text, grp text, col text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v bigint;
BEGIN
  EXECUTE format('SELECT coalesce(sum(%I), 0) FROM %I WHERE resident_group = $1 AND school_id IS NULL', col, tbl) INTO v USING grp;
  RETURN v;
END $$;
DO $$
BEGIN
  IF pg_temp.unv('r_off', 'san_carlos', 'hires')  - pg_temp.unv('b_off', 'san_carlos', 'hires')  <> 3
     OR pg_temp.unv('r_off', 'san_carlos', 'people') - pg_temp.unv('b_off', 'san_carlos', 'people') <> 3 THEN
    RAISE EXCEPTION 'Unverified san_carlos delta wrong (hires % -> %)',
      pg_temp.unv('b_off', 'san_carlos', 'hires'), pg_temp.unv('r_off', 'san_carlos', 'hires');
  END IF;
  IF pg_temp.unv('r_off', 'outside', 'hires') - pg_temp.unv('b_off', 'outside', 'hires') <> 2 THEN
    RAISE EXCEPTION 'Unverified outside delta wrong (hires % -> %): live profile must win over a stale snapshot',
      pg_temp.unv('b_off', 'outside', 'hires'), pg_temp.unv('r_off', 'outside', 'hires');
  END IF;
END $$;

-- 5. Breakdown for A / san_carlos: copies on the record, ordered hires desc, title, employer; null kept;
--    the reversed 'Reversed Job' is absent; the parts sum to the row total.
DO $$
DECLARE b jsonb; t bigint;
BEGIN
  SELECT breakdown, hires INTO b, t FROM r_off WHERE school_id = pg_temp.u(10) AND resident_group = 'san_carlos';
  IF b IS DISTINCT FROM '[{"job_title":"Cashier","employer_name":"Acme","hires":3},
                          {"job_title":"Clerk","employer_name":"Beta Co","hires":2},
                          {"job_title":"Driver","employer_name":"Acme","hires":1},
                          {"job_title":null,"employer_name":null,"hires":1}]'::jsonb THEN
    RAISE EXCEPTION 'breakdown wrong: %', b;
  END IF;
  IF (SELECT sum((e ->> 'hires')::bigint) FROM jsonb_array_elements(b) e) <> t THEN
    RAISE EXCEPTION 'breakdown does not sum to hires';
  END IF;
  -- every row, every school: breakdown sums to hires, and is a json array
  IF EXISTS (SELECT 1 FROM r_off r
              WHERE jsonb_typeof(r.breakdown) <> 'array'
                 OR (SELECT sum((e ->> 'hires')::bigint) FROM jsonb_array_elements(r.breakdown) e) <> r.hires) THEN
    RAISE EXCEPTION 'a breakdown does not sum to its row hires';
  END IF;
END $$;

-- 6. One record, one row: totals equal the independently counted non-reversed records
DO $$
DECLARE want bigint; got bigint; want_on bigint; got_on bigint;
BEGIN
  SELECT count(*) INTO want FROM public.hire_records WHERE reversed_at IS NULL;
  SELECT coalesce(sum(hires), 0) INTO got FROM r_off;
  IF got <> want THEN RAISE EXCEPTION 'toggle off: sum(hires) % <> non-reversed records %', got, want; END IF;

  SELECT count(*) INTO want_on
    FROM public.hire_records h
    LEFT JOIN public.jobseeker_profiles jp ON jp.id = h.jobseeker_id
   WHERE h.reversed_at IS NULL
     AND NOT coalesce(CASE WHEN jp.id IS NOT NULL THEN jp.did_not_graduate    ELSE h.snap_did_not_graduate    END, false)
     AND NOT coalesce(CASE WHEN jp.id IS NOT NULL THEN jp.currently_in_school ELSE h.snap_currently_in_school END, false);
  SELECT coalesce(sum(hires), 0) INTO got_on FROM r_on;
  IF got_on <> want_on THEN RAISE EXCEPTION 'toggle on: sum(hires) % <> graduate-filtered records %', got_on, want_on; END IF;
  IF want_on >= want THEN RAISE EXCEPTION 'premise: the graduate filter should drop fixture records'; END IF;
  RAISE NOTICE 'totals ok: off=% on=%', got, got_on;
END $$;

-- 7. Graduates only: js4 (did not graduate), js5 (in school), js13 (snapshot did_not_graduate) are dropped
SELECT pg_temp.chk('r_on', 'san_carlos', pg_temp.u(10), 6, 5);
SELECT pg_temp.chk('r_on', 'outside',    pg_temp.u(10), 2, 2);
SELECT pg_temp.chk('r_on', 'outside',    pg_temp.u(11), 1, 1);
DO $$
BEGIN
  IF pg_temp.unv('r_on', 'san_carlos', 'hires') - pg_temp.unv('b_on', 'san_carlos', 'hires') <> 2 THEN
    RAISE EXCEPTION 'graduates-only Unverified san_carlos delta should be 2 (js10, js11)';
  END IF;
  IF pg_temp.unv('r_on', 'outside', 'hires') - pg_temp.unv('b_on', 'outside', 'hires') <> 2 THEN
    RAISE EXCEPTION 'graduates-only Unverified outside delta should be 2 (js14, js16)';
  END IF;
END $$;

-- 8. Row order: san_carlos first, then hires desc, then school_name
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"10a00000-0000-0000-0000-000000000001","role":"authenticated"}';
DO $$
DECLARE r record; prev record; i int := 0;
BEGIN
  FOR r IN SELECT resident_group, hires, school_name FROM public.get_school_hiring_stats(false) LOOP
    i := i + 1;
    IF i > 1 THEN
      IF (prev.resident_group = 'outside' AND r.resident_group = 'san_carlos')
         OR (prev.resident_group = r.resident_group AND prev.hires < r.hires)
         OR (prev.resident_group = r.resident_group AND prev.hires = r.hires AND prev.school_name > r.school_name) THEN
        RAISE EXCEPTION 'row order wrong between % and %', prev, r;
      END IF;
    END IF;
    prev := r;
  END LOOP;
END $$;
RESET ROLE;

-- 9. Permissions: sub-admin with only manage_schools, a plain jobseeker, no session, anon
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"10a00000-0000-0000-0000-000000000002","role":"authenticated"}';
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.get_school_hiring_stats(false);
    RAISE EXCEPTION 'NOERROR: sub-admin without view_school_hiring must be refused';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
    IF SQLSTATE <> '42501' OR SQLERRM NOT LIKE 'insufficient_privilege%' THEN
      RAISE EXCEPTION 'sub-admin: expected 42501, got % / %', SQLSTATE, SQLERRM;
    END IF;
  END;
END $$;
SET LOCAL request.jwt.claims = '{"sub":"10a00000-0000-0000-0000-000000000101","role":"authenticated"}';  -- js1 (u(101))
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.get_school_hiring_stats(true);
    RAISE EXCEPTION 'NOERROR: jobseeker must be refused';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
    IF SQLSTATE <> '42501' OR SQLERRM NOT LIKE 'insufficient_privilege%' THEN
      RAISE EXCEPTION 'jobseeker: expected 42501, got % / %', SQLSTATE, SQLERRM;
    END IF;
  END;
END $$;
SET LOCAL request.jwt.claims = '';
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.get_school_hiring_stats(false);
    RAISE EXCEPTION 'NOERROR: no session must be refused';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
    IF SQLSTATE <> '42501' THEN RAISE EXCEPTION 'no session: expected 42501, got % / %', SQLSTATE, SQLERRM; END IF;
  END;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.get_school_hiring_stats(false);
    RAISE EXCEPTION 'NOERROR: anon must be refused';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'NOERROR:%' THEN RAISE; END IF;
    IF SQLSTATE <> '42501' THEN RAISE EXCEPTION 'anon: expected 42501 (permission denied), got % / %', SQLSTATE, SQLERRM; END IF;
  END;
END $$;
RESET ROLE;

ROLLBACK;
