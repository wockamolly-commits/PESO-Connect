-- ============================================================
-- School review RPCs and the system-update bypass for re-verification.
--
-- 1. Both re-verification triggers on jobseeker_profiles are recreated from
--    their deployed text. ONLY the school_name comparison changed: a school
--    counts as modified when the transaction-local setting
--    peso.school_system_update is not '1' AND the normalised school name
--    (public.school_name_norm) differs. Case/punctuation-only edits by the
--    jobseeker no longer count, and a system correction made through the RPCs
--    below never sends a verified jobseeker back to the re-verification queue.
-- 2. trg_jobseeker_profiles_school_link - keeps jobseeker_profiles.school_id
--                                   consistent with school_name (clears a link whose
--                                   school does not match the typed name).
--    school_relink_profiles       - internal; sets the bypass flag only around
--                                   its own profile UPDATE and resets it right after,
--                                   and only for profiles whose text matched the school.
-- 3. school_apply_verification    - AI verifier (service_role only).
-- 4. admin_list_schools / admin_review_school / admin_add_school
--                                 - PESO admins with manage_schools.
--
-- Schools rows are never deleted: merge and reject mark the row 'rejected'.
--
-- Idempotent - safe to re-run.
-- ============================================================

-- 1a. Trigger function: flags a verified jobseeker profile as modified.
CREATE OR REPLACE FUNCTION public.fn_set_jobseeker_reverification_flag()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  is_user_verified boolean;
BEGIN
  SELECT is_verified INTO is_user_verified
  FROM public.users
  WHERE id = NEW.id;

  IF NOT COALESCE(is_user_verified, false) THEN
    RETURN NEW;
  END IF;

  IF public.fn_norm_reverification_text(NEW.first_name) IS DISTINCT FROM public.fn_norm_reverification_text(OLD.first_name)
     OR public.fn_norm_reverification_text(NEW.surname) IS DISTINCT FROM public.fn_norm_reverification_text(OLD.surname)
     OR public.fn_norm_reverification_text(NEW.middle_name) IS DISTINCT FROM public.fn_norm_reverification_text(OLD.middle_name)
     OR coalesce(NEW.vocational_training, '[]'::jsonb)::text IS DISTINCT FROM coalesce(OLD.vocational_training, '[]'::jsonb)::text
     OR public.fn_norm_reverification_text(NEW.highest_education) IS DISTINCT FROM public.fn_norm_reverification_text(OLD.highest_education)
     OR (current_setting('peso.school_system_update', true) IS DISTINCT FROM '1' AND public.school_name_norm(NEW.school_name) IS DISTINCT FROM public.school_name_norm(OLD.school_name))
     OR public.fn_norm_reverification_text(NEW.course_or_field) IS DISTINCT FROM public.fn_norm_reverification_text(OLD.course_or_field)
     OR coalesce(NEW.professional_licenses, '[]'::jsonb)::text IS DISTINCT FROM coalesce(OLD.professional_licenses, '[]'::jsonb)::text
     OR public.fn_norm_reverification_text(NEW.civil_service_eligibility) IS DISTINCT FROM public.fn_norm_reverification_text(OLD.civil_service_eligibility)
     OR coalesce(NEW.work_experiences, '[]'::jsonb)::text IS DISTINCT FROM coalesce(OLD.work_experiences, '[]'::jsonb)::text
  THEN
    NEW.profile_modified_since_verification := true;
  END IF;

  RETURN NEW;
END;
$function$;

-- 1b. Trigger function: guard that re-flags a verified profile when
--     verification-relevant fields change.
CREATE OR REPLACE FUNCTION public.jobseeker_profiles_reverification_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at := now();

  if coalesce(old.profile_modified_since_verification, false) = false
     and (
       coalesce(old.is_verified, false) = true
       or old.jobseeker_status = 'verified'
     )
     and (
       coalesce(new.highest_education, '') is distinct from coalesce(old.highest_education, '')
       or (current_setting('peso.school_system_update', true) is distinct from '1' and public.school_name_norm(new.school_name) is distinct from public.school_name_norm(old.school_name))
       or coalesce(new.course_or_field, '') is distinct from coalesce(old.course_or_field, '')
       or coalesce(new.vocational_training, '[]'::jsonb) is distinct from coalesce(old.vocational_training, '[]'::jsonb)
       or coalesce(new.certifications, '{}'::text[]) is distinct from coalesce(old.certifications, '{}'::text[])
       or coalesce(new.professional_licenses, '[]'::jsonb) is distinct from coalesce(old.professional_licenses, '[]'::jsonb)
       or coalesce(new.civil_service_eligibility, '') is distinct from coalesce(old.civil_service_eligibility, '')
       or new.civil_service_date is distinct from old.civil_service_date
       or coalesce(new.civil_service_cert_path, '') is distinct from coalesce(old.civil_service_cert_path, '')
     ) then
    new.profile_modified_since_verification := true;
  end if;

  return new;
end;
$function$;

-- 2a. Link consistency: school_name is the display copy of the linked school.
--     Unless a system RPC is running (bypass flag), a school_id whose school is
--     missing, rejected, or whose normalised name differs from the profile's
--     school_name is cleared. It never raises (older clients that only write
--     school_name keep working) and never touches
--     profile_modified_since_verification: the two re-verification triggers
--     keep sole responsibility for that. It reads only school_id/school_name and
--     writes only school_id, which neither of those triggers reads or writes, so
--     the firing order of the three BEFORE triggers does not matter.
CREATE OR REPLACE FUNCTION public.jobseeker_profiles_school_link_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('peso.school_system_update', true) IS DISTINCT FROM '1'
     AND NEW.school_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.schools s
       WHERE s.id = NEW.school_id
         AND s.status <> 'rejected'
         AND s.name_norm = public.school_name_norm(NEW.school_name)
     ) THEN
    NEW.school_id := NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.jobseeker_profiles_school_link_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_jobseeker_profiles_school_link ON public.jobseeker_profiles;
CREATE TRIGGER trg_jobseeker_profiles_school_link
  BEFORE INSERT OR UPDATE OF school_id, school_name ON public.jobseeker_profiles
  FOR EACH ROW EXECUTE FUNCTION public.jobseeker_profiles_school_link_guard();

-- 2b. Internal: move profiles linked to p_from over to p_to, copying p_to's
--     name into school_name (p_from = p_to re-syncs after a rename).
--     p_from_norm is the source school's normalised name BEFORE the change:
--     only profiles whose text matched it get the bypassed rename. Any other
--     profile linked to p_from (stale or forged link) just loses the link and
--     keeps its own school_name, without the bypass. The flag is set only
--     around the UPDATE and reset straight after.
DROP FUNCTION IF EXISTS public.school_relink_profiles(uuid, uuid);
CREATE OR REPLACE FUNCTION public.school_relink_profiles(p_from uuid, p_to uuid, p_from_norm text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text;
BEGIN
  SELECT s.name INTO v_name FROM public.schools s WHERE s.id = p_to;

  UPDATE public.jobseeker_profiles jp
     SET school_id = NULL
   WHERE jp.school_id = p_from
     AND public.school_name_norm(jp.school_name) IS DISTINCT FROM p_from_norm;

  PERFORM set_config('peso.school_system_update', '1', true);
  UPDATE public.jobseeker_profiles jp
     SET school_id = p_to,
         school_name = v_name
   WHERE jp.school_id = p_from
     AND (jp.school_id IS DISTINCT FROM p_to OR jp.school_name IS DISTINCT FROM v_name);
  PERFORM set_config('peso.school_system_update', '', true);
END;
$$;

REVOKE ALL ON FUNCTION public.school_relink_profiles(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- 3. AI verifier: approve a pending school under its official name, or merge
--    it into an approved school that already has that name.
--    Returns 'approved', 'merged', or 'unchanged' (row was not pending).
--    Rows involved are locked in id order (FOR UPDATE) so concurrent
--    merges/rejects cannot interleave with the relink.
CREATE OR REPLACE FUNCTION public.school_apply_verification(
  p_school_id     uuid,
  p_official_name text,
  p_evidence      jsonb
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_school public.schools%ROWTYPE;
  v_name   text := btrim(coalesce(p_official_name, ''));
  v_norm   text;
  v_other  public.schools%ROWTYPE;
  v_again  public.schools%ROWTYPE;
BEGIN
  SELECT * INTO v_school FROM public.schools WHERE id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'school_not_found' USING errcode = 'P0002';
  END IF;
  IF v_school.status <> 'pending' THEN
    RETURN 'unchanged';
  END IF;

  IF char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'school_name_too_long' USING errcode = '22023';
  END IF;
  v_norm := public.school_name_norm(v_name);
  IF char_length(v_norm) < 3 THEN
    RAISE EXCEPTION 'school_name_too_short' USING errcode = '22023';
  END IF;

  SELECT * INTO v_other
  FROM public.schools s
  WHERE s.id <> p_school_id
    AND s.name_norm = v_norm AND s.province = v_school.province AND s.city = v_school.city
    AND s.status <> 'rejected';

  -- lock source (and the other row, if any) in id order, then re-check
  PERFORM 1 FROM public.schools
   WHERE id IN (p_school_id, coalesce(v_other.id, p_school_id))
   ORDER BY id FOR UPDATE;

  SELECT * INTO v_school FROM public.schools WHERE id = p_school_id;
  IF v_school.status <> 'pending' THEN
    RETURN 'unchanged';
  END IF;
  SELECT * INTO v_again
  FROM public.schools s
  WHERE s.id <> p_school_id
    AND s.name_norm = v_norm AND s.province = v_school.province AND s.city = v_school.city
    AND s.status <> 'rejected';
  IF v_again.id IS DISTINCT FROM v_other.id OR v_again.status IS DISTINCT FROM v_other.status THEN
    RAISE EXCEPTION 'school_changed_retry: the directory changed during verification' USING errcode = '40001';
  END IF;

  IF v_other.id IS NOT NULL THEN
    IF v_other.status <> 'approved' THEN
      -- another pending row already holds this name: leave both for an admin to merge
      RAISE EXCEPTION 'school_already_exists: another pending school has this name; merge them in the admin review'
        USING errcode = '23505';
    END IF;
    PERFORM public.school_relink_profiles(p_school_id, v_other.id, v_school.name_norm);
    UPDATE public.schools
       SET status = 'rejected', merged_into = v_other.id, updated_at = now()
     WHERE id = p_school_id;
    UPDATE public.schools SET merged_into = v_other.id WHERE merged_into = p_school_id;
    RETURN 'merged';
  END IF;

  BEGIN
    UPDATE public.schools
       SET name = v_name, status = 'approved', source = 'ai_verified',
           evidence = p_evidence, updated_at = now()
     WHERE id = p_school_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'school_already_exists: a school with this name already exists - merge into it instead'
      USING errcode = '23505';
  END;
  PERFORM public.school_relink_profiles(p_school_id, p_school_id, v_school.name_norm);
  RETURN 'approved';
END;
$$;

REVOKE ALL ON FUNCTION public.school_apply_verification(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.school_apply_verification(uuid, text, jsonb) TO service_role;

-- 4. Admin list. LIKE wildcards in the search are escaped; limit is clamped
--    to 1..200 and offset to >= 0.
CREATE OR REPLACE FUNCTION public.admin_list_schools(
  p_status text,
  p_search text,
  p_limit  int DEFAULT 50,
  p_offset int DEFAULT 0
)
RETURNS TABLE (
  id              uuid,
  name            text,
  province        text,
  city            text,
  level           text,
  status          text,
  source          text,
  evidence        jsonb,
  submitted_by    uuid,
  created_at      timestamptz,
  linked_profiles bigint,
  total_count     bigint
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
  v_norm   text;
BEGIN
  IF NOT public.has_admin_permission(auth.uid(), 'manage_schools') THEN
    RAISE EXCEPTION 'insufficient_privilege: manage_schools permission required'
      USING errcode = '42501';
  END IF;

  IF v_search <> '' THEN
    v_pat := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_norm := public.school_name_norm(v_search);
  END IF;

  RETURN QUERY
  SELECT s.id, s.name, s.province, s.city, s.level, s.status, s.source, s.evidence,
         s.submitted_by, s.created_at,
         (SELECT count(*) FROM public.jobseeker_profiles jp WHERE jp.school_id = s.id),
         count(*) OVER ()
  FROM public.schools s
  WHERE (p_status IS NULL OR p_status IN ('', 'all') OR s.status = p_status)
    AND (v_search = ''
         OR s.name ILIKE v_pat
         OR (v_norm <> '' AND s.name_norm LIKE '%' || v_norm || '%')
         OR s.city ILIKE v_pat
         OR s.province ILIKE v_pat)
  ORDER BY s.created_at DESC, s.name
  LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_schools(text, text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_schools(text, text, int, int) TO authenticated, service_role;

-- 5. Admin review: approve | update | merge | reject
--    merge locks source and target in id order, so concurrent merges
--    (A into B and B into A) serialise and the second sees the first's result.
CREATE OR REPLACE FUNCTION public.admin_review_school(
  p_school_id  uuid,
  p_action     text,
  p_name       text DEFAULT NULL,
  p_province   text DEFAULT NULL,
  p_city       text DEFAULT NULL,
  p_level      text DEFAULT NULL,
  p_merge_into uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_uid      uuid := auth.uid();
  v_school   public.schools%ROWTYPE;
  v_target   public.schools%ROWTYPE;
  v_name     text;
  v_province text;
  v_city     text;
  v_level    text;
BEGIN
  IF NOT public.has_admin_permission(v_uid, 'manage_schools') THEN
    RAISE EXCEPTION 'insufficient_privilege: manage_schools permission required'
      USING errcode = '42501';
  END IF;

  IF p_action IS NULL OR p_action NOT IN ('approve', 'update', 'merge', 'reject') THEN
    RAISE EXCEPTION 'invalid_action: %', coalesce(p_action, 'null') USING errcode = '22023';
  END IF;

  IF p_action = 'merge' AND p_merge_into IS NOT NULL THEN
    PERFORM 1 FROM public.schools WHERE id IN (p_school_id, p_merge_into) ORDER BY id FOR UPDATE;
  ELSE
    PERFORM 1 FROM public.schools WHERE id = p_school_id FOR UPDATE;
  END IF;
  SELECT * INTO v_school FROM public.schools WHERE id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'school_not_found' USING errcode = 'P0002';
  END IF;

  IF p_action IN ('approve', 'update') THEN
    IF v_school.status = 'rejected' THEN
      IF p_action = 'update' THEN
        RAISE EXCEPTION 'school_rejected: a rejected school cannot be edited' USING errcode = '22023';
      ELSIF v_school.merged_into IS NOT NULL THEN
        RAISE EXCEPTION 'school_was_merged: this school was merged into another; it cannot be approved again' USING errcode = '22023';
      END IF;
    END IF;

    v_name     := coalesce(nullif(btrim(coalesce(p_name, '')), ''), v_school.name);
    v_province := coalesce(nullif(btrim(coalesce(p_province, '')), ''), v_school.province);
    v_city     := coalesce(nullif(btrim(coalesce(p_city, '')), ''), v_school.city);
    v_level    := coalesce(nullif(btrim(coalesce(p_level, '')), ''), v_school.level);

    IF char_length(v_name) > 200 THEN
      RAISE EXCEPTION 'school_name_too_long' USING errcode = '22023';
    END IF;
    IF char_length(public.school_name_norm(v_name)) < 3 THEN
      RAISE EXCEPTION 'school_name_too_short' USING errcode = '22023';
    END IF;

    BEGIN
      UPDATE public.schools
         SET name = v_name, province = v_province, city = v_city, level = v_level,
             status = CASE WHEN p_action = 'approve' THEN 'approved' ELSE status END,
             source = CASE WHEN p_action = 'approve' AND source NOT IN ('ai_verified', 'seed')
                           THEN 'admin' ELSE source END,
             reviewed_by = v_uid, updated_at = now()
       WHERE id = p_school_id;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'school_already_exists: a school with this name already exists in % - merge into it instead', v_city
        USING errcode = '23505';
    END;

    IF v_name IS DISTINCT FROM v_school.name THEN
      PERFORM public.school_relink_profiles(p_school_id, p_school_id, v_school.name_norm);
    END IF;

  ELSIF p_action = 'merge' THEN
    IF p_merge_into IS NULL THEN
      RAISE EXCEPTION 'merge_target_required' USING errcode = '22023';
    END IF;
    IF p_merge_into = p_school_id THEN
      RAISE EXCEPTION 'cannot_merge_into_self' USING errcode = '22023';
    END IF;
    IF v_school.status = 'rejected' THEN
      RAISE EXCEPTION 'school_rejected: a rejected school cannot be merged' USING errcode = '22023';
    END IF;
    SELECT * INTO v_target FROM public.schools WHERE id = p_merge_into;
    IF NOT FOUND OR v_target.status <> 'approved' THEN
      RAISE EXCEPTION 'merge_target_not_approved' USING errcode = '22023';
    END IF;

    PERFORM public.school_relink_profiles(p_school_id, p_merge_into, v_school.name_norm);
    UPDATE public.schools
       SET status = 'rejected', merged_into = p_merge_into,
           reviewed_by = v_uid, updated_at = now()
     WHERE id = p_school_id;
    -- schools already merged into this one now point at the final target
    UPDATE public.schools SET merged_into = p_merge_into WHERE merged_into = p_school_id;

  ELSE -- reject: profiles keep their typed school_name, only the link is cleared
    IF v_school.status = 'rejected' THEN
      RAISE EXCEPTION 'school_already_rejected' USING errcode = '22023';
    END IF;
    UPDATE public.jobseeker_profiles SET school_id = NULL WHERE school_id = p_school_id;
    UPDATE public.schools
       SET status = 'rejected', reviewed_by = v_uid, updated_at = now()
     WHERE id = p_school_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_school(uuid, text, text, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_school(uuid, text, text, text, text, text, uuid) TO authenticated, service_role;

-- 6. Admin add: an approved school straight into the directory
CREATE OR REPLACE FUNCTION public.admin_add_school(
  p_name     text,
  p_province text,
  p_city     text,
  p_level    text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_name     text := btrim(coalesce(p_name, ''));
  v_province text := btrim(coalesce(p_province, ''));
  v_city     text := btrim(coalesce(p_city, ''));
  v_id       uuid;
BEGIN
  IF NOT public.has_admin_permission(v_uid, 'manage_schools') THEN
    RAISE EXCEPTION 'insufficient_privilege: manage_schools permission required'
      USING errcode = '42501';
  END IF;

  IF char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'school_name_too_long' USING errcode = '22023';
  END IF;
  IF v_province = '' OR v_city = '' THEN
    RAISE EXCEPTION 'school_location_required' USING errcode = '22023';
  END IF;
  IF char_length(public.school_name_norm(v_name)) < 3 THEN
    RAISE EXCEPTION 'school_name_too_short' USING errcode = '22023';
  END IF;

  BEGIN
    INSERT INTO public.schools (name, province, city, level, status, source, reviewed_by)
    VALUES (v_name, v_province, v_city, nullif(btrim(coalesce(p_level, '')), ''), 'approved', 'admin', v_uid)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'school_already_exists: a school with this name already exists in % - merge into it instead', v_city
      USING errcode = '23505';
  END;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_add_school(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_add_school(text, text, text, text) TO authenticated, service_role;
