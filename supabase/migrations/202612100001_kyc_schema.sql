-- ============================================================
-- KYC identity verification: schema, private storage, verification guard.
--
-- 1. Columns: users.kyc_* (status, latest approved submission, verified-at,
--    ID expiry) and jobseeker_profiles.credentials_* (separate credential
--    review).
-- 2. public.kyc_submissions - one row per attempt. RLS on, NO policies:
--    clients reach it only through the RPCs in 202612100002.
-- 3. kyc-documents bucket - private, JPEG/PNG/PDF, 8 MB. One INSERT policy:
--    {uid}/{submission_id}/... into the caller's own submission while it is
--    awaiting_upload and its challenge has not expired. No SELECT/UPDATE/
--    DELETE policies (the service role bypasses RLS).
-- 4. kyc_guard_verification_columns - BEFORE INSERT OR UPDATE on users,
--    jobseeker_profiles and employer_profiles. Verification columns are
--    system-managed: an UPDATE that changes one raises 42501, an INSERT has
--    them reset to their unverified defaults. It is skipped when
--      - the transaction-local setting peso.kyc_system_update is '1'
--        (set ONLY by kyc_system_begin()/kyc_system_end() inside SECURITY
--        DEFINER system functions, around their own UPDATEs), or
--      - the caller is the service role (JWT role or database role), or
--      - the session itself is a database superuser (postgres /
--        supabase_admin): SQL editor, pg_cron jobs, psql fixtures. A
--        SECURITY DEFINER function called through the API does NOT count -
--        there session_user is the API's login role - so such functions
--        must use kyc_system_begin()/kyc_system_end().
--    Exception (credential edits): credentials_status may always be set to
--    'unreviewed' (a downgrade), and with it the credentials_reviewed_* /
--    credentials_rejection_reason columns may be cleared.
--    users only: any change to users.role raises 42501 (roles are set at
--    signup or by the service role); a change to users.subtype is allowed but
--    forces is_verified = false (switch_subtype sets the right value under the
--    flag).
-- 5. admin_notifications.type gains 'kyc_review_pending'.
--
-- Idempotent - safe to re-run.
-- ============================================================

-- 1. Columns ---------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS kyc_status        text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS kyc_submission_id uuid,
  ADD COLUMN IF NOT EXISTS kyc_verified_at   timestamptz,
  ADD COLUMN IF NOT EXISTS kyc_id_expires_on date;

ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_kyc_status_check;
ALTER TABLE public.users ADD CONSTRAINT users_kyc_status_check
  CHECK (kyc_status IN ('none', 'processing', 'under_review', 'verified', 'rejected', 'required', 'legacy', 'exempt'));

ALTER TABLE public.jobseeker_profiles
  ADD COLUMN IF NOT EXISTS credentials_status           text NOT NULL DEFAULT 'unreviewed',
  ADD COLUMN IF NOT EXISTS credentials_reviewed_at      timestamptz,
  ADD COLUMN IF NOT EXISTS credentials_reviewed_by      uuid,
  ADD COLUMN IF NOT EXISTS credentials_rejection_reason text;

ALTER TABLE public.jobseeker_profiles DROP CONSTRAINT IF EXISTS jobseeker_profiles_credentials_status_check;
ALTER TABLE public.jobseeker_profiles ADD CONSTRAINT jobseeker_profiles_credentials_status_check
  CHECK (credentials_status IN ('unreviewed', 'verified', 'rejected'));

-- 2. Submissions ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.kyc_submissions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role                 text NOT NULL,
  id_type              text NOT NULL,
  business_doc_type    text,
  pose_challenge       text NOT NULL,
  challenge_expires_at timestamptz NOT NULL,
  status               text NOT NULL DEFAULT 'awaiting_upload',
  prior_kyc_status     text,
  extracted            jsonb,
  checks               jsonb,
  reason_code          text,
  user_message         text,
  decided_by           uuid,
  decided_at           timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  images_purged_at     timestamptz
);

-- prior_kyc_status: users.kyc_status when the submission was claimed, so an
-- 'error' outcome can restore it and a rejection can tell a legacy user.
ALTER TABLE public.kyc_submissions ADD COLUMN IF NOT EXISTS prior_kyc_status text;

-- Image purge bookkeeping (kyc-purge-images): when the last purge attempt of
-- this row failed and how many failed. Failed rows go to the back of the
-- queue so they never starve the others.
ALTER TABLE public.kyc_submissions ADD COLUMN IF NOT EXISTS purge_failed_at timestamptz;
ALTER TABLE public.kyc_submissions ADD COLUMN IF NOT EXISTS purge_attempts  integer NOT NULL DEFAULT 0;

ALTER TABLE public.kyc_submissions DROP CONSTRAINT IF EXISTS kyc_submissions_role_check;
ALTER TABLE public.kyc_submissions ADD CONSTRAINT kyc_submissions_role_check
  CHECK (role IN ('jobseeker', 'employer'));
ALTER TABLE public.kyc_submissions DROP CONSTRAINT IF EXISTS kyc_submissions_status_check;
ALTER TABLE public.kyc_submissions ADD CONSTRAINT kyc_submissions_status_check
  CHECK (status IN ('awaiting_upload', 'processing', 'approved', 'rejected', 'needs_review', 'error'));

CREATE INDEX IF NOT EXISTS kyc_submissions_user_created_idx ON public.kyc_submissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS kyc_submissions_status_created_idx ON public.kyc_submissions (status, created_at);

ALTER TABLE public.kyc_submissions ENABLE ROW LEVEL SECURITY;
-- No policies on purpose. Clients keep SELECT (RLS returns nothing) but can
-- never write; everything goes through the SECURITY DEFINER RPCs.
REVOKE ALL ON public.kyc_submissions FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.kyc_submissions FROM authenticated;
GRANT ALL ON public.kyc_submissions TO service_role;

-- 3. Storage ----------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kyc-documents', 'kyc-documents', false, 8388608, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = 8388608,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'application/pdf'];

-- Upload gate: p_folder is the second path segment (the submission id).
-- Compared as text so a non-uuid segment is simply "not allowed".
CREATE OR REPLACE FUNCTION public.kyc_upload_allowed(p_folder text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.kyc_submissions s
     WHERE s.id::text = p_folder
       AND s.user_id = auth.uid()
       AND s.status = 'awaiting_upload'
       AND now() < s.challenge_expires_at
  )
$$;

REVOKE ALL ON FUNCTION public.kyc_upload_allowed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kyc_upload_allowed(text) TO authenticated, service_role;

DROP POLICY IF EXISTS "kyc_documents_owner_upload" ON storage.objects;
CREATE POLICY "kyc_documents_owner_upload"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'kyc-documents'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND public.kyc_upload_allowed((storage.foldername(name))[2])
);

-- 4. Verification guard -----------------------------------------------------
-- Internal helpers: set / reset the transaction-local system flag. Call only
-- from SECURITY DEFINER system functions, immediately around their own
-- UPDATEs, and always call kyc_system_end() straight after.
CREATE OR REPLACE FUNCTION public.kyc_system_begin()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$ SELECT set_config('peso.kyc_system_update', '1', true); $$;

CREATE OR REPLACE FUNCTION public.kyc_system_end()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$ SELECT set_config('peso.kyc_system_update', '', true); $$;

REVOKE ALL ON FUNCTION public.kyc_system_begin() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kyc_system_end()   FROM PUBLIC, anon, authenticated, service_role;

-- SECURITY INVOKER on purpose: current_user must be the caller's role.
CREATE OR REPLACE FUNCTION public.kyc_guard_verification_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_cols text[] := ARRAY[
    'is_verified', 'kyc_status', 'kyc_submission_id', 'kyc_verified_at', 'kyc_id_expires_on',
    'verified_for_year', 'verification_expires_at', 'verification_expired_at',
    'jobseeker_status', 'employer_status',
    'credentials_status', 'credentials_reviewed_at', 'credentials_reviewed_by', 'credentials_rejection_reason'
  ];
  v_new jsonb;
  v_old jsonb;
  c     text;
  v_subtype_changed boolean := false;
BEGIN
  IF current_setting('peso.kyc_system_update', true) = '1'
     OR current_user = 'service_role'
     OR coalesce(auth.role(), '') = 'service_role'
     OR (current_user IN ('postgres', 'supabase_admin') AND session_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- keys that are not columns of TG_TABLE are ignored
    NEW := jsonb_populate_record(NEW, jsonb_build_object(
      'is_verified', false,
      'kyc_status', 'none',
      'kyc_submission_id', NULL,
      'kyc_verified_at', NULL,
      'kyc_id_expires_on', NULL,
      'verified_for_year', NULL,
      'verification_expires_at', NULL,
      'verification_expired_at', NULL,
      'jobseeker_status', 'pending',
      'employer_status', 'pending',
      'credentials_status', 'unreviewed',
      'credentials_reviewed_at', NULL,
      'credentials_reviewed_by', NULL,
      'credentials_rejection_reason', NULL
    ));
    RETURN NEW;
  END IF;

  -- users: the role is never client-writable; a subtype change drops
  -- verification (switch_subtype runs under the flag and sets its own value)
  IF TG_TABLE_NAME = 'users' THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'verification fields are system-managed'
        USING errcode = '42501', detail = 'users.role';
    END IF;
    IF NEW.subtype IS DISTINCT FROM OLD.subtype THEN
      NEW.is_verified := false;
      v_subtype_changed := true;
    END IF;
  END IF;

  v_new := to_jsonb(NEW);
  v_old := to_jsonb(OLD);
  FOREACH c IN ARRAY v_cols LOOP
    CONTINUE WHEN NOT (v_new ? c);
    CONTINUE WHEN (v_new -> c) IS NOT DISTINCT FROM (v_old -> c);
    -- the coerced is_verified of a subtype change
    CONTINUE WHEN c = 'is_verified' AND v_subtype_changed;
    -- credential edits may downgrade the review (and clear its trail)
    CONTINUE WHEN v_new ->> 'credentials_status' = 'unreviewed'
              AND (c = 'credentials_status'
                   OR (c IN ('credentials_reviewed_at', 'credentials_reviewed_by', 'credentials_rejection_reason')
                       AND jsonb_typeof(v_new -> c) = 'null'));
    RAISE EXCEPTION 'verification fields are system-managed'
      USING errcode = '42501', detail = format('%s.%s', TG_TABLE_NAME, c);
  END LOOP;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.kyc_guard_verification_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_kyc_guard_verification ON public.users;
CREATE TRIGGER trg_kyc_guard_verification
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.kyc_guard_verification_columns();

DROP TRIGGER IF EXISTS trg_kyc_guard_verification ON public.jobseeker_profiles;
CREATE TRIGGER trg_kyc_guard_verification
  BEFORE INSERT OR UPDATE ON public.jobseeker_profiles
  FOR EACH ROW EXECUTE FUNCTION public.kyc_guard_verification_columns();

DROP TRIGGER IF EXISTS trg_kyc_guard_verification ON public.employer_profiles;
CREATE TRIGGER trg_kyc_guard_verification
  BEFORE INSERT OR UPDATE ON public.employer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.kyc_guard_verification_columns();

-- 5. Admin notification type ---------------------------------------------------
ALTER TABLE public.admin_notifications DROP CONSTRAINT IF EXISTS admin_notifications_type_check;
ALTER TABLE public.admin_notifications ADD CONSTRAINT admin_notifications_type_check
  CHECK (type IN ('user_verification_pending', 'job_posting_approval', 'system_alert', 'user_report',
                  'application_flagged', 'admin_account_event', 'kyc_review_pending'));
