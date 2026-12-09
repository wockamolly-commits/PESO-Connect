-- ============================================================
-- kyc_my_latest also returns the attempt's id_type and business_doc_type.
--
-- The verify-identity page preselects the ID type (and an employer's business
-- document type) of the last attempt when the user retries after a reload or
-- from the dashboard notice. Both values are the user's own choice from
-- kyc_start_submission; nothing else (checks, extracted fields, pose) is added.
--
-- The return type changes, so the function is dropped and recreated (CREATE OR
-- REPLACE cannot change OUT columns). Idempotent: safe to run again. 0002 drops
-- kyc_my_latest before recreating its 5-column version, so if you re-run 0002,
-- re-run this file after it.
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS public.kyc_my_latest();

CREATE FUNCTION public.kyc_my_latest()
RETURNS TABLE (id uuid, status text, reason_code text, user_message text, created_at timestamptz,
               id_type text, business_doc_type text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id, s.status, s.reason_code, s.user_message, s.created_at, s.id_type, s.business_doc_type
    FROM public.kyc_submissions s
   WHERE s.user_id = auth.uid()
   ORDER BY s.created_at DESC, s.id DESC
   LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.kyc_my_latest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kyc_my_latest() TO authenticated;

COMMIT;
