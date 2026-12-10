-- Permanent hire records: survive deletion of the application, job or jobseeker.
-- Idempotent. Read only through admin/analytics RPCs (no client access).

CREATE TABLE IF NOT EXISTS public.hire_records (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id           uuid NOT NULL UNIQUE,   -- no FK: must outlive the application
  job_id                   uuid,                   -- no FK
  jobseeker_id             uuid NOT NULL,          -- no FK
  employer_id              uuid,                   -- no FK
  job_title                text,
  employer_name            text,
  hired_at                 timestamptz NOT NULL DEFAULT now(),
  reversed_at              timestamptz,
  snap_school_id           uuid REFERENCES public.schools(id),
  snap_school_name         text,
  snap_province            text,
  snap_city                text,
  snap_did_not_graduate    boolean,
  snap_currently_in_school boolean,
  snapshot_at              timestamptz
);

CREATE INDEX IF NOT EXISTS hire_records_jobseeker_idx ON public.hire_records (jobseeker_id);
CREATE INDEX IF NOT EXISTS hire_records_hired_at_idx  ON public.hire_records (hired_at);

ALTER TABLE public.hire_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hire_records FROM PUBLIC, anon, authenticated;

-- Record / reverse a hire when applications.status changes. Null-tolerant for
-- ordinary data; genuine database errors propagate so the status change and its
-- hire record commit or fail together.
CREATE OR REPLACE FUNCTION public.applications_record_hire()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_employer_id uuid;
  v_title       text;
  v_emp_name    text;
BEGIN
    IF new.status = 'hired' THEN
      SELECT jp.employer_id,
             coalesce(new.job_title, jp.title),
             coalesce(nullif(ep.company_name, ''), nullif(jp.employer_name, ''), nullif(u.name, ''))
        INTO v_employer_id, v_title, v_emp_name
        FROM public.job_postings jp
        LEFT JOIN public.employer_profiles ep ON ep.id = jp.employer_id
        LEFT JOIN public.users u ON u.id = jp.employer_id
       WHERE jp.id = new.job_id;
      IF NOT FOUND THEN
        v_title := new.job_title;
      END IF;

      INSERT INTO public.hire_records AS hr
        (application_id, job_id, jobseeker_id, employer_id, job_title, employer_name, hired_at)
      VALUES
        (new.id, new.job_id, new.user_id, v_employer_id, v_title, v_emp_name, now())
      ON CONFLICT (application_id) DO UPDATE
        SET hired_at      = CASE WHEN hr.reversed_at IS NOT NULL THEN now() ELSE hr.hired_at END,
            reversed_at   = NULL,
            job_title     = coalesce(excluded.job_title, hr.job_title),
            employer_name = coalesce(excluded.employer_name, hr.employer_name),
            employer_id   = coalesce(excluded.employer_id, hr.employer_id);
    ELSIF tg_op = 'UPDATE' AND old.status = 'hired' THEN
      UPDATE public.hire_records
         SET reversed_at = now()
       WHERE application_id = new.id AND reversed_at IS NULL;
    END IF;
  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public.applications_record_hire() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_applications_hire_record ON public.applications;
CREATE TRIGGER trg_applications_hire_record
  AFTER INSERT OR UPDATE OF status ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.applications_record_hire();

-- Snapshot the jobseeker's school data into their hire records at deletion time.
CREATE OR REPLACE FUNCTION public.jobseeker_profiles_hire_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.hire_records
       SET snap_school_id           = coalesce(old.school_id, snap_school_id),
           snap_school_name         = old.school_name,
           snap_province            = old.province,
           snap_city                = old.city,
           snap_did_not_graduate    = old.did_not_graduate,
           snap_currently_in_school = old.currently_in_school,
           snapshot_at              = now()
     WHERE jobseeker_id = old.id;
  RETURN old;
END;
$$;

REVOKE ALL ON FUNCTION public.jobseeker_profiles_hire_snapshot() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobseeker_profiles_hire_snapshot ON public.jobseeker_profiles;
CREATE TRIGGER trg_jobseeker_profiles_hire_snapshot
  BEFORE DELETE ON public.jobseeker_profiles
  FOR EACH ROW EXECUTE FUNCTION public.jobseeker_profiles_hire_snapshot();

-- Insert a record for every hired application that has none (idempotent).
CREATE OR REPLACE FUNCTION public.reconcile_hire_records()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE n integer;
BEGIN
  INSERT INTO public.hire_records (application_id, job_id, jobseeker_id, employer_id, job_title, employer_name, hired_at)
  SELECT a.id, a.job_id, a.user_id, jp.employer_id,
         coalesce(a.job_title, jp.title),
         coalesce(nullif(ep.company_name, ''), nullif(jp.employer_name, ''), nullif(u.name, '')),
         coalesce((SELECT max(h.changed_at) FROM public.application_status_history h
                    WHERE h.application_id = a.id AND h.status = 'hired'),
                  a.updated_at, now())
    FROM public.applications a
    LEFT JOIN public.job_postings jp ON jp.id = a.job_id
    LEFT JOIN public.employer_profiles ep ON ep.id = jp.employer_id
    LEFT JOIN public.users u ON u.id = jp.employer_id
   WHERE a.status = 'hired'
  ON CONFLICT (application_id) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_hire_records() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_hire_records() TO service_role;

-- Backfill
SELECT public.reconcile_hire_records();
