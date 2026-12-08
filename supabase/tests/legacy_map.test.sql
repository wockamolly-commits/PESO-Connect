-- Legacy school mapping tests. Run against the LOCAL database only.
--
-- The migration is read from inside the DB container, so copy it in first:
--   docker cp supabase/migrations/202612090008_map_legacy_schools.sql supabase_db_PESO-Connect:/tmp/map_legacy_schools.sql
--   docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/legacy_map.test.sql
BEGIN;

-- Fixtures: target schools (no-op if the seed migrations are already applied) and decoys
INSERT INTO public.schools (name, province, city, level, status, source) VALUES
  ('University of Negros Occidental-Recoletos',              'Negros Occidental', 'Bacolod City',    'tertiary', 'approved', 'seed'),
  ('Central Philippines State University - San Carlos Campus','Negros Occidental', 'San Carlos City', 'tertiary', 'approved', 'seed'),
  ('Tañon College',                                          'Negros Occidental', 'San Carlos City', 'tertiary', 'approved', 'seed'),
  ('St. Paul University Dumaguete',                          'Negros Oriental',   'Dumaguete City',  'tertiary', 'approved', 'seed'),
  ('Central Philippines State University-Main Campus',       'Negros Occidental', 'Kabankalan City', 'tertiary', 'approved', 'seed')
ON CONFLICT (name_norm, province, city) WHERE status <> 'rejected' DO NOTHING;
-- the St. Paul target is missing at run time: its entry must do nothing
UPDATE public.schools SET status = 'rejected'
 WHERE province = 'Negros Oriental' AND city = 'Dumaguete City' AND name = 'St. Paul University Dumaguete';
-- and a pending-only school must never be linked
INSERT INTO public.schools (name, province, city, level, status, source) VALUES
  ('Binalatongan Community College', 'Pangasinan', 'San Carlos City', 'tertiary', 'pending', 'user_submitted')
ON CONFLICT (name_norm, province, city) WHERE status <> 'rejected' DO NOTHING;
UPDATE public.schools SET status = 'pending'
 WHERE name = 'Binalatongan Community College' AND province = 'Pangasinan' AND city = 'San Carlos City';

INSERT INTO auth.users (id, email)
SELECT ('00000000-0000-0000-0000-00000000c1' || lpad(g::text, 2, '0'))::uuid, 'lm' || g || '@test.local'
FROM generate_series(1, 12) g;
INSERT INTO public.users (id, email, role, subtype, name, is_verified)
SELECT ('00000000-0000-0000-0000-00000000c1' || lpad(g::text, 2, '0'))::uuid, 'lm' || g || '@test.local', 'user', 'jobseeker', 'Lm ' || g, true
FROM generate_series(1, 12) g;

-- c101 link, verified, flag false          c102 link (untrimmed stored value), verified, flag TRUE
-- c103 unverified entry                    c104 case differs from the typed value
-- c105 already linked, text matches        c106 target missing (rejected)
-- c107 target only pending                 c108 blank school
-- c109 not in the map                      c110 CPSU spelling variant, no campus (unverified)
-- c111 link, NOT verified, flag false
-- c112 link, verified, flag false, official name differs in normalised form (would trip re-verification without the bypass)
INSERT INTO public.jobseeker_profiles
  (id, surname, first_name, school_name, province, city, did_not_graduate, currently_in_school,
   is_verified, jobseeker_status, profile_modified_since_verification) VALUES
  ('00000000-0000-0000-0000-00000000c101', 'L', 'One',   'University of Negros Occidental - Recoletos', 'Negros Occidental', 'Bacolod City',    false, true, true,  'verified', false),
  ('00000000-0000-0000-0000-00000000c102', 'L', 'Two',   '  Central Philippine State University - San Carlos Campus ', 'Negros Occidental', 'San Carlos City', false, true, true, 'verified', true),
  ('00000000-0000-0000-0000-00000000c103', 'L', 'Three', 'San Carlos City Technical School', 'Negros Occidental', 'San Carlos City', false, true, true, 'verified', false),
  ('00000000-0000-0000-0000-00000000c104', 'L', 'Four',  'university of negros occidental - recoletos', 'Negros Occidental', 'Bacolod City',    false, true, true,  'verified', false),
  ('00000000-0000-0000-0000-00000000c105', 'L', 'Five',  'Tañon College', 'Negros Occidental', 'San Carlos City', false, true, true, 'verified', false),
  ('00000000-0000-0000-0000-00000000c106', 'L', 'Six',   'St. Paul University Dumaguete', 'Negros Oriental', 'Dumaguete City', false, true, true, 'verified', false),
  ('00000000-0000-0000-0000-00000000c107', 'L', 'Seven', 'Binalatongan Community College', 'Pangasinan', 'San Carlos City', false, true, true, 'verified', false),
  ('00000000-0000-0000-0000-00000000c108', 'L', 'Eight', '', 'Negros Occidental', 'San Carlos City', false, true, true, 'verified', false),
  ('00000000-0000-0000-0000-00000000c109', 'L', 'Nine',  'Some Unlisted Institute', 'Negros Occidental', 'San Carlos City', false, true, true, 'verified', false),
  ('00000000-0000-0000-0000-00000000c110', 'L', 'Ten',   'Central Philippines State University', 'Negros Occidental', 'San Carlos City', false, true, true, 'verified', false),
  ('00000000-0000-0000-0000-00000000c111', 'L', 'Eleven','University of Negros Occidental - Recoletos', 'Negros Occidental', 'Bacolod City', false, true, false, 'pending', false),
  ('00000000-0000-0000-0000-00000000c112', 'L', 'Twelve','Central Philippine State University - San Carlos Campus', 'Negros Occidental', 'San Carlos City', false, true, true, 'verified', false);
-- c105 starts linked (set directly: the guard keeps it because the text matches the school)
UPDATE public.jobseeker_profiles SET school_id = (SELECT id FROM public.schools WHERE name = 'Tañon College' AND status = 'approved')
 WHERE id = '00000000-0000-0000-0000-00000000c105';

-- Snapshot of every fixture profile before mapping
CREATE TEMP TABLE before_snap AS
  SELECT id, school_id, school_name, profile_modified_since_verification AS flag, updated_at
  FROM public.jobseeker_profiles WHERE id::text LIKE '00000000-0000-0000-0000-00000000c1%';

-- Run the mapping
\i /tmp/map_legacy_schools.sql

-- 0. Log table: RLS on, no policies, no client grants, no FK on profile_id
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.school_legacy_map_log'::regclass) THEN
    RAISE EXCEPTION 'RLS must be enabled on school_legacy_map_log';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'school_legacy_map_log') THEN
    RAISE EXCEPTION 'school_legacy_map_log must have no policies';
  END IF;
  IF has_table_privilege('anon', 'public.school_legacy_map_log', 'SELECT')
     OR has_table_privilege('authenticated', 'public.school_legacy_map_log', 'SELECT')
     OR has_table_privilege('authenticated', 'public.school_legacy_map_log', 'INSERT') THEN
    RAISE EXCEPTION 'anon/authenticated must have no access to school_legacy_map_log';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint
             WHERE conrelid = 'public.school_legacy_map_log'::regclass AND contype = 'f'
               AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.school_legacy_map_log'::regclass AND attname = 'profile_id')]) THEN
    RAISE EXCEPTION 'profile_id must not have a foreign key';
  END IF;
END $$;

-- 1. Linked profiles: school_id set, official name, log row with the ORIGINAL text, flag unchanged
DO $$
DECLARE
  p public.jobseeker_profiles; l public.school_legacy_map_log; v_id uuid;
BEGIN
  -- c101 (flag false) and c111 (unverified user)
  FOR p IN SELECT * FROM public.jobseeker_profiles WHERE id IN
    ('00000000-0000-0000-0000-00000000c101', '00000000-0000-0000-0000-00000000c111') LOOP
    SELECT id INTO v_id FROM public.schools WHERE name = 'University of Negros Occidental-Recoletos' AND status = 'approved';
    IF p.school_id IS DISTINCT FROM v_id OR p.school_name <> 'University of Negros Occidental-Recoletos' THEN
      RAISE EXCEPTION 'profile % not linked to the official school: % / %', p.id, p.school_id, p.school_name;
    END IF;
    IF p.profile_modified_since_verification THEN
      RAISE EXCEPTION 'profile % flag changed from false to true', p.id;
    END IF;
    SELECT * INTO l FROM public.school_legacy_map_log WHERE profile_id = p.id;
    IF NOT FOUND OR l.old_school_name <> 'University of Negros Occidental - Recoletos' OR l.new_school_id <> v_id OR l.mapped_at IS NULL THEN
      RAISE EXCEPTION 'bad log row for %: %', p.id, l;
    END IF;
  END LOOP;

  -- c112: normalised name changes, flag must still stay false
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000c112';
  IF p.school_id IS NULL OR p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'c112 not linked or flag flipped: % / %', p.school_id, p.profile_modified_since_verification;
  END IF;

  -- c102: flag true must stay true; untrimmed original preserved in the log
  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000c102';
  SELECT id INTO v_id FROM public.schools WHERE name = 'Central Philippines State University - San Carlos Campus' AND status = 'approved';
  IF p.school_id IS DISTINCT FROM v_id OR p.school_name <> 'Central Philippines State University - San Carlos Campus' THEN
    RAISE EXCEPTION 'c102 not linked/renamed: % / %', p.school_id, p.school_name;
  END IF;
  IF NOT p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'c102 flag changed from true to false';
  END IF;
  SELECT * INTO l FROM public.school_legacy_map_log WHERE profile_id = p.id;
  IF l.old_school_name <> '  Central Philippine State University - San Carlos Campus ' THEN
    RAISE EXCEPTION 'log must hold the untrimmed original, got [%]', l.old_school_name;
  END IF;
END $$;

-- 2. Everything else is byte-for-byte untouched, with no log row
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT b.id FROM before_snap b JOIN public.jobseeker_profiles p USING (id)
    WHERE b.id NOT IN ('00000000-0000-0000-0000-00000000c101', '00000000-0000-0000-0000-00000000c102', '00000000-0000-0000-0000-00000000c111', '00000000-0000-0000-0000-00000000c112')
      AND (b.school_id IS DISTINCT FROM p.school_id OR b.school_name IS DISTINCT FROM p.school_name
           OR b.flag IS DISTINCT FROM p.profile_modified_since_verification OR b.updated_at IS DISTINCT FROM p.updated_at)
  LOOP
    RAISE EXCEPTION 'profile % must not be touched by the mapping', r.id;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.school_legacy_map_log
             WHERE profile_id NOT IN ('00000000-0000-0000-0000-00000000c101', '00000000-0000-0000-0000-00000000c102', '00000000-0000-0000-0000-00000000c111', '00000000-0000-0000-0000-00000000c112')
               AND profile_id::text LIKE '00000000-0000-0000-0000-00000000c1%') THEN
    RAISE EXCEPTION 'log rows written for profiles that were not mapped';
  END IF;
  IF (SELECT count(*) FROM public.school_legacy_map_log WHERE profile_id::text LIKE '00000000-0000-0000-0000-00000000c1%') <> 4 THEN
    RAISE EXCEPTION 'expected exactly 4 log rows for the fixtures';
  END IF;
  -- the bypass flag must not leak out of the migration
  IF coalesce(current_setting('peso.school_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'bypass flag leaked: %', current_setting('peso.school_system_update', true);
  END IF;
END $$;

-- 3. Re-running changes nothing and adds no log rows
CREATE TEMP TABLE after_first AS
  SELECT id, school_id, school_name, profile_modified_since_verification AS flag, updated_at
  FROM public.jobseeker_profiles WHERE id::text LIKE '00000000-0000-0000-0000-00000000c1%';
CREATE TEMP TABLE log_first AS SELECT * FROM public.school_legacy_map_log;

\i /tmp/map_legacy_schools.sql

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM after_first a JOIN public.jobseeker_profiles p USING (id)
    WHERE a.school_id IS DISTINCT FROM p.school_id OR a.school_name IS DISTINCT FROM p.school_name
       OR a.flag IS DISTINCT FROM p.profile_modified_since_verification OR a.updated_at IS DISTINCT FROM p.updated_at
  ) THEN
    RAISE EXCEPTION 're-running the mapping changed a profile';
  END IF;
  IF (SELECT count(*) FROM public.school_legacy_map_log) <> (SELECT count(*) FROM log_first)
     OR EXISTS (SELECT 1 FROM public.school_legacy_map_log l JOIN log_first f USING (profile_id)
                WHERE l.old_school_name IS DISTINCT FROM f.old_school_name OR l.mapped_at IS DISTINCT FROM f.mapped_at) THEN
    RAISE EXCEPTION 're-running the mapping changed the log';
  END IF;
END $$;

-- 4. Reversible from the log: restoring c102 gives back the original text
DO $$
DECLARE v text;
BEGIN
  PERFORM set_config('peso.school_system_update', '1', true);
  UPDATE public.jobseeker_profiles jp SET school_id = NULL, school_name = l.old_school_name
    FROM public.school_legacy_map_log l WHERE l.profile_id = jp.id AND jp.id = '00000000-0000-0000-0000-00000000c102';
  PERFORM set_config('peso.school_system_update', '', true);
  SELECT school_name INTO v FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000c102';
  IF v <> '  Central Philippine State University - San Carlos Campus ' THEN
    RAISE EXCEPTION 'revert did not restore the original text: [%]', v;
  END IF;
END $$;

ROLLBACK;
