-- ============================================================
-- System-managed users.email + role allow-list on INSERT + notification dedupe.
--
-- public.users.email was client-writable (the KYC guard does not cover it), so
-- a user could set it to any address and make the email paths send there.
-- send-notification-email now reads the address from auth.users; this file
-- also makes the public.users copy a pure mirror:
--
--  1. users_guard_identity() (BEFORE INSERT OR UPDATE on public.users),
--     skipped exactly like the KYC guard (peso.kyc_system_update = '1', the
--     service role, or a direct postgres / supabase_admin session):
--       - UPDATE: a change of email is refused (42501, 'email is system-managed');
--       - INSERT: role/subtype must be one of the self-service pairs
--         (employer/NULL, user/jobseeker, user/homeowner) - 42501 otherwise;
--         email is overwritten with auth.users.email.
--     users.role on UPDATE stays with the KYC guard (unchanged).
--  2. sync_user_email(): AFTER UPDATE OF email ON auth.users copies the new
--     address into public.users, between kyc_system_begin() / kyc_system_end().
--  3. One-time backfill: every public.users.email that differs from
--     auth.users.email is reset to the auth address.
--  4. notifications.dedupe_key + partial unique index
--     (user_id, type, dedupe_key) WHERE dedupe_key IS NOT NULL, and a unique
--     index on (user_id) WHERE type = 'registration_received'. create-notification
--     sets the key (application rows: once per application; status rows: once
--     per application and status; registration: once per account) and treats
--     a conflict as "already sent". Older rows keep dedupe_key NULL. Duplicate
--     registration_received rows (if any) are reduced to the earliest first.
--  5. Clients may update only notifications.is_read (column grant), so they
--     cannot clear a dedupe_key or rewrite a row.
--
-- Idempotent - safe to re-run.
-- ============================================================

BEGIN;

-- 1. Guard -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.users_guard_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_auth_email text;
BEGIN
  -- Same bypass as the KYC guard. Note on signup: GoTrue connects as
  -- supabase_auth_admin and handle_new_user() is SECURITY DEFINER (owner
  -- postgres), so its INSERT arrives here with current_user = postgres but
  -- session_user = supabase_auth_admin: NOT bypassed. That is intended - the
  -- allow-list check below passes because handle_new_user() only writes
  -- allow-listed pairs, and the auth.users lookup succeeds because this
  -- (non-definer) trigger runs with the current_user postgres, which can read
  -- auth.users. A client INSERT (current_user authenticated) cannot read
  -- auth.users, so it fails even if some policy let it through.
  IF current_setting('peso.kyc_system_update', true) = '1'
     OR current_user = 'service_role'
     OR coalesce(auth.role(), '') = 'service_role'
     OR (current_user IN ('postgres', 'supabase_admin') AND session_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT (   (NEW.role = 'employer' AND NEW.subtype IS NULL)
            OR (NEW.role = 'user' AND NEW.subtype IN ('jobseeker', 'homeowner'))) THEN
      RAISE EXCEPTION 'role is system-managed'
        USING errcode = '42501', detail = 'users.role';
    END IF;
    SELECT a.email INTO v_auth_email FROM auth.users a WHERE a.id = NEW.id;
    IF v_auth_email IS NOT NULL THEN
      NEW.email := v_auth_email;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'email is system-managed'
      USING errcode = '42501', detail = 'users.email';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.users_guard_identity() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.users_guard_identity() FROM anon, authenticated;

DROP TRIGGER IF EXISTS trg_users_guard_identity ON public.users;
CREATE TRIGGER trg_users_guard_identity
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.users_guard_identity();

-- 2. Sync from auth.users ----------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_user_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email IS NULL OR NEW.email = '' THEN
    RETURN NEW;
  END IF;
  PERFORM public.kyc_system_begin();
  UPDATE public.users SET email = NEW.email
   WHERE id = NEW.id AND email IS DISTINCT FROM NEW.email;
  PERFORM public.kyc_system_end();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_user_email() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_user_email() FROM anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_email_changed ON auth.users;
CREATE TRIGGER on_auth_user_email_changed
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  WHEN (OLD.email IS DISTINCT FROM NEW.email)
  EXECUTE FUNCTION public.sync_user_email();

-- 3. Backfill ----------------------------------------------------------------
SELECT public.kyc_system_begin();
UPDATE public.users u
   SET email = a.email
  FROM auth.users a
 WHERE a.id = u.id
   AND a.email IS NOT NULL AND a.email <> ''
   AND u.email IS DISTINCT FROM a.email;
SELECT public.kyc_system_end();

-- 4. Notification dedupe -----------------------------------------------------
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS dedupe_key text;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_key_uidx
  ON public.notifications (user_id, type, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

-- registration_received rows written before this file (by a create-notification
-- deployed ahead of it) may repeat: keep the earliest per user, drop the rest,
-- so the unique index below can be created.
DELETE FROM public.notifications n
 USING public.notifications keep
 WHERE n.type = 'registration_received'
   AND keep.type = 'registration_received'
   AND keep.user_id = n.user_id
   AND (keep.created_at, keep.id) < (n.created_at, n.id);

CREATE UNIQUE INDEX IF NOT EXISTS notifications_registration_once_uidx
  ON public.notifications (user_id)
  WHERE type = 'registration_received';

-- 5. Clients update is_read only --------------------------------------------
REVOKE UPDATE ON public.notifications FROM anon, authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;

COMMIT;
