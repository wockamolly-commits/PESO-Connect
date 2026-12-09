-- Checker merge path (verify-school). Run against the LOCAL database only; everything rolls back.
--
-- A pending school typed by a jobseeker is merged into an approved school of the same
-- province and city through school_apply_verification (service_role). The RPC relinks the
-- submitter's profile; its merge branch does not store evidence, so the function then updates
-- the merged row's evidence itself. This test checks both halves and that the original typed
-- name and the history survive on the merged row.
BEGIN;

-- These fixtures insert public.users rows themselves; drop the signup trigger
-- (202612100004) for this transaction only, it comes back on ROLLBACK.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('91000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

INSERT INTO auth.users (id, email) VALUES (pg_temp.u(1), 'zz-t10-1@test.local');
INSERT INTO public.users (id, email, role, subtype, name, is_verified)
VALUES (pg_temp.u(1), 'zz-t10-1@test.local', 'user', 'jobseeker', 'ZZ-T10 Js', true);

INSERT INTO public.schools (id, name, province, city, level, status, source, submitted_by, evidence) VALUES
  (pg_temp.u(10), 'ZZ-T10 Julio Ledesma National High School', 'ZZ-T10 Province', 'ZZ-T10 City', 'tertiary', 'approved', 'seed', NULL, NULL),
  (pg_temp.u(11), 'ZZ-T10 Julio Ledesma NHS', 'ZZ-T10 Province', 'ZZ-T10 City', 'tertiary', 'pending', 'user_submitted', pg_temp.u(1),
   '{"submitted_name":"ZZ-T10 Julio Ledesma NHS","attempts":1,"history":[{"at":"2026-12-09T00:00:00Z","outcome":"pending","reason":"low_confidence","attempt":1}]}'::jsonb),
  (pg_temp.u(13), 'ZZ-T10 Lonely Typed School', 'ZZ-T10 Province', 'ZZ-T10 City', 'tertiary', 'pending', 'user_submitted', pg_temp.u(1), '{"submitted_name":"ZZ-T10 Lonely Typed School"}'::jsonb),
  (pg_temp.u(12), 'ZZ-T10 Julio Ledesma National High School', 'ZZ-T10 Other Province', 'ZZ-T10 Other City', 'tertiary', 'approved', 'seed', NULL, NULL);

INSERT INTO public.jobseeker_profiles
  (id, surname, first_name, school_name, school_id, province, city, did_not_graduate, currently_in_school,
   is_verified, jobseeker_status, profile_modified_since_verification)
VALUES (pg_temp.u(1), 'One', 'ZZ', 'ZZ-T10 Julio Ledesma NHS', pg_temp.u(11), 'ZZ-T10 Province', 'ZZ-T10 City',
        false, false, true, 'verified', false);

SET LOCAL ROLE service_role;
DO $$
DECLARE
  r text;
  e jsonb;
  s public.schools%ROWTYPE;
  p public.jobseeker_profiles%ROWTYPE;
BEGIN
  -- the same-named school in ANOTHER city must not be a merge target: the RPC looks only at this city
  r := public.school_apply_verification(pg_temp.u(11), 'ZZ-T10 Julio Ledesma National High School',
        '{"submitted_name":"ZZ-T10 Julio Ledesma NHS","outcome":"merged"}'::jsonb);
  IF r <> 'merged' THEN RAISE EXCEPTION 'expected merged, got %', r; END IF;

  SELECT * INTO s FROM public.schools WHERE id = pg_temp.u(11);
  IF s.status <> 'rejected' OR s.merged_into IS DISTINCT FROM pg_temp.u(10) THEN
    RAISE EXCEPTION 'submitted row must be rejected and merged into the same-city school, got % / %', s.status, s.merged_into;
  END IF;
  IF s.merged_into = pg_temp.u(12) THEN RAISE EXCEPTION 'merged across cities'; END IF;

  SELECT * INTO p FROM public.jobseeker_profiles WHERE id = pg_temp.u(1);
  IF p.school_id IS DISTINCT FROM pg_temp.u(10) OR p.school_name <> 'ZZ-T10 Julio Ledesma National High School' THEN
    RAISE EXCEPTION 'submitter profile must be relinked to the surviving school, got % / %', p.school_id, p.school_name;
  END IF;
  IF p.profile_modified_since_verification THEN
    RAISE EXCEPTION 'a system merge must not flag the verified profile for re-verification';
  END IF;

  -- the merge branch leaves the evidence untouched ...
  IF (SELECT evidence->>'submitted_name' FROM public.schools WHERE id = pg_temp.u(11)) <> 'ZZ-T10 Julio Ledesma NHS' THEN
    RAISE EXCEPTION 'merge must not lose the stored evidence';
  END IF;

  -- ... so the function writes the audit trail afterwards (service-role update of the merged row)
  e := jsonb_build_object(
    'submitted_name', 'ZZ-T10 Julio Ledesma NHS', 'outcome', 'merged', 'reason', 'duplicate_of_existing',
    'matched_school_id', pg_temp.u(10), 'attempts', 1,
    'history', (SELECT evidence->'history' FROM public.schools WHERE id = pg_temp.u(11))
               || jsonb_build_array(jsonb_build_object('outcome', 'merged', 'reason', 'duplicate_of_existing')));
  UPDATE public.schools SET evidence = e WHERE id = pg_temp.u(11) AND merged_into = pg_temp.u(10);
  IF NOT FOUND THEN RAISE EXCEPTION 'service role must be able to update the merged row evidence'; END IF;

  SELECT evidence INTO e FROM public.schools WHERE id = pg_temp.u(11);
  IF e->>'matched_school_id' <> pg_temp.u(10)::text OR e->>'submitted_name' <> 'ZZ-T10 Julio Ledesma NHS'
     OR jsonb_array_length(e->'history') <> 2 THEN
    RAISE EXCEPTION 'merged row must keep submitted_name, matched id and both history entries, got %', e;
  END IF;

  -- a second call changes nothing
  r := public.school_apply_verification(pg_temp.u(11), 'ZZ-T10 Julio Ledesma National High School', '{}'::jsonb);
  IF r <> 'unchanged' THEN RAISE EXCEPTION 'merged row must report unchanged, got %', r; END IF;
END $$;
RESET ROLE;

-- Merge target vanished: the RPC approves the row unchecked; the function reverts it.
SET LOCAL ROLE service_role;
DO $$
DECLARE r text; s public.schools%ROWTYPE;
BEGIN
  r := public.school_apply_verification(pg_temp.u(13), 'ZZ-T10 Vanished Target School', '{}'::jsonb);
  IF r <> 'approved' THEN RAISE EXCEPTION 'setup: expected approved, got %', r; END IF;
  UPDATE public.schools
     SET name = 'ZZ-T10 Lonely Typed School', status = 'pending', source = 'user_submitted',
         evidence = '{"submitted_name":"ZZ-T10 Lonely Typed School","history":[{"reason":"merge_target_changed"}]}'::jsonb
   WHERE id = pg_temp.u(13) AND status = 'approved' AND source = 'ai_verified';
  IF NOT FOUND THEN RAISE EXCEPTION 'revert update must match the approved row'; END IF;
  SELECT * INTO s FROM public.schools WHERE id = pg_temp.u(13);
  IF s.status <> 'pending' OR s.name <> 'ZZ-T10 Lonely Typed School' OR s.source <> 'user_submitted'
     OR s.name_norm <> public.school_name_norm('ZZ-T10 Lonely Typed School') THEN
    RAISE EXCEPTION 'revert must restore name, status and source, got %', s;
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
SELECT 'school_checker_merge: all checks passed' AS result;
