-- ============================================================
-- School link resolution.
--
-- Run after 202612090008 (it uses public.school_legacy_map_log).
--
-- 1. get_school(p_id) now follows merged_into to the SURVIVING school, so a
--    client holding the id of a school that was renamed or merged can read the
--    pair (id, official name) it must save. Same return columns and grants as
--    before. A school that was rejected without a merge still returns its own
--    row (status 'rejected'); an unknown id returns no row. A merge chain is
--    followed for at most 3 hops, as get_school_hiring_stats does; a longer
--    chain or a cycle returns the requested school itself (always 'rejected',
--    because every merged school is), so the caller drops the link.
--
-- 2. school_legacy_map_log is now shared by the one-time mapping (202612090008)
--    and by admin_link_typed_school below:
--      * source text NOT NULL DEFAULT 'migration'  ('migration' | 'admin')
--      * linked_by uuid NULL: the admin who made an 'admin' link (auth.uid());
--        NULL for the one-time mapping. No foreign key, as schools.reviewed_by.
--      * the one-row-per-profile constraint is replaced by a unique index on
--        (profile_id, mapped_at), so a profile the one-time mapping logged can
--        be linked again later by an admin and BOTH records are kept.
--    202612090008 skips any profile that already has a log row with NOT EXISTS,
--    so it does not need the old constraint and stays safe to re-run.
--
-- 3. admin_list_unlinked_school_names / admin_link_typed_school
--    - PESO admins with manage_schools. They resolve school names jobseekers
--      typed before the directory existed (school_id IS NULL): list the typed
--      names with counts, then link every profile carrying one exact name to an
--      approved school. The list returns no personal data.
--
-- The bypass flag peso.school_system_update is set transaction-locally, only
-- around the linking UPDATE, and reset right after, exactly as
-- school_relink_profiles does in 202612090004. It must never be settable from
-- a function a client can pass arbitrary profile values to.
--
-- Idempotent - safe to re-run.
-- ============================================================

-- 1. get_school: one school by id, resolved to its surviving school
CREATE OR REPLACE FUNCTION public.get_school(p_id uuid)
RETURNS TABLE (id uuid, name text, province text, city text, status text)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING errcode = '28000';
  END IF;

  -- Every join is on schools.id (primary key), so at most one row comes back.
  -- The first row in the chain without merged_into is the survivor.
  RETURN QUERY
  SELECT f.id, f.name, f.province, f.city, f.status
  FROM public.schools s0
  LEFT JOIN public.schools s1 ON s1.id = s0.merged_into
  LEFT JOIN public.schools s2 ON s2.id = s1.merged_into
  LEFT JOIN public.schools s3 ON s3.id = s2.merged_into
  JOIN public.schools f
    ON f.id = coalesce(
         CASE WHEN s0.merged_into IS NULL THEN s0.id
              WHEN s1.merged_into IS NULL THEN s1.id
              WHEN s2.merged_into IS NULL THEN s2.id
              WHEN s3.merged_into IS NULL THEN s3.id
         END,
         s0.id)
  WHERE s0.id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_school(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_school(uuid) TO authenticated, service_role;

-- 2. Shared log: where a row came from, and more than one row per profile
ALTER TABLE public.school_legacy_map_log
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'migration';

ALTER TABLE public.school_legacy_map_log
  ADD COLUMN IF NOT EXISTS linked_by uuid NULL;

ALTER TABLE public.school_legacy_map_log
  DROP CONSTRAINT IF EXISTS school_legacy_map_log_profile_uniq;

CREATE UNIQUE INDEX IF NOT EXISTS school_legacy_map_log_profile_mapped_uniq
  ON public.school_legacy_map_log (profile_id, mapped_at);

ALTER TABLE public.school_legacy_map_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.school_legacy_map_log FROM PUBLIC, anon, authenticated;

-- 3a. Typed school names that are not linked to the directory.
--     Grouped by the trimmed text exactly as stored (case-sensitive), because
--     that is the key admin_link_typed_school matches on. hired_profiles counts
--     the jobseekers of the group who have at least one hire that was not
--     reversed. LIKE wildcards in the search are escaped; limit is clamped to
--     1..200 and offset to >= 0. Returns names and counts only.
CREATE OR REPLACE FUNCTION public.admin_list_unlinked_school_names(
  p_search text DEFAULT NULL,
  p_limit  int  DEFAULT 50,
  p_offset int  DEFAULT 0
)
RETURNS TABLE (
  typed_name     text,
  profiles       bigint,
  hired_profiles bigint,
  total_count    bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_search text := btrim(coalesce(p_search, ''));
  v_pat    text;
BEGIN
  IF NOT public.has_admin_permission(auth.uid(), 'manage_schools') THEN
    RAISE EXCEPTION 'insufficient_privilege: manage_schools permission required'
      USING errcode = '42501';
  END IF;

  IF v_search <> '' THEN
    v_pat := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  RETURN QUERY
  WITH names AS (
    SELECT btrim(jp.school_name) AS typed_name,
           count(*) AS profiles,
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM public.hire_records h
              WHERE h.jobseeker_id = jp.id AND h.reversed_at IS NULL
           )) AS hired_profiles
      FROM public.jobseeker_profiles jp
     WHERE jp.school_id IS NULL
       AND btrim(coalesce(jp.school_name, '')) <> ''
       AND (v_search = '' OR btrim(jp.school_name) ILIKE v_pat)
     GROUP BY btrim(jp.school_name)
  )
  SELECT n.typed_name, n.profiles, n.hired_profiles, count(*) OVER ()
    FROM names n
   ORDER BY n.profiles DESC, n.typed_name
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_unlinked_school_names(text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_unlinked_school_names(text, int, int) TO authenticated, service_role;

-- 3b. Link every unlinked profile whose trimmed school_name equals the typed
--     name (case-sensitive, exactly as listed above) to an approved school.
--     Returns the number of profiles linked; 0 when there is nothing (left) to
--     link, so a second call is a no-op.
--     The target row is locked (FOR SHARE) so it cannot be rejected or merged
--     while profiles are being pointed at it. Candidate profiles are locked
--     (FOR UPDATE), one log row per profile is written first (original text,
--     updated_at and the calling admin in linked_by), then school_id and school_name (the official name) are set in
--     one UPDATE that re-asserts the match. Under the bypass the change does not
--     touch profile_modified_since_verification.
CREATE OR REPLACE FUNCTION public.admin_link_typed_school(
  p_typed_name text,
  p_school_id  uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_typed  text := btrim(coalesce(p_typed_name, ''));
  v_school public.schools%ROWTYPE;
  v_count  integer;
BEGIN
  IF NOT public.has_admin_permission(auth.uid(), 'manage_schools') THEN
    RAISE EXCEPTION 'insufficient_privilege: manage_schools permission required'
      USING errcode = '42501';
  END IF;

  IF v_typed = '' THEN
    RAISE EXCEPTION 'typed_name_required' USING errcode = '22023';
  END IF;

  SELECT * INTO v_school FROM public.schools s WHERE s.id = p_school_id FOR SHARE;
  IF NOT FOUND OR v_school.status <> 'approved' THEN
    RAISE EXCEPTION 'school_not_approved: profiles can only be linked to an approved school'
      USING errcode = '22023';
  END IF;

  PERFORM set_config('peso.school_system_update', '1', true);
  WITH cand AS (
    SELECT jp.id, jp.school_name, jp.updated_at
      FROM public.jobseeker_profiles jp
     WHERE jp.school_id IS NULL AND btrim(jp.school_name) = v_typed
       FOR UPDATE
  ), logged AS (
    -- clock_timestamp(): several links in one transaction still get distinct times
    INSERT INTO public.school_legacy_map_log
      (profile_id, old_school_name, old_updated_at, new_school_id, mapped_at, source, linked_by)
    SELECT c.id, c.school_name, c.updated_at, v_school.id, clock_timestamp(), 'admin', auth.uid()
      FROM cand c
    RETURNING profile_id
  )
  UPDATE public.jobseeker_profiles jp
     SET school_id = v_school.id, school_name = v_school.name
    FROM logged
   WHERE jp.id = logged.profile_id
     AND jp.school_id IS NULL AND btrim(jp.school_name) = v_typed;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM set_config('peso.school_system_update', '', true);

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_link_typed_school(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_link_typed_school(text, uuid) TO authenticated, service_role;

-- 4. Note for whoever changes the normaliser
COMMENT ON FUNCTION public.school_name_norm(text) IS
  'Canonical school name for duplicate checks and the profile school link. Must stay identical to src/utils/schoolName.js and supabase/functions/_shared/schoolName.ts. schools.name_norm is a STORED generated column computed with this function: CREATE OR REPLACE does not recompute stored values, so after changing the normaliser rewrite them (for example UPDATE public.schools SET name = name) and check the unique index schools_name_norm_province_city_uniq for new collisions first.';
