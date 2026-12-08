-- ============================================================
-- Lock down the Skill Insights data surface.
--
-- Before this migration the following were reachable with only the public
-- anon key (no login):
--   * get_skill_gap_insights(integer)
--   * get_telemetry_source_stats()
--   * refresh_skill_demand_by_category()
--   * direct SELECT on the skill_demand_by_category materialized view
--
-- After:
--   * get_skill_gap_insights      -> signed-in users only. Still needed by the
--                                    employer job wizard (getSkillSupplyCounts),
--                                    so it is not restricted to admins.
--   * get_telemetry_source_stats  -> admins with view_skill_insights only.
--   * refresh_skill_demand_by_category -> signed-in users only.
--   * skill_demand_by_category    -> no direct client reads; the SECURITY
--                                    DEFINER RPCs keep working.
--
-- get_top_demand_skills stays callable by anon on purpose: the registration
-- wizard uses it before the user has a session.
--
-- Idempotent — safe to re-run.
-- ============================================================

-- 1. Skill gap RPC: signed-in users only.
REVOKE ALL ON FUNCTION public.get_skill_gap_insights(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_skill_gap_insights(integer) TO authenticated, service_role;

-- 2. Telemetry stats: admin-only, enforced inside the function because every
--    signed-in user shares the `authenticated` role.
CREATE OR REPLACE FUNCTION public.get_telemetry_source_stats()
RETURNS TABLE (
  source          text,
  total_accepted  bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_admin_permission(auth.uid(), 'view_skill_insights') THEN
    RAISE EXCEPTION 'insufficient_privilege: view_skill_insights permission required'
      USING errcode = '42501';
  END IF;

  RETURN QUERY
  SELECT
    t.source,
    count(*)
  FROM public.skill_recommendation_telemetry t
  GROUP BY t.source
  ORDER BY count(*) DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_telemetry_source_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_telemetry_source_stats() TO authenticated, service_role;

-- 3. Refresh helper: signed-in users only.
REVOKE ALL ON FUNCTION public.refresh_skill_demand_by_category() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_skill_demand_by_category() TO authenticated, service_role;

-- 4. No direct client reads of the materialized view.
REVOKE ALL ON public.skill_demand_by_category FROM PUBLIC, anon, authenticated;
