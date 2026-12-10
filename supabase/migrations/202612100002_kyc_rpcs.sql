-- ============================================================
-- KYC RPCs. All SECURITY DEFINER with search_path = public.
--
-- Client (authenticated):
--   kyc_start_submission    - jobseeker/employer starts an attempt, gets a pose
--   kyc_my_latest           - own latest attempt, user-facing fields only
--   verify_homeowner_self   - homeowner auto-verification (was a client write)
--   switch_subtype          - homeowner <-> jobseeker (was a client write)
-- Admin (authenticated + permission):
--   admin_kyc_queue / admin_kyc_decide   - review_kyc
--   admin_review_credentials             - approve_jobseekers / reject_jobseekers
-- Service role only (kyc-verify Edge Function):
--   kyc_claim_submission    - awaiting_upload -> processing, once
--   kyc_apply_decision      - applies the checker's outcome
-- Service role only (kyc-purge-images Edge Function):
--   kyc_close_abandoned_attempts / kyc_purge_candidates - image retention
-- Internal (no client or service-role grant):
--   kyc__apply              - the one place that writes a KYC outcome
--   kyc__verification_years - Manila year rule
--
-- Verification columns are written only between kyc_system_begin() and
-- kyc_system_end() (see the guard in 202612100001).
--
-- Idempotent - safe to re-run.
-- ============================================================

-- Year rule (Asia/Manila): an approval in December counts for the next year.
--   month = 12 -> for_year = year + 1, expires Jan 1 of year + 2
--   otherwise  -> for_year = year,     expires Jan 1 of year + 1
CREATE OR REPLACE FUNCTION public.kyc__verification_years(p_now timestamptz)
RETURNS TABLE (for_year int, expires_at timestamptz)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH m AS (
    SELECT extract(year FROM p_now AT TIME ZONE 'Asia/Manila')::int  AS y,
           extract(month FROM p_now AT TIME ZONE 'Asia/Manila')::int AS mo
  )
  SELECT CASE WHEN mo = 12 THEN y + 1 ELSE y END,
         make_timestamptz(CASE WHEN mo = 12 THEN y + 2 ELSE y + 1 END, 1, 1, 0, 0, 0, 'Asia/Manila')
  FROM m
$$;

REVOKE ALL ON FUNCTION public.kyc__verification_years(timestamptz) FROM PUBLIC, anon, authenticated, service_role;

-- Internal: the kyc_status a user's decided attempts imply, newest first,
-- ignoring p_exclude. Used whenever users.kyc_status reads 'processing'.
CREATE OR REPLACE FUNCTION public.kyc__last_decided_status(p_user_id uuid, p_exclude uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT CASE s.status
             WHEN 'approved'     THEN 'verified'
             WHEN 'rejected'     THEN 'rejected'
             WHEN 'needs_review' THEN 'under_review'
             ELSE nullif(s.prior_kyc_status, 'processing')
           END
      FROM public.kyc_submissions s
     WHERE s.user_id = p_user_id
       AND s.id IS DISTINCT FROM p_exclude
       AND s.status IN ('approved', 'rejected', 'needs_review', 'error')
       AND coalesce(s.reason_code, '') <> 'challenge_expired'
     ORDER BY s.decided_at DESC NULLS LAST, s.created_at DESC
     LIMIT 1), 'none')
$$;

REVOKE ALL ON FUNCTION public.kyc__last_decided_status(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- kyc__apply: writes the outcome to the submission, the user and the profile,
-- then the notification, audit row and (needs_review) admin notification.
-- The caller has already checked permission and the submission's state.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.kyc__apply(
  p_submission_id uuid,
  p_outcome       text,
  p_reason_code   text,
  p_user_message  text,
  p_extracted     jsonb,
  p_checks        jsonb,
  p_id_expires_on date,
  p_decided_by    uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub       public.kyc_submissions%ROWTYPE;
  v_user      public.users%ROWTYPE;
  v_extracted jsonb := p_extracted;
  v_idnum     text;
  v_years     record;
  v_now       timestamptz := now();
  v_prior     text;
  v_legacy    boolean;
  v_actor     text;
  v_snapshot  jsonb;
  v_title     text;
  v_message   text;
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('approved', 'rejected', 'needs_review', 'error') THEN
    RAISE EXCEPTION 'kyc_invalid_outcome: %', coalesce(p_outcome, 'null') USING errcode = '22023';
  END IF;

  SELECT * INTO v_sub FROM public.kyc_submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kyc_submission_not_found' USING errcode = 'P0002';
  END IF;
  SELECT * INTO v_user FROM public.users WHERE id = v_sub.user_id FOR UPDATE;
  v_prior := coalesce(nullif(v_sub.prior_kyc_status, 'processing'), nullif(v_user.kyc_status, 'processing'));
  IF v_prior IS NULL THEN
    v_prior := public.kyc__last_decided_status(v_sub.user_id, p_submission_id);
  END IF;
  -- Legacy access = verified without ever passing KYC (the same rule as
  -- reset_expired_verifications (b)). Read from the user row, not from
  -- v_prior: after a first rejection kyc_status is 'rejected', yet the user
  -- keeps access until the Jan 31 deadline, also through later attempts.
  v_legacy := coalesce(v_user.is_verified, false)
              AND v_user.kyc_verified_at IS NULL
              AND v_user.kyc_status IS DISTINCT FROM 'exempt';

  -- keep only the last 4 characters of the ID number once decided
  IF p_outcome IN ('approved', 'rejected') AND jsonb_typeof(v_extracted -> 'id_number') = 'string' THEN
    v_idnum := v_extracted ->> 'id_number';
    v_extracted := jsonb_set(v_extracted, '{id_number}',
      to_jsonb(CASE WHEN char_length(v_idnum) <= 4 THEN repeat('*', char_length(v_idnum))
                    ELSE '****' || right(v_idnum, 4) END));
  END IF;

  UPDATE public.kyc_submissions
     SET status       = p_outcome,
         extracted    = v_extracted,
         checks       = p_checks,
         reason_code  = p_reason_code,
         user_message = p_user_message,
         decided_by   = p_decided_by,
         decided_at   = v_now
   WHERE id = p_submission_id;

  PERFORM public.kyc_system_begin();

  IF p_outcome = 'approved' THEN
    SELECT * INTO v_years FROM public.kyc__verification_years(v_now);

    UPDATE public.users
       SET is_verified             = true,
           kyc_status              = 'verified',
           kyc_verified_at         = v_now,
           kyc_id_expires_on       = p_id_expires_on,
           kyc_submission_id       = p_submission_id,
           verified_for_year       = v_years.for_year,
           verification_expires_at = v_years.expires_at,
           verification_expired_at = NULL,
           updated_at              = v_now
     WHERE id = v_sub.user_id;

    IF v_sub.role = 'jobseeker' THEN
      SELECT jsonb_build_object(
               'first_name', first_name, 'surname', surname, 'middle_name', middle_name,
               'vocational_training', vocational_training, 'highest_education', highest_education,
               'school_name', school_name, 'course_or_field', course_or_field,
               'professional_licenses', professional_licenses,
               'civil_service_eligibility', civil_service_eligibility,
               'work_experiences', work_experiences)
        INTO v_snapshot
        FROM public.jobseeker_profiles WHERE id = v_sub.user_id;

      UPDATE public.jobseeker_profiles
         SET is_verified                         = true,
             jobseeker_status                    = 'verified',
             rejection_reason                    = '',
             profile_modified_since_verification = false,
             verified_snapshot                   = coalesce(v_snapshot, '{}'::jsonb),
             verified_for_year                   = v_years.for_year,
             verification_expires_at             = v_years.expires_at,
             verification_expired_at             = NULL,
             updated_at                          = v_now
       WHERE id = v_sub.user_id;
    ELSE
      SELECT jsonb_build_object(
               'company_name', company_name, 'tin', tin, 'business_reg_number', business_reg_number,
               'owner_name', owner_name, 'representative_name', representative_name)
        INTO v_snapshot
        FROM public.employer_profiles WHERE id = v_sub.user_id;

      UPDATE public.employer_profiles
         SET is_verified                         = true,
             employer_status                     = 'approved',
             rejection_reason                    = '',
             profile_modified_since_verification = false,
             verified_snapshot                   = coalesce(v_snapshot, '{}'::jsonb),
             verified_for_year                   = v_years.for_year,
             verification_expires_at             = v_years.expires_at,
             verification_expired_at             = NULL,
             updated_at                          = v_now
       WHERE id = v_sub.user_id;
    END IF;

  ELSIF p_outcome = 'rejected' THEN
    -- a legacy-verified user keeps access until their legacy deadline
    UPDATE public.users
       SET kyc_status  = 'rejected',
           is_verified = CASE WHEN v_legacy THEN is_verified ELSE false END,
           updated_at  = v_now
     WHERE id = v_sub.user_id;
    IF NOT v_legacy THEN
      IF v_sub.role = 'jobseeker' THEN
        UPDATE public.jobseeker_profiles SET is_verified = false, updated_at = v_now
         WHERE id = v_sub.user_id AND is_verified IS DISTINCT FROM false;
      ELSE
        UPDATE public.employer_profiles SET is_verified = false, updated_at = v_now
         WHERE id = v_sub.user_id AND is_verified IS DISTINCT FROM false;
      END IF;
    END IF;

  ELSIF p_outcome = 'needs_review' THEN
    UPDATE public.users SET kyc_status = 'under_review', updated_at = v_now
     WHERE id = v_sub.user_id;

  ELSE -- error: back to the status before the claim
    UPDATE public.users SET kyc_status = v_prior, updated_at = v_now
     WHERE id = v_sub.user_id;
  END IF;

  PERFORM public.kyc_system_end();

  -- side effects
  v_title := CASE p_outcome
    WHEN 'approved'     THEN 'Identity verified'
    WHEN 'rejected'     THEN 'Identity verification unsuccessful'
    WHEN 'needs_review' THEN 'Identity verification under review'
    ELSE 'Identity verification could not finish'
  END;
  v_message := coalesce(nullif(btrim(coalesce(p_user_message, '')), ''), CASE p_outcome
    WHEN 'approved'     THEN 'Your identity has been verified.'
    WHEN 'rejected'     THEN 'We could not verify your identity. Please try again.'
    WHEN 'needs_review' THEN 'PESO staff are reviewing your submission.'
    ELSE 'Something went wrong while checking your documents. Please try again.'
  END);

  -- source: 'auto' (the checker; kyc-verify sends its own email) or 'admin'
  -- (admin_kyc_decide; send-notification-email emails it from the webhook).
  INSERT INTO public.notifications (user_id, type, title, message, data)
  VALUES (v_sub.user_id, 'kyc_status', v_title, v_message,
          jsonb_build_object('outcome', p_outcome, 'reason_code', p_reason_code,
                             'source', CASE WHEN p_decided_by IS NULL THEN 'auto' ELSE 'admin' END,
                             'submission_id', p_submission_id));

  IF p_decided_by IS NOT NULL THEN
    SELECT email INTO v_actor FROM public.users WHERE id = p_decided_by;
  END IF;
  INSERT INTO public.admin_audit_log (action, actor_id, actor_email, target_id, snapshot)
  VALUES ('kyc_' || p_outcome, p_decided_by, coalesce(v_actor, 'system'), v_sub.user_id,
          jsonb_build_object('submission_id', p_submission_id, 'reason_code', p_reason_code));

  IF p_outcome = 'needs_review' THEN
    PERFORM public.create_admin_notification_for_all_admins(
      'kyc_review_pending',
      'high',
      'Identity verification needs review',
      format('A %s identity verification for %s needs a manual review.',
             v_sub.role, coalesce(nullif(btrim(coalesce(v_user.name, '')), ''), v_user.email)),
      '/admin?section=kyc&submissionId=' || p_submission_id::text,
      jsonb_build_object('submission_id', p_submission_id, 'user_id', v_sub.user_id,
                         'role', v_sub.role, 'reason_code', p_reason_code),
      ARRAY['review_kyc']::text[]
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc__apply(uuid, text, text, text, jsonb, jsonb, date, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- kyc_start_submission
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- kyc_my_latest: the caller's latest attempt, user-facing fields only
-- (202612100007 adds id_type / business_doc_type; dropped first so a re-run
-- of this file does not fail on the changed return type - re-run 0007 after it)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.kyc_my_latest();
CREATE OR REPLACE FUNCTION public.kyc_my_latest()
RETURNS TABLE (id uuid, status text, reason_code text, user_message text, created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id, s.status, s.reason_code, s.user_message, s.created_at
    FROM public.kyc_submissions s
   WHERE s.user_id = auth.uid()
   ORDER BY s.created_at DESC, s.id DESC
   LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.kyc_my_latest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kyc_my_latest() TO authenticated;

-- ---------------------------------------------------------------------------
-- kyc_claim_submission (service role): awaiting_upload -> processing, once.
-- Also moves users.kyc_status to 'processing', remembering the old value.
-- ---------------------------------------------------------------------------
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
     SET status = 'processing', prior_kyc_status = v_prior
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

-- ---------------------------------------------------------------------------
-- kyc_apply_decision (service role): the checker's outcome for a claimed row
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.kyc_apply_decision(
  p_submission_id uuid,
  p_outcome       text,
  p_reason_code   text,
  p_user_message  text,
  p_extracted     jsonb,
  p_checks        jsonb,
  p_id_expires_on date,
  p_decided_by    uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status FROM public.kyc_submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kyc_submission_not_found' USING errcode = 'P0002';
  END IF;
  IF v_status <> 'processing' THEN
    RAISE EXCEPTION 'kyc_not_processing: submission is %', v_status USING errcode = '22023';
  END IF;

  PERFORM public.kyc__apply(p_submission_id, p_outcome, p_reason_code, p_user_message,
                            p_extracted, p_checks, p_id_expires_on, p_decided_by);
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_apply_decision(uuid, text, text, text, jsonb, jsonb, date, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kyc_apply_decision(uuid, text, text, text, jsonb, jsonb, date, uuid)
  TO service_role;

-- ---------------------------------------------------------------------------
-- admin_kyc_queue (review_kyc). p_status NULL / '' / 'all' = every status.
-- needs_review is listed oldest first; other statuses newest first.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_kyc_queue(text, text, int, int);
CREATE OR REPLACE FUNCTION public.admin_kyc_queue(
  p_status text DEFAULT 'needs_review',
  p_role   text DEFAULT NULL,
  p_limit  int  DEFAULT 25,
  p_offset int  DEFAULT 0
)
RETURNS TABLE (
  id                   uuid,
  user_id              uuid,
  role                 text,
  id_type              text,
  business_doc_type    text,
  pose_challenge       text,
  challenge_expires_at timestamptz,
  status               text,
  extracted            jsonb,
  checks               jsonb,
  reason_code          text,
  user_message         text,
  decided_by           uuid,
  decided_at           timestamptz,
  created_at           timestamptz,
  images_purged_at     timestamptz,
  user_name            text,
  email                text,
  first_name           text,
  middle_name          text,
  surname              text,
  suffix               text,
  company_name         text,
  business_reg_number  text,
  owner_name           text,
  representative_name  text,
  attempt_count        bigint,
  total_count          bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.has_admin_permission(auth.uid(), 'review_kyc') THEN
    RAISE EXCEPTION 'insufficient_privilege: review_kyc permission required' USING errcode = '42501';
  END IF;

  RETURN QUERY
  SELECT s.id, s.user_id, s.role, s.id_type, s.business_doc_type, s.pose_challenge, s.challenge_expires_at,
         s.status, s.extracted, s.checks, s.reason_code, s.user_message, s.decided_by, s.decided_at,
         s.created_at, s.images_purged_at,
         u.name, u.email,
         jp.first_name, jp.middle_name, jp.surname, jp.suffix,
         ep.company_name, ep.business_reg_number, ep.owner_name, ep.representative_name,
         (SELECT count(*) FROM public.kyc_submissions s2 WHERE s2.user_id = s.user_id),
         count(*) OVER ()
    FROM public.kyc_submissions s
    JOIN public.users u ON u.id = s.user_id
    LEFT JOIN public.jobseeker_profiles jp ON jp.id = s.user_id AND s.role = 'jobseeker'
    LEFT JOIN public.employer_profiles ep ON ep.id = s.user_id AND s.role = 'employer'
   WHERE (p_status IS NULL OR p_status IN ('', 'all') OR s.status = p_status)
     AND (p_role IS NULL OR p_role IN ('', 'all') OR s.role = p_role)
   ORDER BY CASE WHEN p_status = 'needs_review' THEN s.created_at END ASC,
            s.created_at DESC, s.id
   LIMIT least(greatest(coalesce(p_limit, 25), 1), 200)
  OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_kyc_queue(text, text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_kyc_queue(text, text, int, int) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- admin_kyc_decide (review_kyc): approve | reject a needs_review submission.
-- An approval records the ID's expiry date (kyc_id_expires_on drives the
-- annual reset): p_id_expires_on when the admin gives one (today or later,
-- Asia/Manila), else the checker's extracted expiry_date. An ID type that
-- normally expires (all but philsys / senior_citizen / pwd, mirroring
-- NO_EXPIRY_ID_TYPES in _shared/kycDecision.ts) cannot be approved without one,
-- e.g. after manual review where nothing was extracted.
-- ---------------------------------------------------------------------------
-- the signature gained p_id_expires_on: drop the old overload so only one exists
DROP FUNCTION IF EXISTS public.admin_kyc_decide(uuid, text, text);

CREATE OR REPLACE FUNCTION public.admin_kyc_decide(
  p_submission_id uuid,
  p_action        text,
  p_reason        text DEFAULT NULL,
  p_id_expires_on date DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_sub    public.kyc_submissions%ROWTYPE;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_expiry date;
BEGIN
  IF NOT public.has_admin_permission(v_uid, 'review_kyc') THEN
    RAISE EXCEPTION 'insufficient_privilege: review_kyc permission required' USING errcode = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'kyc_invalid_action: %', coalesce(p_action, 'null') USING errcode = '22023';
  END IF;
  IF p_action = 'reject' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'kyc_reject_reason_required' USING errcode = '22023';
  END IF;

  SELECT * INTO v_sub FROM public.kyc_submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kyc_submission_not_found' USING errcode = 'P0002';
  END IF;
  IF v_sub.status <> 'needs_review' THEN
    RAISE EXCEPTION 'kyc_not_reviewable: submission is %', v_sub.status USING errcode = '22023';
  END IF;

  BEGIN
    v_expiry := (v_sub.extracted ->> 'expiry_date')::date;
  EXCEPTION WHEN others THEN
    v_expiry := NULL;
  END;

  IF p_action = 'approve' THEN
    IF p_id_expires_on IS NOT NULL THEN
      IF p_id_expires_on < (now() AT TIME ZONE 'Asia/Manila')::date THEN
        RAISE EXCEPTION 'kyc_id_expiry_in_past: the ID expiry date must be today or later' USING errcode = '22023';
      END IF;
      v_expiry := p_id_expires_on;
    END IF;
    IF v_expiry IS NULL AND v_sub.id_type NOT IN ('philsys', 'senior_citizen', 'pwd') THEN
      RAISE EXCEPTION 'kyc_id_expiry_required: enter the expiry date printed on the ID to approve'
        USING errcode = '22023';
    END IF;
    PERFORM public.kyc__apply(p_submission_id, 'approved', 'admin_approved', 'Your identity has been verified.',
                              v_sub.extracted, v_sub.checks, v_expiry, v_uid);
  ELSE
    PERFORM public.kyc__apply(p_submission_id, 'rejected', 'admin_rejected', v_reason,
                              v_sub.extracted, v_sub.checks, v_expiry, v_uid);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_kyc_decide(uuid, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_kyc_decide(uuid, text, text, date) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- verify_homeowner_self: homeowners are exempt from KYC. A KYC outcome that
-- is already recorded (verified / legacy / in flight) is kept.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_homeowner_self()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_user public.users%ROWTYPE;
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = v_uid FOR UPDATE;
  IF v_uid IS NULL OR NOT FOUND OR v_user.role <> 'user' OR v_user.subtype IS DISTINCT FROM 'homeowner' THEN
    RAISE EXCEPTION 'not_a_homeowner' USING errcode = '42501';
  END IF;

  PERFORM public.kyc_system_begin();
  UPDATE public.users
     SET is_verified = true,
         kyc_status  = CASE WHEN kyc_status IN ('verified', 'legacy', 'processing', 'under_review')
                            THEN kyc_status ELSE 'exempt' END,
         updated_at  = now()
   WHERE id = v_uid;
  PERFORM public.kyc_system_end();

  UPDATE public.homeowner_profiles SET is_verified = true, updated_at = now() WHERE id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_homeowner_self() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_homeowner_self() TO authenticated;

-- ---------------------------------------------------------------------------
-- switch_subtype: homeowner <-> jobseeker. KYC is per person, so a KYC
-- outcome carries across; homeowner exemption does not carry to jobseeker.
--   homeowner target: verified if the homeowner profile is complete
--   jobseeker target: verified only with kyc_status verified/legacy AND a
--                     complete jobseeker profile
-- The client still creates the target profile row (an INSERT, which the guard
-- resets to unverified) before calling this.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.switch_subtype(p_target text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_user     public.users%ROWTYPE;
  v_complete boolean;
  v_step     int;
  v_verified boolean;
  v_kyc      text;
BEGIN
  IF p_target IS NULL OR p_target NOT IN ('jobseeker', 'homeowner') THEN
    RAISE EXCEPTION 'invalid_subtype: %', coalesce(p_target, 'null') USING errcode = '22023';
  END IF;
  SELECT * INTO v_user FROM public.users WHERE id = v_uid FOR UPDATE;
  IF v_uid IS NULL OR NOT FOUND OR v_user.role <> 'user' THEN
    RAISE EXCEPTION 'insufficient_privilege: only jobseeker/homeowner accounts can switch' USING errcode = '42501';
  END IF;

  v_kyc := v_user.kyc_status;
  IF p_target = 'homeowner' THEN
    SELECT coalesce(registration_complete, false), registration_step INTO v_complete, v_step
      FROM public.homeowner_profiles WHERE id = v_uid;
    v_complete := coalesce(v_complete, false);
    v_verified := v_complete;
    IF v_verified AND v_kyc NOT IN ('verified', 'legacy', 'processing', 'under_review') THEN
      v_kyc := 'exempt';
    END IF;
  ELSE
    SELECT coalesce(registration_complete, false), registration_step INTO v_complete, v_step
      FROM public.jobseeker_profiles WHERE id = v_uid;
    v_complete := coalesce(v_complete, false);
    IF v_kyc = 'exempt' THEN
      v_kyc := 'none';
    END IF;
    v_verified := v_complete AND v_kyc IN ('verified', 'legacy');
  END IF;

  PERFORM public.kyc_system_begin();
  UPDATE public.users
     SET subtype               = p_target,
         is_verified           = v_verified,
         kyc_status            = v_kyc,
         registration_complete = v_complete,
         registration_step     = CASE WHEN v_complete THEN NULL ELSE coalesce(v_step, 1) END,
         updated_at            = now()
   WHERE id = v_uid;
  PERFORM public.kyc_system_end();
END;
$$;

REVOKE ALL ON FUNCTION public.switch_subtype(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.switch_subtype(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- admin_review_credentials: approve (approve_jobseekers) | reject
-- (reject_jobseekers, reason required) a jobseeker's credentials.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_credentials(
  p_user_id uuid,
  p_action  text,
  p_reason  text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status text;
  v_actor  text;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'invalid_action: %', coalesce(p_action, 'null') USING errcode = '22023';
  END IF;
  IF NOT public.has_admin_permission(v_uid,
           CASE WHEN p_action = 'approve' THEN 'approve_jobseekers' ELSE 'reject_jobseekers' END) THEN
    RAISE EXCEPTION 'insufficient_privilege: % permission required',
      CASE WHEN p_action = 'approve' THEN 'approve_jobseekers' ELSE 'reject_jobseekers' END
      USING errcode = '42501';
  END IF;
  IF p_action = 'reject' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'reject_reason_required' USING errcode = '22023';
  END IF;

  v_status := CASE WHEN p_action = 'approve' THEN 'verified' ELSE 'rejected' END;

  PERFORM public.kyc_system_begin();
  UPDATE public.jobseeker_profiles
     SET credentials_status           = v_status,
         credentials_reviewed_at      = now(),
         credentials_reviewed_by      = v_uid,
         credentials_rejection_reason = CASE WHEN p_action = 'reject' THEN v_reason END,
         updated_at                   = now()
   WHERE id = p_user_id;
  IF NOT FOUND THEN
    PERFORM public.kyc_system_end();
    RAISE EXCEPTION 'jobseeker_not_found' USING errcode = 'P0002';
  END IF;
  PERFORM public.kyc_system_end();

  SELECT email INTO v_actor FROM public.users WHERE id = v_uid;
  INSERT INTO public.admin_audit_log (action, actor_id, actor_email, target_id, snapshot)
  VALUES (CASE WHEN p_action = 'approve' THEN 'credentials_approved' ELSE 'credentials_rejected' END, v_uid, coalesce(v_actor, 'unknown'), p_user_id,
          jsonb_build_object('credentials_status', v_status, 'reason', v_reason));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_credentials(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_credentials(uuid, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Image retention (service role, kyc-purge-images; RA 10173).
--   kyc_close_abandoned_attempts: an attempt still awaiting_upload more than a
--     day after its challenge expired was abandoned. It is closed as
--     error / challenge_expired (as kyc_start_submission does when the user
--     starts again), which never touches users.kyc_status.
--   kyc_purge_candidates: submissions whose images must go now:
--     * error / challenge_expired: never checked, so nothing was decided from
--       the images - purged on the next run;
--     * approved / rejected / error: 90 days after the decision (decided_at).
--     needs_review / processing / awaiting_upload rows are never returned.
--     Rows whose last purge failed come last (purge_failed_at), so a row that
--     keeps failing cannot starve newer ones.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.kyc_close_abandoned_attempts()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n integer;
BEGIN
  UPDATE public.kyc_submissions s
     SET status       = 'error',
         reason_code  = 'challenge_expired',
         user_message = 'This attempt expired before it was submitted.',
         decided_at   = now()
   WHERE s.status = 'awaiting_upload'
     AND s.challenge_expires_at < now() - interval '1 day';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_close_abandoned_attempts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kyc_close_abandoned_attempts() TO service_role;

DROP FUNCTION IF EXISTS public.kyc_purge_candidates(integer);
CREATE OR REPLACE FUNCTION public.kyc_purge_candidates(p_limit integer DEFAULT 200)
RETURNS TABLE (id uuid, user_id uuid, purge_attempts integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id, s.user_id, s.purge_attempts
    FROM public.kyc_submissions s
   WHERE s.images_purged_at IS NULL
     AND (   (s.status = 'error' AND s.reason_code = 'challenge_expired')
          OR (s.status IN ('approved', 'rejected', 'error')
              AND coalesce(s.decided_at, s.created_at) < now() - interval '90 days'))
   ORDER BY s.purge_failed_at ASC NULLS FIRST, coalesce(s.decided_at, s.created_at) ASC, s.id
   LIMIT least(greatest(coalesce(p_limit, 200), 1), 1000)
$$;

REVOKE ALL ON FUNCTION public.kyc_purge_candidates(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kyc_purge_candidates(integer) TO service_role;
