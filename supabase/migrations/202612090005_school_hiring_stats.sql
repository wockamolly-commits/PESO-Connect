-- ============================================================
-- School hiring statistics for the admin panel.
--
-- get_school_hiring_stats(p_graduates_only) counts permanent hire records
-- (public.hire_records, reversed ones excluded) per school and per residence
-- group, so every hire lands in exactly ONE output row.
--
-- Rules, applied per hire record:
--   * Live profile, falling back to snapshot. If the jobseeker's
--     jobseeker_profiles row still exists, ALL five values (school_id,
--     province, city, did_not_graduate, currently_in_school) come from it;
--     otherwise ALL come from the record's snap_* columns. The decision is made
--     per record on whether the profile exists, never per column.
--   * San Carlos resident: province = 'Negros Occidental' AND
--     city ILIKE 'San Carlos City%'. Everything else (including null/blank
--     province or city) is 'outside'.
--   * A school counts only if it exists with status 'approved'. A school that
--     was merged (merged_into set) is followed to its surviving school, at most
--     3 hops (a longer chain or a cycle resolves to nothing). Pending,
--     rejected, missing or null schools all fall into the group's single
--     'Unverified school' row (school_id and school_city null).
--   * hires = non-reversed records; people = distinct jobseeker_id among them
--     (the record's own id column, so it survives profile deletion).
--   * p_graduates_only keeps records whose did_not_graduate and
--     currently_in_school are both not true (null counts as not true).
--   * breakdown = [{job_title, employer_name, hires}] from the record's own
--     permanent copies, hires desc then title, employer; nulls are kept.
--
-- Requires the view_school_hiring admin permission. Read-only (STABLE).
-- Idempotent - safe to re-run.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_school_hiring_stats(p_graduates_only boolean DEFAULT false)
RETURNS TABLE (
  resident_group text,
  school_id      uuid,
  school_name    text,
  school_city    text,
  hires          bigint,
  people         bigint,
  breakdown      jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.has_admin_permission(auth.uid(), 'view_school_hiring') THEN
    RAISE EXCEPTION 'insufficient_privilege: view_school_hiring permission required'
      USING errcode = '42501';
  END IF;

  RETURN QUERY
  WITH
  -- 1. Non-reversed hires with the profile values to use (live, else snapshot).
  --    jobseeker_profiles.id is its primary key, so the LEFT JOIN never multiplies records.
  hires_src AS (
    SELECT h.id AS hire_id, h.jobseeker_id, h.job_title, h.employer_name,
           CASE WHEN jp.id IS NOT NULL THEN jp.school_id           ELSE h.snap_school_id           END AS sid,
           CASE WHEN jp.id IS NOT NULL THEN jp.province            ELSE h.snap_province            END AS province,
           CASE WHEN jp.id IS NOT NULL THEN jp.city                ELSE h.snap_city                END AS city,
           CASE WHEN jp.id IS NOT NULL THEN jp.did_not_graduate    ELSE h.snap_did_not_graduate    END AS did_not_graduate,
           CASE WHEN jp.id IS NOT NULL THEN jp.currently_in_school ELSE h.snap_currently_in_school END AS currently_in_school
      FROM public.hire_records h
      LEFT JOIN public.jobseeker_profiles jp ON jp.id = h.jobseeker_id
     WHERE h.reversed_at IS NULL
  ),
  -- 2. Optional graduates-only filter.
  kept AS (
    SELECT * FROM hires_src s
     WHERE NOT coalesce(p_graduates_only, false)
        OR (NOT coalesce(s.did_not_graduate, false) AND NOT coalesce(s.currently_in_school, false))
  ),
  -- 3. Follow merged_into (up to 3 hops) to the surviving school. Every join is on
  --    schools.id (primary key); the first row in the chain without merged_into is the
  --    survivor, and a chain still merged after 3 hops (or a cycle) yields NULL.
  resolved AS (
    SELECT k.*,
           CASE WHEN s0.id IS NULL           THEN NULL
                WHEN s0.merged_into IS NULL  THEN s0.id
                WHEN s1.merged_into IS NULL  THEN s1.id
                WHEN s2.merged_into IS NULL  THEN s2.id
                WHEN s3.merged_into IS NULL  THEN s3.id
           END AS final_sid
      FROM kept k
      LEFT JOIN public.schools s0 ON s0.id = k.sid
      LEFT JOIN public.schools s1 ON s1.id = s0.merged_into
      LEFT JOIN public.schools s2 ON s2.id = s1.merged_into
      LEFT JOIN public.schools s3 ON s3.id = s2.merged_into
  ),
  -- 4. Single classification per record: residence group and approved school (else NULL = Unverified).
  classified AS (
    SELECT r.hire_id, r.jobseeker_id, r.job_title, r.employer_name,
           CASE WHEN r.province = 'Negros Occidental' AND r.city ILIKE 'San Carlos City%'
                THEN 'san_carlos' ELSE 'outside' END AS resident_group,
           fs.id AS school_id
      FROM resolved r
      LEFT JOIN public.schools fs ON fs.id = r.final_sid AND fs.status = 'approved'
  ),
  -- 5. One row per (group, school): hires and distinct people.
  totals AS (
    SELECT c.resident_group, c.school_id,
           count(*) AS hires,
           count(DISTINCT c.jobseeker_id) AS people
      FROM classified c
     GROUP BY c.resident_group, c.school_id
  ),
  -- 6. Per (group, school, job title, employer) counts, then folded into one json array per row.
  per_job AS (
    SELECT c.resident_group, c.school_id, c.job_title, c.employer_name, count(*) AS n
      FROM classified c
     GROUP BY c.resident_group, c.school_id, c.job_title, c.employer_name
  ),
  breakdowns AS (
    SELECT p.resident_group, p.school_id,
           jsonb_agg(jsonb_build_object('job_title', p.job_title,
                                        'employer_name', p.employer_name,
                                        'hires', p.n)
                     ORDER BY p.n DESC, p.job_title, p.employer_name) AS breakdown
      FROM per_job p
     GROUP BY p.resident_group, p.school_id
  )
  SELECT t.resident_group,
         t.school_id,
         coalesce(sc.name, 'Unverified school') AS school_name,
         sc.city AS school_city,
         t.hires,
         t.people,
         b.breakdown
    FROM totals t
    JOIN breakdowns b
      ON b.resident_group = t.resident_group
     AND b.school_id IS NOT DISTINCT FROM t.school_id
    LEFT JOIN public.schools sc ON sc.id = t.school_id
   ORDER BY (t.resident_group <> 'san_carlos'), t.hires DESC, coalesce(sc.name, 'Unverified school'), t.school_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_school_hiring_stats(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_school_hiring_stats(boolean) TO authenticated, service_role;
