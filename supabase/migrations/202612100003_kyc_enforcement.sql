-- ============================================================
-- KYC enforcement.
--
--  1. Profile status 'expired' is allowed (jobseeker_status / employer_status).
--     The client and the old annual reset already use it; the CHECKs did not.
--  2. public.is_identity_verified(uid) + RLS: only identity-verified employers
--     may insert job_postings, only identity-verified users applications.
--     Homeowners (kyc_status 'exempt') never count as identity-verified.
--     The migration stops (kyc_insert_policy_conflict) if any OTHER permissive
--     INSERT/ALL policy exists on job_postings or applications: it would let
--     unverified users post or apply despite the two policies here.
--  3. Name change: trg_kyc_name_change (AFTER UPDATE on jobseeker_profiles,
--     employer_profiles and users). A real change of a name field
--     (kyc_name_norm, the SQL twin of normalizePersonName) sends a
--     verified/legacy user back to KYC. users.name / first_name / middle_name /
--     surname count only when the new value is not one the profile holds.
--     3b. job_postings.employer_name and applications.applicant_name are set
--     server-side from the owner's profile (client values are ignored).
--  4. Credential edits: jobseeker_profiles_reverification_guard also resets
--     credentials_status to 'unreviewed'.
--  5. Stale 'processing' attempts (claimed more than 15 minutes ago) are closed
--     as error/stale_processing by kyc_start_submission and kyc_claim_submission,
--     and users.kyc_status is restored, so a hung check never locks a user out.
--  6. Renewal: reset_expired_verifications() = reset_expired_verifications_at(now()),
--     safe to run daily:
--       (a) verified + ID expired                  -> required
--       (b) legacy (verified without KYC) after Jan 31 of the year after
--           verified_for_year (Manila)             -> required, profile expired
--       (c) verified + valid ID + last year's year -> rolled forward
--  7. admin_process_reverification: per-role reverify_* permission; revoke also
--     sets kyc_status 'required'; approve (jobseeker) also verifies credentials.
--  8. Legacy marking (one-time, kyc__mark_legacy): verified jobseekers/employers
--     -> 'legacy' (access until Jan 31 after their verified year), verified
--     homeowners -> 'exempt', verified jobseekers' credentials -> 'verified'.
--
-- Verification columns are written only between kyc_system_begin() and
-- kyc_system_end(), immediately around the function's own UPDATEs, with values
-- the function computes itself (never values a client chose).
--
-- Idempotent - safe to re-run.
-- ============================================================

-- 0. Insert-policy pre-check (runs first, so nothing is applied on failure).
-- Permissive policies are OR-ed: any other INSERT/ALL policy on these tables
-- would void the identity check below. Internal; raises instead of guessing
-- which policy to drop (the deploy checklist in supabase/migrations/README.md
-- has the matching query).
CREATE OR REPLACE FUNCTION public.kyc__assert_insert_policies()
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_list text;
BEGIN
  SELECT string_agg(format('%s: "%s" (%s)', p.tablename, p.policyname, p.cmd), '; ' ORDER BY p.tablename, p.policyname)
    INTO v_list
    FROM pg_policies p
   WHERE p.schemaname = 'public'
     AND p.tablename IN ('job_postings', 'applications')
     AND p.cmd IN ('INSERT', 'ALL')
     AND p.permissive = 'PERMISSIVE'
     AND (p.tablename, p.policyname) NOT IN (
           ('job_postings', 'Employers can insert their own job postings'),
           ('applications', 'Applicants can insert their own applications'));
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'kyc_insert_policy_conflict: %', v_list
      USING errcode = '42P17',
            hint = 'Drop or narrow these policies (they bypass the KYC check), then run this file again.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc__assert_insert_policies() FROM PUBLIC, anon, authenticated, service_role;

SELECT public.kyc__assert_insert_policies();

-- 1. 'expired' profile status -----------------------------------------------
ALTER TABLE public.jobseeker_profiles DROP CONSTRAINT IF EXISTS jobseeker_status_check;
ALTER TABLE public.jobseeker_profiles ADD CONSTRAINT jobseeker_status_check
  CHECK (jobseeker_status IN ('pending', 'verified', 'rejected', 'expired'));
ALTER TABLE public.employer_profiles DROP CONSTRAINT IF EXISTS employer_status_check;
ALTER TABLE public.employer_profiles ADD CONSTRAINT employer_status_check
  CHECK (employer_status IN ('pending', 'approved', 'rejected', 'expired'));

-- when the checker claimed an attempt (stale detection)
ALTER TABLE public.kyc_submissions ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

-- 2. Identity-verified + RLS --------------------------------------------------
-- A jobseeker or employer whose verification has not lapsed. Homeowners are
-- exempt from KYC and are never identity-verified.
CREATE OR REPLACE FUNCTION public.is_identity_verified(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT u.is_verified
           AND (u.verification_expires_at IS NULL OR u.verification_expires_at > now())
           AND u.kyc_status <> 'exempt'
           AND (u.role = 'employer' OR (u.role = 'user' AND u.subtype = 'jobseeker'))
      FROM public.users u
     WHERE u.id = p_uid), false)
$$;

REVOKE ALL ON FUNCTION public.is_identity_verified(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_identity_verified(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Employers can insert their own job postings" ON public.job_postings;
CREATE POLICY "Employers can insert their own job postings"
ON public.job_postings FOR INSERT
TO authenticated
WITH CHECK (employer_id = auth.uid() AND public.is_identity_verified(auth.uid()));

DROP POLICY IF EXISTS "Applicants can insert their own applications" ON public.applications;
CREATE POLICY "Applicants can insert their own applications"
ON public.applications FOR INSERT
TO authenticated
WITH CHECK (user_id = auth.uid() AND public.is_identity_verified(auth.uid()));

-- 3. Name change -> re-KYC ---------------------------------------------------
-- Mirrors normalizePersonName (supabase/functions/_shared/kycDecision.ts):
-- strip accents, lower case, non-alphanumerics -> space, collapse spaces,
-- drop the suffix tokens jr / sr / ii / iii / iv.
CREATE OR REPLACE FUNCTION public.kyc_name_norm(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_catalog
AS $$
  SELECT coalesce(string_agg(x.t, ' ' ORDER BY x.n), '')
    FROM regexp_split_to_table(
           btrim(regexp_replace(
             regexp_replace(
               lower(regexp_replace(normalize(coalesce(p_name, ''), NFD), '[̀-ͯ]', '', 'g')),
               '[^a-z0-9[:space:]]', ' ', 'g'),
             '[[:space:]]+', ' ', 'g')),
           ' ') WITH ORDINALITY AS x(t, n)
   WHERE x.t <> '' AND x.t NOT IN ('jr', 'sr', 'ii', 'iii', 'iv')
$$;

-- Internal: what a real name change of user p_uid does, whichever table it
-- was made in (p_source: 'jobseeker_profiles', 'employer_profiles', 'users').
CREATE OR REPLACE FUNCTION public.kyc__name_change_effects(p_uid uuid, p_source text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user      public.users%ROWTYPE;
  v_same_role boolean;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = p_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Any real name change voids a check in flight: it compared the ID to the
  -- names read at claim time. Close it so kyc_apply_decision can no longer
  -- approve it (kyc_not_processing). needs_review rows stay open: the admin
  -- queue shows the live profile names.
  UPDATE public.kyc_submissions s
     SET status       = 'error',
         reason_code  = 'name_changed',
         user_message = 'Your name changed while we were checking your documents. Please verify again.',
         decided_at   = now()
   WHERE s.user_id = p_uid AND s.status = 'processing';
  IF FOUND AND v_user.kyc_status = 'processing'
     AND NOT EXISTS (SELECT 1 FROM public.kyc_submissions s
                      WHERE s.user_id = p_uid AND s.status = 'processing') THEN
    -- back to the status before the claim (the closed row's prior); the
    -- verified/legacy branch below overrides it with 'required'
    PERFORM public.kyc_system_begin();
    UPDATE public.users
       SET kyc_status = public.kyc__last_decided_status(p_uid, NULL),
           updated_at = now()
     WHERE id = p_uid AND kyc_status = 'processing';
    PERFORM public.kyc_system_end();
    SELECT * INTO v_user FROM public.users WHERE id = p_uid;
  END IF;

  -- only someone whose identity is (or still counts as) verified
  IF v_user.kyc_status = 'exempt'
     OR NOT (v_user.kyc_status IN ('verified', 'legacy') OR coalesce(v_user.is_verified, false)) THEN
    RETURN;
  END IF;

  -- the name edited is one the account currently uses (users names always are)
  v_same_role := (p_source IN ('jobseeker_profiles', 'users') AND v_user.role = 'user' AND v_user.subtype = 'jobseeker')
              OR (p_source IN ('employer_profiles', 'users') AND v_user.role = 'employer');

  PERFORM public.kyc_system_begin();
  UPDATE public.users
     SET kyc_status  = 'required',
         is_verified = CASE WHEN v_same_role THEN false ELSE is_verified END,
         updated_at  = now()
   WHERE id = p_uid;
  IF v_same_role THEN
    IF v_user.role = 'user' THEN
      UPDATE public.jobseeker_profiles
         SET is_verified = false, jobseeker_status = 'pending', updated_at = now()
       WHERE id = p_uid;
    ELSE
      UPDATE public.employer_profiles
         SET is_verified = false, employer_status = 'pending', updated_at = now()
       WHERE id = p_uid;
    END IF;
  END IF;
  PERFORM public.kyc_system_end();

  -- an attempt still in flight must not restore the old status afterwards
  UPDATE public.kyc_submissions
     SET prior_kyc_status = 'required'
   WHERE user_id = p_uid AND status IN ('processing', 'needs_review');

  INSERT INTO public.notifications (user_id, type, title, message, data)
  VALUES (p_uid, 'kyc_status', 'Identity verification required',
          'You changed your name, so please verify your identity again.',
          jsonb_build_object('outcome', 'required', 'reason', 'name_changed'));
END;
$$;

REVOKE ALL ON FUNCTION public.kyc__name_change_effects(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- Profile tables: any real change of a watched name field.
CREATE OR REPLACE FUNCTION public.kyc_name_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new     jsonb := to_jsonb(NEW);
  v_old     jsonb := to_jsonb(OLD);
  v_cols    text[];
  c         text;
  v_changed boolean := false;
BEGIN
  v_cols := CASE TG_TABLE_NAME
              WHEN 'jobseeker_profiles' THEN ARRAY['first_name', 'middle_name', 'surname']
              ELSE ARRAY['company_name', 'owner_name', 'representative_name']
            END;
  FOREACH c IN ARRAY v_cols LOOP
    IF public.kyc_name_norm(v_new ->> c) IS DISTINCT FROM public.kyc_name_norm(v_old ->> c) THEN
      v_changed := true;
    END IF;
  END LOOP;
  IF v_changed THEN
    PERFORM public.kyc__name_change_effects(NEW.id, TG_TABLE_NAME);
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_name_change() FROM PUBLIC, anon, authenticated, service_role;

-- users.name / first_name / middle_name / surname are client-writable and
-- shown to other users (messages, applicant lists), so they are watched too.
-- The client rewrites them on every profile save (EmployerProfileEdit sets
-- name = company_name; JobseekerProfileEdit sets name = first middle surname
-- and the split columns), and older rows may hold another spelling. A new
-- value therefore counts as a change only when it differs (normalised) from
-- the old value AND from the names the verified profile itself holds:
--   users.name     employer : company_name, owner_name, representative_name
--                  jobseeker: "first middle surname", "first m surname",
--                             "first surname"
--   users.<split>  jobseeker: the same column of jobseeker_profiles
--                  employer : any change counts
-- Renaming through the profile edit page writes users first, while the
-- profile still holds the old names, so a real rename is caught here; the
-- profile trigger then finds the user already unverified and does nothing.
CREATE OR REPLACE FUNCTION public.kyc_users_name_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed text[] := ARRAY[]::text[];
  v_jp      public.jobseeker_profiles%ROWTYPE;
  v_ep      public.employer_profiles%ROWTYPE;
  v_new     jsonb := to_jsonb(NEW);
  v_old     jsonb := to_jsonb(OLD);
  c         text;
  v_norm    text;
  v_changed boolean := false;
BEGIN
  IF NOT (NEW.role = 'employer' OR (NEW.role = 'user' AND NEW.subtype = 'jobseeker')) THEN
    RETURN NULL;
  END IF;

  IF NEW.role = 'employer' THEN
    SELECT * INTO v_ep FROM public.employer_profiles WHERE id = NEW.id;
    v_allowed := ARRAY[public.kyc_name_norm(v_ep.company_name),
                       public.kyc_name_norm(v_ep.owner_name),
                       public.kyc_name_norm(v_ep.representative_name)];
  ELSE
    SELECT * INTO v_jp FROM public.jobseeker_profiles WHERE id = NEW.id;
    v_allowed := ARRAY[
      public.kyc_name_norm(concat_ws(' ', v_jp.first_name, v_jp.middle_name, v_jp.surname)),
      public.kyc_name_norm(concat_ws(' ', v_jp.first_name, left(btrim(coalesce(v_jp.middle_name, '')), 1), v_jp.surname)),
      public.kyc_name_norm(concat_ws(' ', v_jp.first_name, v_jp.surname))];
  END IF;
  v_allowed := array_remove(v_allowed, '');

  -- display name (clearing it claims no name, so it does not count)
  v_norm := public.kyc_name_norm(NEW.name);
  IF v_norm IS DISTINCT FROM public.kyc_name_norm(OLD.name)
     AND v_norm <> ''
     AND NOT (v_norm = ANY (v_allowed)) THEN
    v_changed := true;
  END IF;
  -- split name columns
  FOREACH c IN ARRAY ARRAY['first_name', 'middle_name', 'surname'] LOOP
    v_norm := public.kyc_name_norm(v_new ->> c);
    CONTINUE WHEN v_norm IS NOT DISTINCT FROM public.kyc_name_norm(v_old ->> c);
    CONTINUE WHEN NEW.role = 'user' AND v_norm = public.kyc_name_norm(to_jsonb(v_jp) ->> c);
    v_changed := true;
  END LOOP;

  IF v_changed THEN
    PERFORM public.kyc__name_change_effects(NEW.id, 'users');
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_users_name_change() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_kyc_name_change ON public.jobseeker_profiles;
CREATE TRIGGER trg_kyc_name_change
  AFTER UPDATE OF first_name, middle_name, surname ON public.jobseeker_profiles
  FOR EACH ROW EXECUTE FUNCTION public.kyc_name_change();

DROP TRIGGER IF EXISTS trg_kyc_name_change ON public.employer_profiles;
CREATE TRIGGER trg_kyc_name_change
  AFTER UPDATE OF company_name, owner_name, representative_name ON public.employer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.kyc_name_change();

DROP TRIGGER IF EXISTS trg_kyc_name_change ON public.users;
CREATE TRIGGER trg_kyc_name_change
  AFTER UPDATE OF name, first_name, middle_name, surname ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.kyc_users_name_change();

-- 3b. Names other users see on jobs and applications -----------------------
-- job_postings.employer_name and applications.applicant_name were taken from
-- the client. They are now always set here from the owner's profile, so a
-- client value (insert or update) is ignored:
--   employer_name  = employer_profiles.company_name, else users.name, else 'Unknown'
--   applicant_name = jobseeker_profiles "first middle surname", else users.name, else 'Unknown'
CREATE OR REPLACE FUNCTION public.kyc_job_postings_employer_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.employer_name := coalesce(
    (SELECT nullif(btrim(ep.company_name), '') FROM public.employer_profiles ep WHERE ep.id = NEW.employer_id),
    (SELECT nullif(btrim(u.name), '') FROM public.users u WHERE u.id = NEW.employer_id),
    'Unknown');
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_job_postings_employer_name() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_kyc_job_postings_employer_name ON public.job_postings;
CREATE TRIGGER trg_kyc_job_postings_employer_name
  BEFORE INSERT OR UPDATE OF employer_name, employer_id ON public.job_postings
  FOR EACH ROW EXECUTE FUNCTION public.kyc_job_postings_employer_name();

CREATE OR REPLACE FUNCTION public.kyc_applications_applicant_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.applicant_name := coalesce(
    (SELECT nullif(btrim(concat_ws(' ', nullif(btrim(jp.first_name), ''), nullif(btrim(jp.middle_name), ''),
                                        nullif(btrim(jp.surname), ''))), '')
       FROM public.jobseeker_profiles jp WHERE jp.id = NEW.user_id),
    (SELECT nullif(btrim(u.name), '') FROM public.users u WHERE u.id = NEW.user_id),
    'Unknown');
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_applications_applicant_name() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_kyc_applications_applicant_name ON public.applications;
CREATE TRIGGER trg_kyc_applications_applicant_name
  BEFORE INSERT OR UPDATE OF applicant_name, user_id ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.kyc_applications_applicant_name();

-- 4. Credential edits -> credentials unreviewed --------------------------------
-- From 202612090004 (1b). Added: any credential edit sends a reviewed
-- (verified / rejected) credential set back to 'unreviewed'. The verification
-- guard always allows that downgrade.
CREATE OR REPLACE FUNCTION public.jobseeker_profiles_reverification_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  v_cred_changed boolean;
begin
  new.updated_at := now();

  v_cred_changed :=
       coalesce(new.highest_education, '') is distinct from coalesce(old.highest_education, '')
    or (current_setting('peso.school_system_update', true) is distinct from '1' and public.school_name_norm(new.school_name) is distinct from public.school_name_norm(old.school_name))
    or coalesce(new.course_or_field, '') is distinct from coalesce(old.course_or_field, '')
    or coalesce(new.vocational_training, '[]'::jsonb) is distinct from coalesce(old.vocational_training, '[]'::jsonb)
    or coalesce(new.certifications, '{}'::text[]) is distinct from coalesce(old.certifications, '{}'::text[])
    or coalesce(new.professional_licenses, '[]'::jsonb) is distinct from coalesce(old.professional_licenses, '[]'::jsonb)
    or coalesce(new.civil_service_eligibility, '') is distinct from coalesce(old.civil_service_eligibility, '')
    or new.civil_service_date is distinct from old.civil_service_date
    or coalesce(new.civil_service_cert_path, '') is distinct from coalesce(old.civil_service_cert_path, '');

  if coalesce(old.profile_modified_since_verification, false) = false
     and (
       coalesce(old.is_verified, false) = true
       or old.jobseeker_status = 'verified'
     )
     and v_cred_changed then
    new.profile_modified_since_verification := true;
  end if;

  if v_cred_changed and new.credentials_status is distinct from 'unreviewed' then
    new.credentials_status := 'unreviewed';
  end if;

  return new;
end;
$function$;

-- 5. Stale processing ---------------------------------------------------------
-- Internal: closes the user's attempts that have been 'processing' for more
-- than 15 minutes (claimed_at, or created_at for rows claimed before that
-- column existed) and, if nothing else is in flight, restores users.kyc_status
-- from the last decided attempt (for a closed row: its prior_kyc_status).
CREATE OR REPLACE FUNCTION public.kyc__reclaim_stale(p_user_id uuid)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n int;
BEGIN
  -- serialise with other starts / claims / decisions of the same user
  PERFORM 1 FROM public.users WHERE id = p_user_id FOR UPDATE;

  UPDATE public.kyc_submissions s
     SET status       = 'error',
         reason_code  = 'stale_processing',
         user_message = 'Checking your documents took too long. Please try again.',
         decided_at   = now()
   WHERE s.user_id = p_user_id
     AND s.status = 'processing'
     AND coalesce(s.claimed_at, s.created_at) < now() - interval '15 minutes';
  GET DIAGNOSTICS v_n = ROW_COUNT;

  IF v_n > 0 AND NOT EXISTS (SELECT 1 FROM public.kyc_submissions s
                              WHERE s.user_id = p_user_id AND s.status = 'processing') THEN
    PERFORM public.kyc_system_begin();
    UPDATE public.users
       SET kyc_status = public.kyc__last_decided_status(p_user_id, NULL),
           updated_at = now()
     WHERE id = p_user_id AND kyc_status = 'processing';
    PERFORM public.kyc_system_end();
  END IF;
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc__reclaim_stale(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- kyc_start_submission: body from 202612100002, plus the stale reclaim.
CREATE OR REPLACE FUNCTION public.kyc_start_submission(
  p_role              text,
  p_id_type           text,
  p_business_doc_type text DEFAULT NULL
)
RETURNS TABLE (submission_id uuid, pose_challenge text, challenge_expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_uid   uuid := auth.uid();
  v_user  public.users%ROWTYPE;
  v_role  text;
  v_poses text[] := ARRAY[
    'Hold your ID beside your face and raise two fingers.',
    'Hold your ID under your chin and smile.',
    'Hold your ID beside your face and give a thumbs up.',
    'Hold your ID beside your face and touch your ear with your other hand.',
    'Hold your ID beside your face and tilt your head to the left.',
    'Hold your ID beside your face and tilt your head to the right.',
    'Hold your ID beside your face and close one eye.',
    'Hold your ID beside your face and raise three fingers.'
  ];
  v_pose  text;
  v_exp   timestamptz := now() + interval '10 minutes';
  v_id    uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING errcode = '42501';
  END IF;

  -- a check that hung must never lock the user out (also locks the user row)
  PERFORM public.kyc__reclaim_stale(v_uid);

  -- one start at a time per user
  SELECT * INTO v_user FROM public.users WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kyc_role_mismatch: no user record' USING errcode = '42501';
  END IF;

  v_role := CASE
    WHEN v_user.role = 'user' AND v_user.subtype = 'jobseeker' THEN 'jobseeker'
    WHEN v_user.role = 'employer' THEN 'employer'
  END;
  IF v_role IS NULL OR p_role IS DISTINCT FROM v_role THEN
    RAISE EXCEPTION 'kyc_role_mismatch: % cannot start % verification',
      coalesce(v_role, 'this account'), coalesce(p_role, 'null') USING errcode = '42501';
  END IF;

  IF p_id_type IS NULL OR p_id_type NOT IN ('philsys', 'drivers_license', 'passport', 'umid', 'sss', 'prc',
                                            'postal', 'voters', 'philhealth', 'tin', 'senior_citizen', 'pwd') THEN
    RAISE EXCEPTION 'kyc_invalid_id_type: %', coalesce(p_id_type, 'null') USING errcode = '22023';
  END IF;
  IF v_role = 'employer' THEN
    IF nullif(btrim(coalesce(p_business_doc_type, '')), '') IS NULL THEN
      RAISE EXCEPTION 'kyc_business_doc_required' USING errcode = '22023';
    END IF;
    IF p_business_doc_type NOT IN ('dti', 'sec', 'mayors_permit', 'bir_2303') THEN
      RAISE EXCEPTION 'kyc_invalid_business_doc_type: %', p_business_doc_type USING errcode = '22023';
    END IF;
  ELSIF p_business_doc_type IS NOT NULL THEN
    RAISE EXCEPTION 'kyc_invalid_business_doc_type: jobseekers do not submit business documents'
      USING errcode = '22023';
  END IF;

  IF v_user.kyc_status = 'verified' THEN
    RAISE EXCEPTION 'kyc_already_verified' USING errcode = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.kyc_submissions s
              WHERE s.user_id = v_uid AND s.status = 'needs_review') THEN
    RAISE EXCEPTION 'kyc_under_review' USING errcode = 'P0001';
  END IF;
  -- one attempt at a time: refuse while one is being checked or still open
  IF EXISTS (SELECT 1 FROM public.kyc_submissions s
              WHERE s.user_id = v_uid
                AND (s.status = 'processing'
                     OR (s.status = 'awaiting_upload' AND s.challenge_expires_at > now()))) THEN
    RAISE EXCEPTION 'kyc_in_progress' USING errcode = 'P0001';
  END IF;
  -- abandoned attempts (expired challenge) still count towards the limit
  IF (SELECT count(*) FROM public.kyc_submissions s
       WHERE s.user_id = v_uid
         AND (s.status <> 'error' OR s.reason_code = 'challenge_expired')
         AND s.created_at > now() - interval '24 hours') >= 3 THEN
    RAISE EXCEPTION 'kyc_rate_limited' USING errcode = 'P0001';
  END IF;

  -- close abandoned attempts so they can never be claimed later
  UPDATE public.kyc_submissions s
     SET status = 'error', reason_code = 'challenge_expired',
         user_message = 'This attempt expired before it was submitted.', decided_at = now()
   WHERE s.user_id = v_uid AND s.status = 'awaiting_upload' AND s.challenge_expires_at <= now();

  v_pose := v_poses[1 + floor(random() * array_length(v_poses, 1))::int];

  INSERT INTO public.kyc_submissions (user_id, role, id_type, business_doc_type, pose_challenge, challenge_expires_at)
  VALUES (v_uid, v_role, p_id_type, CASE WHEN v_role = 'employer' THEN p_business_doc_type END, v_pose, v_exp)
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, v_pose, v_exp;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_start_submission(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kyc_start_submission(text, text, text) TO authenticated;

-- kyc_claim_submission: body from 202612100002, plus the stale reclaim and claimed_at.
CREATE OR REPLACE FUNCTION public.kyc_claim_submission(p_submission_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_prior   text;
BEGIN
  SELECT s.user_id INTO v_user_id FROM public.kyc_submissions s
   WHERE s.id = p_submission_id AND s.status = 'awaiting_upload';
  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;

  -- a check that hung must never block the next one (also locks the user row)
  PERFORM public.kyc__reclaim_stale(v_user_id);

  -- serialise with other claims/decisions of the same user
  SELECT u.kyc_status INTO v_prior FROM public.users u WHERE u.id = v_user_id FOR UPDATE;

  -- never two attempts in flight for one user
  IF EXISTS (SELECT 1 FROM public.kyc_submissions s
              WHERE s.user_id = v_user_id AND s.status = 'processing' AND s.id <> p_submission_id) THEN
    RETURN false;
  END IF;

  -- prior_kyc_status is never 'processing': fall back to the last decided state
  IF v_prior IS NULL OR v_prior = 'processing' THEN
    v_prior := public.kyc__last_decided_status(v_user_id, p_submission_id);
  END IF;

  UPDATE public.kyc_submissions s
     SET status = 'processing', prior_kyc_status = v_prior, claimed_at = now()
   WHERE s.id = p_submission_id AND s.status = 'awaiting_upload';
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM public.kyc_system_begin();
  UPDATE public.users SET kyc_status = 'processing', updated_at = now() WHERE id = v_user_id;
  PERFORM public.kyc_system_end();
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_claim_submission(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kyc_claim_submission(uuid) TO service_role;

-- 6. Renewal ------------------------------------------------------------------
-- reset_expired_verifications_at(p_now): the renewal rules at a given moment
-- (Asia/Manila calendar). Internal - only the no-argument wrapper below is
-- callable, and only by the service role, so no caller can pick the time.
-- Returns the number of users whose verification was removed.
CREATE OR REPLACE FUNCTION public.reset_expired_verifications_at(p_now timestamptz)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date        := (p_now AT TIME ZONE 'Asia/Manila')::date;
  v_year  int         := extract(year FROM p_now AT TIME ZONE 'Asia/Manila')::int;
  v_next  timestamptz := make_timestamptz(v_year + 1, 1, 1, 0, 0, 0, 'Asia/Manila');
  v_ids   uuid[];
  v_count int := 0;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'p_now is required' USING errcode = '22004';
  END IF;

  PERFORM public.kyc_system_begin();

  -- (a) KYC-verified, ID expired -> KYC required
  WITH t AS (
    UPDATE public.users u
       SET is_verified             = false,
           kyc_status              = 'required',
           verification_expired_at = CASE WHEN u.is_verified THEN p_now ELSE u.verification_expired_at END,
           updated_at              = now()
     WHERE u.kyc_status = 'verified'
       AND u.kyc_id_expires_on < v_today
       AND (u.role = 'employer' OR (u.role = 'user' AND u.subtype = 'jobseeker'))
    RETURNING u.id
  )
  SELECT coalesce(array_agg(id), '{}') INTO v_ids FROM t;

  UPDATE public.jobseeker_profiles
     SET is_verified = false, jobseeker_status = 'expired', verification_expired_at = p_now, updated_at = now()
   WHERE id = ANY (v_ids) AND (is_verified OR jobseeker_status = 'verified');
  UPDATE public.employer_profiles
     SET is_verified = false, employer_status = 'expired', verification_expired_at = p_now, updated_at = now()
   WHERE id = ANY (v_ids) AND (is_verified OR employer_status = 'approved');
  v_count := v_count + cardinality(v_ids);

  -- (b) verified without KYC (legacy, incl. legacy users later rejected or
  --     re-checking): access ends when Feb 1 (Manila) of the year after
  --     verified_for_year begins. No year on record counts as last year.
  WITH t AS (
    UPDATE public.users u
       SET is_verified             = false,
           kyc_status              = 'required',
           verification_expired_at = p_now,
           updated_at              = now()
     WHERE u.is_verified
       AND u.kyc_verified_at IS NULL
       AND u.kyc_status <> 'exempt'
       AND (u.role = 'employer' OR (u.role = 'user' AND u.subtype = 'jobseeker'))
       AND p_now >= make_timestamptz(coalesce(u.verified_for_year, v_year - 1) + 1, 2, 1, 0, 0, 0, 'Asia/Manila')
    RETURNING u.id
  )
  SELECT coalesce(array_agg(id), '{}') INTO v_ids FROM t;

  UPDATE public.jobseeker_profiles
     SET is_verified = false, jobseeker_status = 'expired', verification_expired_at = p_now, updated_at = now()
   WHERE id = ANY (v_ids) AND (is_verified OR jobseeker_status = 'verified');
  UPDATE public.employer_profiles
     SET is_verified = false, employer_status = 'expired', verification_expired_at = p_now, updated_at = now()
   WHERE id = ANY (v_ids) AND (is_verified OR employer_status = 'approved');
  -- an attempt in flight must not restore 'legacy' afterwards
  UPDATE public.kyc_submissions
     SET prior_kyc_status = 'required'
   WHERE user_id = ANY (v_ids) AND status IN ('processing', 'needs_review');
  v_count := v_count + cardinality(v_ids);

  --     ...and until then their access runs to that deadline
  WITH t AS (
    UPDATE public.users u
       SET verification_expires_at = make_timestamptz(coalesce(u.verified_for_year, v_year - 1) + 1, 2, 1, 0, 0, 0, 'Asia/Manila'),
           updated_at              = now()
     WHERE u.is_verified
       AND u.kyc_verified_at IS NULL
       AND u.kyc_status <> 'exempt'
       AND (u.role = 'employer' OR (u.role = 'user' AND u.subtype = 'jobseeker'))
       AND u.verification_expires_at IS DISTINCT FROM
           make_timestamptz(coalesce(u.verified_for_year, v_year - 1) + 1, 2, 1, 0, 0, 0, 'Asia/Manila')
    RETURNING u.id, u.verification_expires_at
  ),
  j AS (
    UPDATE public.jobseeker_profiles p
       SET verification_expires_at = t.verification_expires_at
      FROM t WHERE p.id = t.id
    RETURNING 1
  )
  UPDATE public.employer_profiles e
     SET verification_expires_at = t.verification_expires_at
    FROM t WHERE e.id = t.id;

  -- (c) KYC-verified with a valid ID: roll the verified year forward
  WITH t AS (
    UPDATE public.users u
       SET verified_for_year       = v_year,
           verification_expires_at = v_next,
           updated_at              = now()
     WHERE u.kyc_status = 'verified'
       AND u.is_verified
       AND (u.verified_for_year IS NULL OR u.verified_for_year < v_year)
       AND (u.kyc_id_expires_on IS NULL OR u.kyc_id_expires_on >= v_today)
       AND (u.role = 'employer' OR (u.role = 'user' AND u.subtype = 'jobseeker'))
    RETURNING u.id
  ),
  j AS (
    UPDATE public.jobseeker_profiles p
       SET verified_for_year = v_year, verification_expires_at = v_next, updated_at = now()
      FROM t WHERE p.id = t.id
    RETURNING 1
  )
  UPDATE public.employer_profiles e
     SET verified_for_year = v_year, verification_expires_at = v_next, updated_at = now()
    FROM t WHERE e.id = t.id;

  PERFORM public.kyc_system_end();
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.reset_expired_verifications_at(timestamptz) FROM PUBLIC, anon, authenticated, service_role;

-- Safe to run daily (annual-verification-reset Edge Function / pg_cron).
CREATE OR REPLACE FUNCTION public.reset_expired_verifications()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$ SELECT public.reset_expired_verifications_at(now()) $$;

REVOKE ALL ON FUNCTION public.reset_expired_verifications() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_expired_verifications() TO service_role;

-- 7. admin_process_reverification ---------------------------------------------
-- Body from sql/fix_reverification_admin_notification.sql (matches the live
-- definition). Changes:
--   * needs reverify_<role>_profiles (or the umbrella reverify_profiles);
--   * all verification writes run between kyc_system_begin/end;
--   * approve (jobseeker) also marks the credentials verified;
--   * revoke also sets kyc_status = 'required' (KYC again, not an admin queue).
CREATE OR REPLACE FUNCTION public.admin_process_reverification(
  p_user_id uuid,
  p_role_label text,
  p_action text,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now               timestamptz := now();
  v_admin_id          uuid        := auth.uid();
  v_admin_name        text        := COALESCE((SELECT name FROM public.users WHERE id = v_admin_id), 'PESO staff');
  v_user_name         text        := COALESCE(NULLIF(TRIM((SELECT name FROM public.users WHERE id = p_user_id)), ''), 'a user');
  v_action_label      text;
  v_admin_title       text;
  v_profile_table     text;
  v_status_field      text;
  v_status_value      text;
  v_notification_title   text;
  v_notification_message text;
  v_snapshot          jsonb;
  v_perm              text;
BEGIN
  IF public.get_admin_level(v_admin_id) IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege: admin role required'
      USING errcode = '42501';
  END IF;

  IF p_role_label NOT IN ('jobseeker', 'employer') THEN
    RAISE EXCEPTION 'invalid_role_label';
  END IF;

  v_perm := 'reverify_' || p_role_label || '_profiles';
  IF NOT (public.has_admin_permission(v_admin_id, v_perm)
          OR public.has_admin_permission(v_admin_id, 'reverify_profiles')) THEN
    RAISE EXCEPTION 'insufficient_privilege: % permission required', v_perm
      USING errcode = '42501';
  END IF;

  IF p_action NOT IN ('approve', 'reject', 'revoke') THEN
    RAISE EXCEPTION 'invalid_action';
  END IF;

  -- Human-friendly labels used in admin notification copy
  v_action_label := CASE p_action
    WHEN 'approve' THEN 'approved'
    WHEN 'reject'  THEN 'rejected'
    WHEN 'revoke'  THEN 'revoked'
    ELSE p_action
  END;

  v_admin_title := CASE p_action
    WHEN 'approve' THEN 'Re-verification approved'
    WHEN 'reject'  THEN 'Re-verification rejected'
    WHEN 'revoke'  THEN 'Verification revoked'
    ELSE 'Re-verification action completed'
  END;

  v_profile_table := CASE WHEN p_role_label = 'jobseeker' THEN 'jobseeker_profiles' ELSE 'employer_profiles' END;
  v_status_field  := CASE WHEN p_role_label = 'jobseeker' THEN 'jobseeker_status'   ELSE 'employer_status'   END;

  IF p_action = 'approve' THEN
    IF p_role_label = 'jobseeker' THEN
      SELECT jsonb_build_object(
        'first_name',               first_name,
        'surname',                  surname,
        'middle_name',              middle_name,
        'vocational_training',      vocational_training,
        'highest_education',        highest_education,
        'school_name',              school_name,
        'course_or_field',          course_or_field,
        'professional_licenses',    professional_licenses,
        'civil_service_eligibility',civil_service_eligibility,
        'work_experiences',         work_experiences
      )
      INTO v_snapshot
      FROM public.jobseeker_profiles
      WHERE id = p_user_id;

      PERFORM public.kyc_system_begin();
      UPDATE public.jobseeker_profiles
         SET profile_modified_since_verification = false,
             verified_snapshot            = COALESCE(v_snapshot, '{}'::jsonb),
             rejection_reason             = '',
             credentials_status           = 'verified',
             credentials_reviewed_at      = v_now,
             credentials_reviewed_by      = v_admin_id,
             credentials_rejection_reason = NULL,
             updated_at                   = v_now
       WHERE id = p_user_id;
      PERFORM public.kyc_system_end();
    ELSE
      SELECT jsonb_build_object(
        'company_name',        company_name,
        'tin',                 tin,
        'business_reg_number', business_reg_number,
        'owner_name',          owner_name,
        'representative_name', representative_name
      )
      INTO v_snapshot
      FROM public.employer_profiles
      WHERE id = p_user_id;

      UPDATE public.employer_profiles
         SET profile_modified_since_verification = false,
             verified_snapshot = COALESCE(v_snapshot, '{}'::jsonb),
             rejection_reason  = '',
             updated_at        = v_now
       WHERE id = p_user_id;
    END IF;

    v_notification_title   := 'Re-verification approved';
    v_notification_message := 'PESO staff approved your recent profile changes and refreshed your verified record.';

  ELSIF p_action = 'reject' THEN
    IF COALESCE(trim(p_reason), '') = '' THEN
      RAISE EXCEPTION 'reject_reason_required';
    END IF;

    EXECUTE format(
      'UPDATE public.%I
       SET rejection_reason = $2,
           updated_at = $3
       WHERE id = $1',
      v_profile_table
    )
    USING p_user_id, p_reason, v_now;

    v_notification_title   := 'Re-verification needs changes';
    v_notification_message := format('PESO staff reviewed your recent profile changes and requested updates: %s', trim(p_reason));

  ELSE
    v_status_value := 'pending';

    PERFORM public.kyc_system_begin();
    UPDATE public.users
    SET is_verified = false,
        kyc_status  = 'required',
        updated_at  = v_now
    WHERE id = p_user_id;

    EXECUTE format(
      'UPDATE public.%I
       SET is_verified = false,
           profile_modified_since_verification = false,
           %I = $2,
           updated_at = $3
       WHERE id = $1',
      v_profile_table,
      v_status_field
    )
    USING p_user_id, v_status_value, v_now;
    PERFORM public.kyc_system_end();

    -- an attempt in flight must not restore the old status afterwards
    UPDATE public.kyc_submissions
       SET prior_kyc_status = 'required'
     WHERE user_id = p_user_id AND status IN ('processing', 'needs_review');

    v_notification_title   := 'Verification revoked';
    v_notification_message := 'PESO staff revoked your verified status. Please verify your identity again to restore it.';
  END IF;

  -- Notify the affected user
  INSERT INTO public.notifications (user_id, type, title, message, data)
  VALUES (
    p_user_id,
    'profile_reverification',
    v_notification_title,
    v_notification_message,
    jsonb_build_object(
      'action',      p_action,
      'role_label',  p_role_label,
      'reason',      COALESCE(p_reason, ''),
      'reviewed_by', v_admin_name,
      'reviewed_at', v_now
    )
  );

  -- Notify all admins: 'admin_account_event' (UserCog/indigo), with the user's
  -- display name instead of a raw UUID.
  INSERT INTO public.admin_notifications (
    recipient_admin_id,
    type,
    priority,
    title,
    message,
    reference_link,
    metadata
  )
  SELECT
    aa.user_id,
    'admin_account_event',
    CASE WHEN p_action = 'revoke' THEN 'high' ELSE 'medium' END,
    v_admin_title,
    format('%s %s the re-verification for %s (%s).', v_admin_name, v_action_label, v_user_name, p_role_label),
    '/admin?section=reverification',
    jsonb_build_object(
      'user_id',    p_user_id,
      'role_label', p_role_label,
      'action',     p_action,
      'reason',     COALESCE(p_reason, '')
    )
  FROM public.admin_access aa;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_process_reverification(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_process_reverification(uuid, text, text, text) TO authenticated, service_role;

-- 8. Legacy marking -------------------------------------------------------------
-- Internal. Marks only users whose kyc_status is still 'none', so re-running
-- never changes a recorded KYC outcome and never re-approves credentials
-- edited since. Legacy users with no verified_for_year get the current Manila
-- year; their access runs to Feb 1 (Manila) of the year after it.
CREATE OR REPLACE FUNCTION public.kyc__mark_legacy()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year int := extract(year FROM now() AT TIME ZONE 'Asia/Manila')::int;
BEGIN
  PERFORM public.kyc_system_begin();

  -- verified jobseekers: their credentials were reviewed by PESO staff
  UPDATE public.jobseeker_profiles p
     SET credentials_status           = 'verified',
         credentials_reviewed_at      = now(),
         credentials_reviewed_by      = NULL,
         credentials_rejection_reason = NULL
    FROM public.users u
   WHERE u.id = p.id
     AND u.is_verified AND u.kyc_status = 'none'
     AND u.role = 'user' AND u.subtype = 'jobseeker'
     AND p.credentials_status = 'unreviewed';

  -- verified jobseekers / employers -> legacy
  WITH t AS (
    UPDATE public.users u
       SET kyc_status              = 'legacy',
           verified_for_year       = coalesce(u.verified_for_year, v_year),
           verification_expires_at = make_timestamptz(coalesce(u.verified_for_year, v_year) + 1, 2, 1, 0, 0, 0, 'Asia/Manila'),
           updated_at              = now()
     WHERE u.is_verified AND u.kyc_status = 'none'
       AND (u.role = 'employer' OR (u.role = 'user' AND u.subtype = 'jobseeker'))
    RETURNING u.id, u.verified_for_year, u.verification_expires_at
  ),
  j AS (
    UPDATE public.jobseeker_profiles p
       SET verified_for_year = t.verified_for_year, verification_expires_at = t.verification_expires_at
      FROM t WHERE p.id = t.id
    RETURNING 1
  )
  UPDATE public.employer_profiles e
     SET verified_for_year = t.verified_for_year, verification_expires_at = t.verification_expires_at
    FROM t WHERE e.id = t.id;

  -- verified homeowners -> exempt
  UPDATE public.users u
     SET kyc_status = 'exempt', updated_at = now()
   WHERE u.is_verified AND u.kyc_status = 'none'
     AND u.role = 'user' AND u.subtype = 'homeowner';

  PERFORM public.kyc_system_end();
END;
$$;

REVOKE ALL ON FUNCTION public.kyc__mark_legacy() FROM PUBLIC, anon, authenticated, service_role;

SELECT public.kyc__mark_legacy();
