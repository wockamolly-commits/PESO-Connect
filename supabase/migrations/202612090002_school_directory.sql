-- ============================================================
-- School directory.
--
-- Replaces the free-text school field on jobseeker profiles with an official
-- directory. Adds:
--   * public.school_name_norm(text)  - canonical name used for duplicate checks
--   * public.schools                 - the directory (never hard-deleted)
--   * jobseeker_profiles.school_id   - link to the directory
--   * list_schools / get_school / submit_school RPCs (signed-in users only)
--
-- school_name_norm must stay identical to src/utils/schoolName.js and
-- supabase/functions/_shared/schoolName.ts: NFC-normalize, lowercase,
-- "&" -> "and", every run of non letter/digit characters -> one space, trim.
-- Letters are matched with [:alnum:], so accented letters (n-tilde) are kept;
-- this relies on a UTF-8 database with a Unicode-aware locale (Supabase's
-- default en_US.UTF-8).
--
-- RLS is enabled on schools with no client policies; all access goes through
-- the SECURITY DEFINER RPCs below.
--
-- Idempotent - safe to re-run.
-- ============================================================

-- 1. Name normaliser (IMMUTABLE: used by a generated column)
CREATE OR REPLACE FUNCTION public.school_name_norm(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_catalog
AS $$
  SELECT btrim(
    regexp_replace(
      replace(lower(normalize(coalesce(p_name, ''), NFC)), '&', ' and '),
      '[^[:alnum:]]+', ' ', 'g'
    )
  );
$$;

REVOKE ALL ON FUNCTION public.school_name_norm(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.school_name_norm(text) TO authenticated, service_role;

-- 2. Directory table
CREATE TABLE IF NOT EXISTS public.schools (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  name_norm    text GENERATED ALWAYS AS (public.school_name_norm(name)) STORED,
  province     text NOT NULL,
  city         text NOT NULL,
  level        text NULL CHECK (level IN ('basic', 'tertiary', 'techvoc')),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('approved', 'pending', 'rejected')),
  source       text NOT NULL CHECK (source IN ('seed', 'ai_verified', 'admin', 'user_submitted')),
  merged_into  uuid NULL REFERENCES public.schools(id),
  submitted_by uuid NULL,
  reviewed_by  uuid NULL,
  evidence     jsonb NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS schools_name_norm_province_city_uniq
  ON public.schools (name_norm, province, city)
  WHERE status <> 'rejected';

CREATE INDEX IF NOT EXISTS schools_province_city_status_idx
  ON public.schools (province, city, status);

ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.schools FROM PUBLIC, anon, authenticated;

-- 3. Profile link (no cascade: schools are never hard-deleted)
ALTER TABLE public.jobseeker_profiles
  ADD COLUMN IF NOT EXISTS school_id uuid NULL REFERENCES public.schools(id);

CREATE INDEX IF NOT EXISTS jobseeker_profiles_school_id_idx
  ON public.jobseeker_profiles (school_id);

-- 4. list_schools: approved schools of a city, for the picker
CREATE OR REPLACE FUNCTION public.list_schools(p_province text, p_city text)
RETURNS TABLE (id uuid, name text, level text)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING errcode = '28000';
  END IF;

  RETURN QUERY
  SELECT s.id, s.name, s.level
  FROM public.schools s
  WHERE s.status = 'approved'
    AND s.province = p_province
    AND s.city = p_city
  ORDER BY s.name;
END;
$$;

REVOKE ALL ON FUNCTION public.list_schools(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_schools(text, text) TO authenticated, service_role;

-- 5. get_school: one school by id (any status, so a pending pick still renders)
CREATE OR REPLACE FUNCTION public.get_school(p_id uuid)
RETURNS TABLE (id uuid, name text, province text, city text, status text)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING errcode = '28000';
  END IF;

  RETURN QUERY
  SELECT s.id, s.name, s.province, s.city, s.status
  FROM public.schools s
  WHERE s.id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_school(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_school(uuid) TO authenticated, service_role;

-- 6. submit_school: add a missing school as pending, or return the existing one.
--    The 24-hour limit counts schools the caller created, not lookups that
--    returned an existing row.
CREATE OR REPLACE FUNCTION public.submit_school(p_name text, p_province text, p_city text)
RETURNS TABLE (id uuid, name text, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_uid      uuid := auth.uid();
  v_name     text := btrim(coalesce(p_name, ''));
  v_province text := btrim(coalesce(p_province, ''));
  v_city     text := btrim(coalesce(p_city, ''));
  v_norm     text;
  v_row      public.schools%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING errcode = '28000';
  END IF;

  IF char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'school_name_too_long' USING errcode = '22023';
  END IF;
  IF v_province = '' OR v_city = '' THEN
    RAISE EXCEPTION 'school_location_required' USING errcode = '22023';
  END IF;

  -- Length is checked on the normalised name so punctuation-only names
  -- ("...", "---") cannot collapse into one shared empty-name row.
  v_norm := public.school_name_norm(v_name);
  IF char_length(v_norm) < 3 THEN
    RAISE EXCEPTION 'school_name_too_short' USING errcode = '22023';
  END IF;

  SELECT * INTO v_row
  FROM public.schools s
  WHERE s.name_norm = v_norm AND s.province = v_province AND s.city = v_city
    AND s.status <> 'rejected';
  IF FOUND THEN
    RETURN QUERY SELECT v_row.id, v_row.name, v_row.status;
    RETURN;
  END IF;

  -- Serialise this user's submissions so parallel calls cannot all pass the
  -- count below before any of them inserts.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  IF (SELECT count(*) FROM public.schools s
      WHERE s.submitted_by = v_uid
        AND s.created_at > now() - interval '24 hours') >= 5 THEN
    RAISE EXCEPTION 'school_submission_limit' USING errcode = 'P0001';
  END IF;

  INSERT INTO public.schools (name, province, city, status, source, submitted_by)
  VALUES (v_name, v_province, v_city, 'pending', 'user_submitted', v_uid)
  ON CONFLICT (name_norm, province, city) WHERE status <> 'rejected' DO NOTHING
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    -- lost a race with a concurrent identical submission
    SELECT * INTO v_row
    FROM public.schools s
    WHERE s.name_norm = v_norm AND s.province = v_province AND s.city = v_city
      AND s.status <> 'rejected';
  END IF;

  RETURN QUERY SELECT v_row.id, v_row.name, v_row.status;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_school(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_school(text, text, text) TO authenticated, service_role;
