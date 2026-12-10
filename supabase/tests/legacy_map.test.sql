-- Legacy school mapping tests. Run against the LOCAL database only.
--
-- The migration is read from inside the DB container, so copy it in first:
--   docker cp supabase/migrations/202612090008_map_legacy_schools.sql supabase_db_PESO-Connect:/tmp/map_legacy_schools.sql
--   docker exec -i supabase_db_PESO-Connect psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/legacy_map.test.sql
BEGIN;

-- These fixtures insert public.users rows themselves; drop the signup trigger
-- (202612100004) for this transaction only, it comes back on ROLLBACK.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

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
-- Fixture fix-up with user triggers off: c105 starts linked, and every profile gets an
-- explicit PAST updated_at so a bump by the migration is detectable (now() is constant
-- inside one transaction, so a "now vs now" comparison could never fail).
ALTER TABLE public.jobseeker_profiles DISABLE TRIGGER USER;
UPDATE public.jobseeker_profiles SET school_id = (SELECT id FROM public.schools WHERE name = 'Tañon College' AND status = 'approved')
 WHERE id = '00000000-0000-0000-0000-00000000c105';
UPDATE public.jobseeker_profiles SET updated_at = '2020-01-01 00:00:00+00'
 WHERE id::text LIKE '00000000-0000-0000-0000-00000000c1%';
ALTER TABLE public.jobseeker_profiles ENABLE TRIGGER USER;

-- Snapshot of every fixture profile (whole row) before mapping
CREATE TEMP TABLE before_snap AS
  SELECT id, to_jsonb(p) AS j FROM public.jobseeker_profiles p
  WHERE id::text LIKE '00000000-0000-0000-0000-00000000c1%';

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

-- 2. Unverified profiles: whole row identical (to_jsonb), no log row.
--    Linked profiles: the only keys that differ are school_id, school_name and updated_at
--    (the guard trigger bumps it), and updated_at really moved forward from the past value.
DO $$
DECLARE r record; k text;
BEGIN
  FOR r IN
    SELECT b.id, b.j AS jb, to_jsonb(p) AS ja FROM before_snap b JOIN public.jobseeker_profiles p USING (id)
  LOOP
    IF r.id IN ('00000000-0000-0000-0000-00000000c101', '00000000-0000-0000-0000-00000000c102',
                '00000000-0000-0000-0000-00000000c111', '00000000-0000-0000-0000-00000000c112') THEN
      FOR k IN SELECT key FROM jsonb_each(r.ja) WHERE r.ja -> key IS DISTINCT FROM r.jb -> key LOOP
        IF k NOT IN ('school_id', 'school_name', 'updated_at') THEN
          RAISE EXCEPTION 'linked profile % had unexpected column changed: %', r.id, k;
        END IF;
      END LOOP;
      IF r.ja -> 'school_id' = r.jb -> 'school_id' OR r.ja -> 'school_name' = r.jb -> 'school_name' THEN
        RAISE EXCEPTION 'linked profile % school_id/school_name did not change', r.id;
      END IF;
      IF (r.ja ->> 'updated_at')::timestamptz <= (r.jb ->> 'updated_at')::timestamptz THEN
        RAISE EXCEPTION 'linked profile % updated_at did not move forward', r.id;
      END IF;
    ELSIF r.ja IS DISTINCT FROM r.jb THEN
      RAISE EXCEPTION 'profile % must not be touched by the mapping: % vs %', r.id, r.jb, r.ja;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.school_legacy_map_log WHERE profile_id::text LIKE '00000000-0000-0000-0000-00000000c1%') <> 4
     OR EXISTS (SELECT 1 FROM public.school_legacy_map_log
                WHERE profile_id::text LIKE '00000000-0000-0000-0000-00000000c1%' AND source <> 'migration')
     OR EXISTS (SELECT 1 FROM public.school_legacy_map_log
                WHERE profile_id::text LIKE '00000000-0000-0000-0000-00000000c1%'
                  AND profile_id NOT IN ('00000000-0000-0000-0000-00000000c101', '00000000-0000-0000-0000-00000000c102',
                                         '00000000-0000-0000-0000-00000000c111', '00000000-0000-0000-0000-00000000c112')) THEN
    RAISE EXCEPTION 'log must hold exactly the 4 linked fixtures';
  END IF;
  -- the log keeps the previous updated_at
  IF EXISTS (SELECT 1 FROM public.school_legacy_map_log
             WHERE profile_id::text LIKE '00000000-0000-0000-0000-00000000c1%'
               AND old_updated_at IS DISTINCT FROM '2020-01-01 00:00:00+00'::timestamptz) THEN
    RAISE EXCEPTION 'old_updated_at not recorded';
  END IF;
  -- the bypass flag must not leak out of the migration
  IF coalesce(current_setting('peso.school_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'bypass flag leaked: %', current_setting('peso.school_system_update', true);
  END IF;
END $$;

-- 3. Re-running changes nothing: same whole rows and same physical tuples (ctid changes on any
--    UPDATE, even one that writes identical values), same log rows.
CREATE TEMP TABLE after_first AS
  SELECT id, ctid AS tid, to_jsonb(p) AS j FROM public.jobseeker_profiles p
  WHERE id::text LIKE '00000000-0000-0000-0000-00000000c1%';
CREATE TEMP TABLE log_first AS SELECT *, ctid AS tid FROM public.school_legacy_map_log;

\i /tmp/map_legacy_schools.sql

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM after_first a JOIN public.jobseeker_profiles p USING (id)
    WHERE a.tid <> p.ctid OR a.j IS DISTINCT FROM to_jsonb(p)
  ) THEN
    RAISE EXCEPTION 're-running the mapping changed a profile';
  END IF;
  IF (SELECT count(*) FROM public.school_legacy_map_log) <> (SELECT count(*) FROM log_first)
     OR EXISTS (SELECT 1 FROM public.school_legacy_map_log l JOIN log_first f USING (profile_id)
                WHERE l.ctid <> f.tid OR to_jsonb(l) IS DISTINCT FROM (to_jsonb(f) - 'tid')) THEN
    RAISE EXCEPTION 're-running the mapping changed the log';
  END IF;
END $$;

-- 4. The documented revert is guarded. c101's owner has since chosen another school: it must
--    NOT be reset; c102 still points at the migration's school and is restored from the log.
UPDATE public.jobseeker_profiles SET school_name = 'Tañon College'
 WHERE id = '00000000-0000-0000-0000-00000000c101';
UPDATE public.jobseeker_profiles
   SET school_id = (SELECT id FROM public.schools WHERE name = 'Tañon College' AND status = 'approved')
 WHERE id = '00000000-0000-0000-0000-00000000c101';

-- c105 was linked by an admin (source = 'admin' in the shared log): the revert of this
-- migration must leave it alone.
INSERT INTO public.school_legacy_map_log (profile_id, old_school_name, old_updated_at, new_school_id, source)
SELECT '00000000-0000-0000-0000-00000000c105', 'Typed Before The Admin Link', '2020-01-01 00:00:00+00', id, 'admin'
  FROM public.schools WHERE name = 'Tañon College' AND status = 'approved';

-- c111: this migration linked it, the owner then changed school, and an admin later linked
-- it back to the SAME school. The migration's log row still matches school_id, but the
-- later log row marks the current link as the admin's: the revert must leave it alone.
INSERT INTO public.school_legacy_map_log (profile_id, old_school_name, old_updated_at, new_school_id, mapped_at, source)
SELECT '00000000-0000-0000-0000-00000000c111', 'Typed After The Owner Changed School', '2021-01-01 00:00:00+00',
       id, clock_timestamp(), 'admin'
  FROM public.schools WHERE name = 'University of Negros Occidental-Recoletos' AND status = 'approved';

-- The documented revert, statement for statement. Its BEGIN; / COMMIT; are left out only
-- because this whole test is already one transaction (a COMMIT here would keep the fixtures).
SELECT set_config('peso.school_system_update', '1', true);
UPDATE public.jobseeker_profiles
   SET school_id = NULL, school_name = l.old_school_name
  FROM public.school_legacy_map_log l
 WHERE l.profile_id = jobseeker_profiles.id
   AND l.source = 'migration'
   AND jobseeker_profiles.school_id = l.new_school_id
   AND NOT EXISTS (SELECT 1 FROM public.school_legacy_map_log a
                    WHERE a.profile_id = l.profile_id AND a.mapped_at > l.mapped_at);
SELECT set_config('peso.school_system_update', '', true);

DO $$
DECLARE v text; sid uuid;
BEGIN
  IF coalesce(current_setting('peso.school_system_update', true), '') <> '' THEN
    RAISE EXCEPTION 'bypass flag left on after the revert: %', current_setting('peso.school_system_update', true);
  END IF;
  SELECT school_name, school_id INTO v, sid FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000c105';
  IF v <> 'Tañon College' OR sid IS NULL THEN
    RAISE EXCEPTION 'revert reset a profile an admin linked: [%] %', v, sid;
  END IF;
  SELECT school_name, school_id INTO v, sid FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000c111';
  IF v <> 'University of Negros Occidental-Recoletos' OR sid IS NULL THEN
    RAISE EXCEPTION 'revert reset a profile an admin linked back to the migration''s school: [%] %', v, sid;
  END IF;
  SELECT school_name, school_id INTO v, sid FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000c102';
  IF v <> '  Central Philippine State University - San Carlos Campus ' OR sid IS NOT NULL THEN
    RAISE EXCEPTION 'revert did not restore c102: [%] %', v, sid;
  END IF;
  SELECT school_name, school_id INTO v, sid FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000c101';
  IF v <> 'Tañon College' OR sid IS NULL THEN
    RAISE EXCEPTION 'revert reset a profile whose owner chose another school: [%] %', v, sid;
  END IF;
END $$;

-- 5. Reverted profiles are skipped on re-run: their log rows are still there.
\i /tmp/map_legacy_schools.sql

DO $$
DECLARE v text; sid uuid;
BEGIN
  SELECT school_name, school_id INTO v, sid FROM public.jobseeker_profiles WHERE id = '00000000-0000-0000-0000-00000000c102';
  IF v <> '  Central Philippine State University - San Carlos Campus ' OR sid IS NOT NULL THEN
    RAISE EXCEPTION 're-running the mapping re-linked a reverted profile: [%] %', v, sid;
  END IF;
  IF (SELECT count(*) FROM public.school_legacy_map_log
       WHERE profile_id::text LIKE '00000000-0000-0000-0000-00000000c1%' AND source = 'migration') <> 4 THEN
    RAISE EXCEPTION 're-running the mapping after a revert changed the log';
  END IF;
END $$;

ROLLBACK;
