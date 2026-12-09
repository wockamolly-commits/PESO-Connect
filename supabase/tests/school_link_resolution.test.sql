-- School link resolution tests (migration 202612090009). Run against the LOCAL database only.
--
-- Part A: get_school follows merged_into to the surviving school, and the pair it
--         returns is the one a client must save (a stale pair loses the link).
-- Part B: admin_list_unlinked_school_names / admin_link_typed_school.
--
-- Every fixture is named 'ZZ-T9 ...' and lives in 'ZZ-T9 Province' / 'ZZ-T9 City',
-- which cannot exist in the seeded directory. Everything rolls back.
BEGIN;

-- These fixtures insert public.users rows themselves; drop the signup trigger
-- (202612100004) for this transaction only, it comes back on ROLLBACK.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('90900000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;
CREATE FUNCTION pg_temp.as_user(n int) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
                    json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true)
$$;

-- u(1) sub-admin with manage_schools, u(2) sub-admin without it, u(3) full admin.
-- u(101..112) jobseekers.
INSERT INTO auth.users (id, email)
SELECT pg_temp.u(n), 'zz-t9-' || n || '@test.local'
  FROM unnest(ARRAY[1, 2, 3] || ARRAY(SELECT generate_series(101, 112))) n;
INSERT INTO public.users (id, email, role, subtype, name, is_verified)
SELECT pg_temp.u(n), 'zz-t9-' || n || '@test.local', 'admin', NULL, 'ZZ-T9 Admin ' || n, false
  FROM unnest(ARRAY[1, 2, 3]) n;
-- 103 is still registering (not verified); everyone else is a verified jobseeker.
INSERT INTO public.users (id, email, role, subtype, name, is_verified)
SELECT pg_temp.u(n), 'zz-t9-' || n || '@test.local', 'user', 'jobseeker', 'ZZ-T9 Js ' || n, n <> 103
  FROM generate_series(101, 112) n;
INSERT INTO public.admin_access (user_id, admin_level, permissions) VALUES
  (pg_temp.u(1), 'sub-admin', ARRAY['manage_schools']),
  (pg_temp.u(2), 'sub-admin', ARRAY['view_school_hiring']),
  (pg_temp.u(3), 'admin',     ARRAY[]::text[]);

-- Schools
--  10 pending "St. Zzyzx Academy" (typed by 101/102/103; the checker renames it)
--  11 pending "Zzyzx Tech"        (the checker merges it into 12)
--  12 approved "Zzyzx Technical Institute"
--  13 rejected, not merged        14 -> 15 -> 12 (two hops)
--  16 <-> 17 merge cycle          18 pending            19 approved link target
INSERT INTO public.schools (id, name, province, city, level, status, source) VALUES
  (pg_temp.u(10), 'ZZ-T9 St. Zzyzx Academy',          'ZZ-T9 Province', 'ZZ-T9 City', 'tertiary', 'pending',  'user_submitted'),
  (pg_temp.u(11), 'ZZ-T9 Zzyzx Tech',                 'ZZ-T9 Province', 'ZZ-T9 City', 'tertiary', 'pending',  'user_submitted'),
  (pg_temp.u(12), 'ZZ-T9 Zzyzx Technical Institute',  'ZZ-T9 Province', 'ZZ-T9 City', 'tertiary', 'approved', 'seed'),
  (pg_temp.u(13), 'ZZ-T9 Rejected Place',             'ZZ-T9 Province', 'ZZ-T9 City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(14), 'ZZ-T9 Chain One',                  'ZZ-T9 Province', 'ZZ-T9 City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(15), 'ZZ-T9 Chain Two',                  'ZZ-T9 Province', 'ZZ-T9 City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(16), 'ZZ-T9 Cycle X',                    'ZZ-T9 Province', 'ZZ-T9 City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(17), 'ZZ-T9 Cycle Y',                    'ZZ-T9 Province', 'ZZ-T9 City', 'tertiary', 'rejected', 'user_submitted'),
  (pg_temp.u(18), 'ZZ-T9 Pending Target',             'ZZ-T9 Province', 'ZZ-T9 City', 'tertiary', 'pending',  'user_submitted'),
  (pg_temp.u(19), 'ZZ-T9 Typed Technical School',     'ZZ-T9 Province', 'ZZ-T9 City', 'techvoc',  'approved', 'admin');
UPDATE public.schools SET merged_into = pg_temp.u(15) WHERE id = pg_temp.u(14);
UPDATE public.schools SET merged_into = pg_temp.u(12) WHERE id = pg_temp.u(15);
UPDATE public.schools SET merged_into = pg_temp.u(17) WHERE id = pg_temp.u(16);
UPDATE public.schools SET merged_into = pg_temp.u(16) WHERE id = pg_temp.u(17);

-- Profiles
--  101, 102  verified, linked to pending school 10 with the typed name (flag false)
--  103       still registering: no school saved yet
--  104       verified, linked to pending school 11
--  105..107  legacy text 'ZZ-T9 Typed Tech' (106 stored with stray spaces; 107 flag already true)
--  108       legacy text, different case      109 blank school
--  110       same text but already linked     111 legacy text 'ZZ-T9 Other Typed', already
--                                                 logged once by the one-time mapping
--  112       unverified text that nobody links (stays in the list)
INSERT INTO public.jobseeker_profiles
  (id, surname, first_name, school_name, school_id, province, city, did_not_graduate, currently_in_school,
   is_verified, jobseeker_status, profile_modified_since_verification) VALUES
  (pg_temp.u(101), 'One',    'ZZ', 'ZZ-T9 St. Zzyzx Academy', pg_temp.u(10), 'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', false),
  (pg_temp.u(102), 'Two',    'ZZ', 'ZZ-T9 St. Zzyzx Academy', pg_temp.u(10), 'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', false),
  (pg_temp.u(103), 'Three',  'ZZ', '',                        NULL,          'ZZ-T9 Province', 'ZZ-T9 City', false, false, false, 'pending',  false),
  (pg_temp.u(104), 'Four',   'ZZ', 'ZZ-T9 Zzyzx Tech',        pg_temp.u(11), 'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', false),
  (pg_temp.u(105), 'Five',   'ZZ', 'ZZ-T9 Typed Tech',        NULL,          'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', false),
  (pg_temp.u(106), 'Six',    'ZZ', '  ZZ-T9 Typed Tech ',     NULL,          'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', false),
  (pg_temp.u(107), 'Seven',  'ZZ', 'ZZ-T9 Typed Tech',        NULL,          'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', true),
  (pg_temp.u(108), 'Eight',  'ZZ', 'zz-t9 typed tech',        NULL,          'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', false),
  (pg_temp.u(109), 'Nine',   'ZZ', '   ',                     NULL,          'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', false),
  (pg_temp.u(110), 'Ten',    'ZZ', 'ZZ-T9 Typed Technical School', pg_temp.u(19), 'ZZ-T9 Province', 'ZZ-T9 City', false, false, true, 'verified', false),
  (pg_temp.u(111), 'Eleven', 'ZZ', 'ZZ-T9 Other Typed',       NULL,          'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', false),
  (pg_temp.u(112), 'Twelve', 'ZZ', 'ZZ-T9 Nobody Links This', NULL,          'ZZ-T9 Province', 'ZZ-T9 City', false, false, true,  'verified', false);

-- Past updated_at so the log's old_updated_at is recognisable.
ALTER TABLE public.jobseeker_profiles DISABLE TRIGGER USER;
UPDATE public.jobseeker_profiles SET updated_at = '2020-01-01 00:00:00+00'
 WHERE id::text LIKE '90900000-0000-0000-0000-%';
ALTER TABLE public.jobseeker_profiles ENABLE TRIGGER USER;

-- Hires: 105 has two live hires (counts once), 106 only a reversed one, 108 one live hire.
INSERT INTO public.hire_records (application_id, jobseeker_id, job_title, employer_name, reversed_at) VALUES
  (pg_temp.u(901), pg_temp.u(105), 'ZZ-T9 Welder', 'ZZ-T9 Works', NULL),
  (pg_temp.u(902), pg_temp.u(105), 'ZZ-T9 Fitter', 'ZZ-T9 Works', NULL),
  (pg_temp.u(903), pg_temp.u(106), 'ZZ-T9 Welder', 'ZZ-T9 Works', now()),
  (pg_temp.u(904), pg_temp.u(108), 'ZZ-T9 Clerk',  'ZZ-T9 Works', NULL);

CREATE FUNCTION pg_temp.prof(n int) RETURNS public.jobseeker_profiles LANGUAGE sql AS $$
  SELECT * FROM public.jobseeker_profiles WHERE id = pg_temp.u(n)
$$;

-- ============================================================
-- 0. Structure and grants
-- ============================================================
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.get_school(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.admin_list_unlinked_school_names(text,integer,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.admin_link_typed_school(text,uuid)', 'EXECUTE')
     OR has_function_privilege('public', 'public.admin_link_typed_school(text,uuid)', 'EXECUTE')
     OR has_function_privilege('public', 'public.admin_list_unlinked_school_names(text,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon/PUBLIC must not execute the school link RPCs';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_school(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.get_school(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.admin_link_typed_school(text,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.admin_list_unlinked_school_names(text,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated/service_role must execute the school link RPCs';
  END IF;
  -- the log accepts more than one row per profile and records where a row came from
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'school_legacy_map_log'
                   AND column_name = 'source' AND is_nullable = 'NO') THEN
    RAISE EXCEPTION 'school_legacy_map_log.source missing';
  END IF;
  -- who made an admin link: nullable uuid, no foreign key (as schools.reviewed_by)
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'school_legacy_map_log'
                   AND column_name = 'linked_by' AND data_type = 'uuid' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'school_legacy_map_log.linked_by missing';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint c
             JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
             WHERE c.conrelid = 'public.school_legacy_map_log'::regclass AND c.contype = 'f'
               AND a.attname = 'linked_by') THEN
    RAISE EXCEPTION 'school_legacy_map_log.linked_by must have no foreign key';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint
             WHERE conrelid = 'public.school_legacy_map_log'::regclass
               AND conname = 'school_legacy_map_log_profile_uniq') THEN
    RAISE EXCEPTION 'the one-row-per-profile constraint must be gone';
  END IF;
  IF has_table_privilege('authenticated', 'public.school_legacy_map_log', 'SELECT')
     OR has_table_privilege('anon', 'public.school_legacy_map_log', 'SELECT') THEN
    RAISE EXCEPTION 'clients must have no access to school_legacy_map_log';
  END IF;
END $$;

-- ============================================================
-- Part A. get_school and the pair a client saves
-- ============================================================

-- A1. Before anything changes get_school returns the row itself
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user(101);
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.get_school(pg_temp.u(10));
  IF r.id <> pg_temp.u(10) OR r.name <> 'ZZ-T9 St. Zzyzx Academy' OR r.status <> 'pending'
     OR r.province <> 'ZZ-T9 Province' OR r.city <> 'ZZ-T9 City' THEN
    RAISE EXCEPTION 'A1: get_school on a pending school returned %', r;
  END IF;
END $$;
RESET ROLE;

-- The checker renames school 10 and merges school 11 into 12.
SET LOCAL ROLE service_role;
DO $$
DECLARE r text;
BEGIN
  r := public.school_apply_verification(pg_temp.u(10), 'ZZ-T9 Saint Zzyzx Academy', '{"source":"test"}'::jsonb);
  IF r <> 'approved' THEN RAISE EXCEPTION 'setup: expected approved, got %', r; END IF;
  r := public.school_apply_verification(pg_temp.u(11), 'ZZ-T9 Zzyzx Technical Institute', '{"source":"test"}'::jsonb);
  IF r <> 'merged' THEN RAISE EXCEPTION 'setup: expected merged, got %', r; END IF;
END $$;
RESET ROLE;

-- A2. get_school: renamed row, merged row -> survivor, two hops, rejected, cycle, unknown
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user(101);
DO $$
DECLARE r record; n int;
BEGIN
  SELECT * INTO r FROM public.get_school(pg_temp.u(10));
  IF r.id <> pg_temp.u(10) OR r.name <> 'ZZ-T9 Saint Zzyzx Academy' OR r.status <> 'approved' THEN
    RAISE EXCEPTION 'A2: renamed school not returned with its official name: %', r;
  END IF;

  SELECT * INTO r FROM public.get_school(pg_temp.u(11));
  IF r.id IS DISTINCT FROM pg_temp.u(12) OR r.name <> 'ZZ-T9 Zzyzx Technical Institute' OR r.status <> 'approved'
     OR r.province <> 'ZZ-T9 Province' OR r.city <> 'ZZ-T9 City' THEN
    RAISE EXCEPTION 'A2: get_school must follow a merge to the surviving school, got %', r;
  END IF;

  SELECT * INTO r FROM public.get_school(pg_temp.u(14));
  IF r.id IS DISTINCT FROM pg_temp.u(12) OR r.status <> 'approved' THEN
    RAISE EXCEPTION 'A2: two-hop merge not followed, got %', r;
  END IF;

  SELECT * INTO r FROM public.get_school(pg_temp.u(13));
  IF r.id IS DISTINCT FROM pg_temp.u(13) OR r.status <> 'rejected' THEN
    RAISE EXCEPTION 'A2: a rejected, unmerged school must return its own row, got %', r;
  END IF;

  -- a merge cycle never resolves: exactly one row, the school itself, still rejected
  SELECT count(*) INTO n FROM public.get_school(pg_temp.u(16));
  SELECT * INTO r FROM public.get_school(pg_temp.u(16));
  IF n <> 1 OR r.id IS DISTINCT FROM pg_temp.u(16) OR r.status <> 'rejected' THEN
    RAISE EXCEPTION 'A2: merge cycle must return the school itself as rejected, got % row(s): %', n, r;
  END IF;

  SELECT count(*) INTO n FROM public.get_school(pg_temp.u(999));
  IF n <> 0 THEN RAISE EXCEPTION 'A2: unknown id must return no row'; END IF;
  SELECT count(*) INTO n FROM public.get_school(NULL);
  IF n <> 0 THEN RAISE EXCEPTION 'A2: null id must return no row'; END IF;
END $$;

-- A3. A survivor that was itself rejected later is returned as rejected (the client drops the link)
RESET ROLE;
UPDATE public.schools SET status = 'rejected' WHERE id = pg_temp.u(15);
UPDATE public.schools SET merged_into = NULL WHERE id = pg_temp.u(15);
SET LOCAL ROLE authenticated;
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.get_school(pg_temp.u(14));
  IF r.id IS DISTINCT FROM pg_temp.u(15) OR r.status <> 'rejected' THEN
    RAISE EXCEPTION 'A3: expected the rejected end of the chain, got %', r;
  END IF;
END $$;

-- A4. Not signed in
SET LOCAL request.jwt.claims = '';
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.get_school(pg_temp.u(10));
    RAISE EXCEPTION 'A4: get_school must require a signed-in user';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'not_authenticated' THEN RAISE; END IF;
  END;
END $$;
RESET ROLE;
-- the saves below read get_school as the signed-in jobseeker would
SELECT pg_temp.as_user(101);

-- A5. The system already renamed 101 and 102 (flag untouched).
DO $$
BEGIN
  IF (pg_temp.prof(101)).school_name <> 'ZZ-T9 Saint Zzyzx Academy' OR (pg_temp.prof(101)).school_id IS NULL
     OR (pg_temp.prof(101)).profile_modified_since_verification THEN
    RAISE EXCEPTION 'A5 premise: the system rename did not reach profile 101';
  END IF;
END $$;

-- A6. Case B, stale pair (documents the trigger): re-saving what an open form still
--     holds drops the link, puts the typed text back and flags the verified profile.
UPDATE public.jobseeker_profiles
   SET school_id = pg_temp.u(10), school_name = 'ZZ-T9 St. Zzyzx Academy'
 WHERE id = pg_temp.u(102);
DO $$
DECLARE p public.jobseeker_profiles := pg_temp.prof(102);
BEGIN
  IF p.school_id IS NOT NULL OR p.school_name <> 'ZZ-T9 St. Zzyzx Academy'
     OR NOT p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'A6: the stale pair is expected to lose the link and flag the profile, got % / % / %',
      p.school_id, p.school_name, p.profile_modified_since_verification;
  END IF;
END $$;

-- A7. Case B, resolved pair: saving what get_school returns keeps the link and the flag.
UPDATE public.jobseeker_profiles jp
   SET school_id = g.id, school_name = g.name
  FROM public.get_school(pg_temp.u(10)) g
 WHERE jp.id = pg_temp.u(101);
DO $$
DECLARE p public.jobseeker_profiles := pg_temp.prof(101);
BEGIN
  IF p.school_id IS DISTINCT FROM pg_temp.u(10) OR p.school_name <> 'ZZ-T9 Saint Zzyzx Academy' THEN
    RAISE EXCEPTION 'A7: the resolved pair must keep the link, got % / %', p.school_id, p.school_name;
  END IF;
  IF p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'A7: saving the resolved pair must not ask for re-verification';
  END IF;
END $$;

-- A8. Case A, "verified and renamed before the first save": the picker still holds the
--     typed name. The stale pair saves without a link; the resolved pair is linked.
UPDATE public.jobseeker_profiles
   SET school_id = pg_temp.u(10), school_name = 'ZZ-T9 St. Zzyzx Academy'
 WHERE id = pg_temp.u(103);
DO $$
BEGIN
  IF (pg_temp.prof(103)).school_id IS NOT NULL THEN
    RAISE EXCEPTION 'A8: the stale pair is expected to be saved without a link';
  END IF;
END $$;
UPDATE public.jobseeker_profiles jp
   SET school_id = g.id, school_name = g.name
  FROM public.get_school(pg_temp.u(10)) g
 WHERE jp.id = pg_temp.u(103);
DO $$
DECLARE p public.jobseeker_profiles := pg_temp.prof(103);
BEGIN
  IF p.school_id IS DISTINCT FROM pg_temp.u(10) OR p.school_name <> 'ZZ-T9 Saint Zzyzx Academy'
     OR p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'A8: first save with the resolved pair must be linked and unflagged, got % / % / %',
      p.school_id, p.school_name, p.profile_modified_since_verification;
  END IF;
END $$;

-- A9. Merged school: the pair resolved from the OLD id links to the survivor, no flag.
UPDATE public.jobseeker_profiles jp
   SET school_id = g.id, school_name = g.name
  FROM public.get_school(pg_temp.u(11)) g
 WHERE jp.id = pg_temp.u(104);
DO $$
DECLARE p public.jobseeker_profiles := pg_temp.prof(104);
BEGIN
  IF p.school_id IS DISTINCT FROM pg_temp.u(12) OR p.school_name <> 'ZZ-T9 Zzyzx Technical Institute'
     OR p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'A9: pair resolved through a merge must link to the survivor unflagged, got % / % / %',
      p.school_id, p.school_name, p.profile_modified_since_verification;
  END IF;
END $$;

-- ============================================================
-- Part B. Unlinked typed names
-- ============================================================

-- B1. Permission: a jobseeker and a sub-admin without manage_schools get 42501
SET LOCAL ROLE authenticated;
DO $$
DECLARE n int;
BEGIN
  FOREACH n IN ARRAY ARRAY[105, 2] LOOP
    PERFORM pg_temp.as_user(n);
    BEGIN
      PERFORM * FROM public.admin_list_unlinked_school_names();
      RAISE EXCEPTION 'B1: user % listed unlinked names without manage_schools', n;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      PERFORM public.admin_link_typed_school('ZZ-T9 Typed Tech', pg_temp.u(19));
      RAISE EXCEPTION 'B1: user % linked a typed name without manage_schools', n;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  -- not signed in at all
  PERFORM set_config('request.jwt.claims', '', true);
  BEGIN
    PERFORM public.admin_link_typed_school('ZZ-T9 Typed Tech', pg_temp.u(19));
    RAISE EXCEPTION 'B1: anonymous caller linked a typed name';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.jobseeker_profiles WHERE id IN (pg_temp.u(105), pg_temp.u(106), pg_temp.u(107)) AND school_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.school_legacy_map_log WHERE profile_id::text LIKE '90900000-0000-0000-0000-%') THEN
    RAISE EXCEPTION 'B1: a refused call changed data';
  END IF;
END $$;

-- B2. List: grouped by the trimmed text exactly as typed (case-sensitive), counts, order,
--     search, paging. Linked and blank profiles never appear.
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user(1);
DO $$
DECLARE r record; n int; names text[];
BEGIN
  SELECT array_agg(t.typed_name ORDER BY ord), count(*) INTO names, n
    FROM public.admin_list_unlinked_school_names('zz-t9 typed') WITH ORDINALITY AS t(typed_name, profiles, hired_profiles, total_count, ord);
  IF names IS DISTINCT FROM ARRAY['ZZ-T9 Typed Tech', 'zz-t9 typed tech'] THEN
    RAISE EXCEPTION 'B2: expected the two typed variants, most profiles first, got %', names;
  END IF;

  SELECT * INTO r FROM public.admin_list_unlinked_school_names('zz-t9 typed') t WHERE t.typed_name = 'ZZ-T9 Typed Tech';
  IF r.profiles <> 3 OR r.hired_profiles <> 1 OR r.total_count <> 2 THEN
    RAISE EXCEPTION 'B2: ZZ-T9 Typed Tech expected 3 profiles / 1 hired / total 2, got % / % / %', r.profiles, r.hired_profiles, r.total_count;
  END IF;
  SELECT * INTO r FROM public.admin_list_unlinked_school_names('zz-t9 typed') t WHERE t.typed_name = 'zz-t9 typed tech';
  IF r.profiles <> 1 OR r.hired_profiles <> 1 THEN
    RAISE EXCEPTION 'B2: zz-t9 typed tech expected 1 profile / 1 hired, got % / %', r.profiles, r.hired_profiles;
  END IF;

  -- all ZZ-T9 names: Typed Tech (3), then the 1-profile names in name order
  SELECT array_agg(t.typed_name ORDER BY ord) INTO names
    FROM public.admin_list_unlinked_school_names('ZZ-T9') WITH ORDINALITY AS t(typed_name, profiles, hired_profiles, total_count, ord);
  IF names IS DISTINCT FROM ARRAY['ZZ-T9 Typed Tech', 'ZZ-T9 Nobody Links This', 'ZZ-T9 Other Typed', 'ZZ-T9 St. Zzyzx Academy', 'zz-t9 typed tech']
     AND names IS DISTINCT FROM ARRAY['ZZ-T9 Typed Tech', 'zz-t9 typed tech', 'ZZ-T9 Nobody Links This', 'ZZ-T9 Other Typed', 'ZZ-T9 St. Zzyzx Academy'] THEN
    RAISE EXCEPTION 'B2: unexpected list or order: %', names;
  END IF;

  -- paging keeps the full count; the limit is clamped to at least 1
  SELECT count(*) INTO n FROM public.admin_list_unlinked_school_names('ZZ-T9', 2, 0);
  IF n <> 2 THEN RAISE EXCEPTION 'B2: limit 2 returned % rows', n; END IF;
  SELECT count(*) INTO n FROM public.admin_list_unlinked_school_names('ZZ-T9', 2, 4);
  IF n <> 1 THEN RAISE EXCEPTION 'B2: offset 4 of 5 should return 1 row, got %', n; END IF;
  SELECT count(*) INTO n FROM public.admin_list_unlinked_school_names('ZZ-T9', 0, 0);
  IF n <> 1 THEN RAISE EXCEPTION 'B2: limit 0 should clamp to 1, got %', n; END IF;
  SELECT count(*) INTO n FROM public.admin_list_unlinked_school_names('ZZ-T9', 100000, -5);
  IF n <> 5 THEN RAISE EXCEPTION 'B2: large limit / negative offset should return all 5, got %', n; END IF;
  IF (SELECT max(t.total_count) FROM public.admin_list_unlinked_school_names('ZZ-T9', 2, 0) t) <> 5 THEN
    RAISE EXCEPTION 'B2: total_count must be the full match count';
  END IF;

  -- LIKE wildcards in the search are literal
  SELECT count(*) INTO n FROM public.admin_list_unlinked_school_names('ZZ-T9 Typed_Tech');
  IF n <> 0 THEN RAISE EXCEPTION 'B2: "_" in the search must not act as a wildcard'; END IF;
  SELECT count(*) INTO n FROM public.admin_list_unlinked_school_names('ZZ-T9%Tech');
  IF n <> 0 THEN RAISE EXCEPTION 'B2: "%%" in the search must not act as a wildcard'; END IF;

  -- no search: every fixture name is present, blank and linked ones are not
  IF (SELECT count(*) FROM public.admin_list_unlinked_school_names(NULL, 200, 0) t WHERE t.typed_name LIKE 'ZZ-T9 %' OR t.typed_name LIKE 'zz-t9 %') > 5
     OR EXISTS (SELECT 1 FROM public.admin_list_unlinked_school_names(NULL, 200, 0) t WHERE btrim(t.typed_name) = '' OR t.typed_name <> btrim(t.typed_name)) THEN
    RAISE EXCEPTION 'B2: blank or untrimmed names must not be listed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.admin_list_unlinked_school_names('ZZ-T9 Typed Technical School')) THEN
    RAISE EXCEPTION 'B2: a linked profile''s school must not be listed';
  END IF;
END $$;

-- B3. Link refuses a blank name and a pending / rejected / merged-away / unknown target
DO $$
DECLARE t uuid;
BEGIN
  BEGIN
    PERFORM public.admin_link_typed_school('   ', pg_temp.u(19));
    RAISE EXCEPTION 'B3: blank typed name accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> '22023' OR SQLERRM NOT LIKE 'typed_name_required%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.admin_link_typed_school(NULL, pg_temp.u(19));
    RAISE EXCEPTION 'B3: null typed name accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> '22023' OR SQLERRM NOT LIKE 'typed_name_required%' THEN RAISE; END IF;
  END;
  FOREACH t IN ARRAY ARRAY[pg_temp.u(18), pg_temp.u(13), pg_temp.u(11), pg_temp.u(999), NULL::uuid] LOOP
    BEGIN
      PERFORM public.admin_link_typed_school('ZZ-T9 Typed Tech', t);
      RAISE EXCEPTION 'B3: target % accepted', t;
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE <> '22023' OR SQLERRM NOT LIKE 'school_not_approved%' THEN RAISE; END IF;
    END;
  END LOOP;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.jobseeker_profiles WHERE id IN (pg_temp.u(105), pg_temp.u(106), pg_temp.u(107)) AND school_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.school_legacy_map_log WHERE profile_id::text LIKE '90900000-0000-0000-0000-%') THEN
    RAISE EXCEPTION 'B3: a refused link changed data';
  END IF;
END $$;

-- B4. Link: the three exact (trimmed) matches get the id and the official name
CREATE TEMP TABLE before_link AS
  SELECT id, to_jsonb(p) AS j FROM public.jobseeker_profiles p WHERE id::text LIKE '90900000-0000-0000-0000-%';

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user(1);
DO $$
DECLARE n int;
BEGIN
  -- surrounding spaces in the argument are ignored
  n := public.admin_link_typed_school('  ZZ-T9 Typed Tech  ', pg_temp.u(19));
  IF n <> 3 THEN RAISE EXCEPTION 'B4: expected 3 profiles linked, got %', n; END IF;
  IF coalesce(current_setting('peso.school_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'B4: bypass flag leaked: %', current_setting('peso.school_system_update', true);
  END IF;
END $$;
RESET ROLE;

DO $$
DECLARE r record; k text; p public.jobseeker_profiles; l public.school_legacy_map_log;
BEGIN
  FOR r IN SELECT b.id, b.j AS jb, to_jsonb(p2) AS ja FROM before_link b JOIN public.jobseeker_profiles p2 USING (id) LOOP
    IF r.id IN (pg_temp.u(105), pg_temp.u(106), pg_temp.u(107)) THEN
      FOR k IN SELECT key FROM jsonb_each(r.ja) WHERE r.ja -> key IS DISTINCT FROM r.jb -> key LOOP
        IF k NOT IN ('school_id', 'school_name', 'updated_at') THEN
          RAISE EXCEPTION 'B4: linked profile % had unexpected column changed: %', r.id, k;
        END IF;
      END LOOP;
      IF r.ja ->> 'school_id' IS DISTINCT FROM pg_temp.u(19)::text
         OR r.ja ->> 'school_name' IS DISTINCT FROM 'ZZ-T9 Typed Technical School' THEN
        RAISE EXCEPTION 'B4: profile % not linked to the official school: % / %', r.id, r.ja ->> 'school_id', r.ja ->> 'school_name';
      END IF;
    ELSIF r.ja IS DISTINCT FROM r.jb THEN
      -- includes 108 (different case), 109 (blank), 110 (already linked), 111, 112
      RAISE EXCEPTION 'B4: profile % must not be touched: % vs %', r.id, r.jb, r.ja;
    END IF;
  END LOOP;

  -- re-verification flag: false stays false, true stays true
  IF (pg_temp.prof(105)).profile_modified_since_verification OR (pg_temp.prof(106)).profile_modified_since_verification THEN
    RAISE EXCEPTION 'B4: linking flipped profile_modified_since_verification from false to true';
  END IF;
  IF NOT (pg_temp.prof(107)).profile_modified_since_verification THEN
    RAISE EXCEPTION 'B4: linking flipped profile_modified_since_verification from true to false';
  END IF;

  -- log: one row per linked profile, original untrimmed text, previous updated_at
  IF (SELECT count(*) FROM public.school_legacy_map_log WHERE profile_id::text LIKE '90900000-0000-0000-0000-%') <> 3 THEN
    RAISE EXCEPTION 'B4: expected 3 log rows';
  END IF;
  FOR l IN SELECT * FROM public.school_legacy_map_log WHERE profile_id::text LIKE '90900000-0000-0000-0000-%' LOOP
    -- linked_by: the admin who made the call (user 1 in B4)
    IF l.linked_by IS DISTINCT FROM pg_temp.u(1) THEN
      RAISE EXCEPTION 'B4: log row must record the admin who linked, got %', l.linked_by;
    END IF;
    IF l.new_school_id <> pg_temp.u(19) OR l.source <> 'admin' OR l.mapped_at IS NULL
       OR l.old_updated_at IS DISTINCT FROM '2020-01-01 00:00:00+00'::timestamptz THEN
      RAISE EXCEPTION 'B4: bad log row %', l;
    END IF;
  END LOOP;
  IF (SELECT old_school_name FROM public.school_legacy_map_log WHERE profile_id = pg_temp.u(106)) <> '  ZZ-T9 Typed Tech ' THEN
    RAISE EXCEPTION 'B4: the log must keep the original untrimmed text';
  END IF;
  IF (SELECT old_school_name FROM public.school_legacy_map_log WHERE profile_id = pg_temp.u(105)) <> 'ZZ-T9 Typed Tech' THEN
    RAISE EXCEPTION 'B4: wrong original text in the log';
  END IF;
END $$;

-- B5. A second call is a no-op: 0 linked, same tuples, same log
CREATE TEMP TABLE after_link AS
  SELECT id, ctid AS tid FROM public.jobseeker_profiles WHERE id::text LIKE '90900000-0000-0000-0000-%';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user(1);
DO $$
DECLARE n int;
BEGIN
  n := public.admin_link_typed_school('ZZ-T9 Typed Tech', pg_temp.u(19));
  IF n <> 0 THEN RAISE EXCEPTION 'B5: second call linked % profiles, expected 0', n; END IF;
  -- the linked name left the list; the other case variant is still there
  IF EXISTS (SELECT 1 FROM public.admin_list_unlinked_school_names('ZZ-T9 Typed Tech') t WHERE t.typed_name = 'ZZ-T9 Typed Tech') THEN
    RAISE EXCEPTION 'B5: a linked name is still listed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admin_list_unlinked_school_names('zz-t9 typed tech') t WHERE t.typed_name = 'zz-t9 typed tech') THEN
    RAISE EXCEPTION 'B5: the other case variant must still be listed';
  END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM after_link a JOIN public.jobseeker_profiles p USING (id) WHERE a.tid <> p.ctid) THEN
    RAISE EXCEPTION 'B5: the second call rewrote a profile';
  END IF;
  IF (SELECT count(*) FROM public.school_legacy_map_log WHERE profile_id::text LIKE '90900000-0000-0000-0000-%') <> 3 THEN
    RAISE EXCEPTION 'B5: the second call wrote log rows';
  END IF;
END $$;

-- B6. A profile the one-time mapping already logged (and that was later unlinked) can be
--     linked by an admin: both log rows are kept. Works for a full admin too.
INSERT INTO public.school_legacy_map_log (profile_id, old_school_name, old_updated_at, new_school_id)
VALUES (pg_temp.u(111), 'ZZ-T9 Original Text', '2019-01-01 00:00:00+00', pg_temp.u(12));
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user(3);
DO $$
DECLARE n int;
BEGIN
  n := public.admin_link_typed_school('ZZ-T9 Other Typed', pg_temp.u(19));
  IF n <> 1 THEN RAISE EXCEPTION 'B6: expected 1 profile linked, got %', n; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE p public.jobseeker_profiles := pg_temp.prof(111);
BEGIN
  IF p.school_id IS DISTINCT FROM pg_temp.u(19) OR p.school_name <> 'ZZ-T9 Typed Technical School'
     OR p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'B6: profile 111 not linked cleanly: % / % / %', p.school_id, p.school_name, p.profile_modified_since_verification;
  END IF;
  IF (SELECT count(*) FROM public.school_legacy_map_log WHERE profile_id = pg_temp.u(111)) <> 2 THEN
    RAISE EXCEPTION 'B6: both log rows must be kept';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.school_legacy_map_log
                 WHERE profile_id = pg_temp.u(111) AND source = 'migration'
                   AND old_school_name = 'ZZ-T9 Original Text' AND new_school_id = pg_temp.u(12)) THEN
    RAISE EXCEPTION 'B6: the one-time mapping''s log row was lost or altered';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.school_legacy_map_log
                 WHERE profile_id = pg_temp.u(111) AND source = 'admin'
                   AND old_school_name = 'ZZ-T9 Other Typed' AND new_school_id = pg_temp.u(19)) THEN
    RAISE EXCEPTION 'B6: the admin link''s log row is missing';
  END IF;
  -- the actor is per row: user 3 made this link; the one-time mapping's row has none
  IF (SELECT linked_by FROM public.school_legacy_map_log
       WHERE profile_id = pg_temp.u(111) AND source = 'admin') IS DISTINCT FROM pg_temp.u(3) THEN
    RAISE EXCEPTION 'B6: the admin link''s log row must record user 3';
  END IF;
  IF (SELECT linked_by FROM public.school_legacy_map_log
       WHERE profile_id = pg_temp.u(111) AND source = 'migration') IS NOT NULL THEN
    RAISE EXCEPTION 'B6: the one-time mapping''s log row must have no linked_by';
  END IF;
END $$;

-- B7. Linked hires now count under the school (the reason the RPC exists)
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user(3);
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.get_school_hiring_stats(false) s WHERE s.school_id = pg_temp.u(19);
  IF r.hires IS DISTINCT FROM 2 OR r.people IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'B7: expected 2 hires / 1 person under the linked school, got % / %', r.hires, r.people;
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
