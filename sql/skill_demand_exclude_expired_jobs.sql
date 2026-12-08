-- ============================================================
-- OPTIONAL — run only if you want demand to count postings that are
-- actually accepting applications.
--
-- Rebuilds skill_demand_by_category with the same rule the public Job
-- Listings page uses:
--   status = 'open' AND vacancies > 0 AND (deadline IS NULL OR deadline >= today)
--
-- Side effects to be aware of:
--   * Admin Skill Insights will show no demand while every open posting has a
--     past deadline (the case on 2026-12-09: all 14 open postings expired).
--   * get_top_demand_skills reads the same view, so "skills employers request"
--     suggestions in jobseeker registration and the employer job wizard go
--     empty under the same condition.
--
-- "Today" is evaluated in Asia/Manila. The view is a snapshot: a posting whose
-- deadline passes drops out at the next refresh (Skill Insights refreshes on
-- every load).
--
-- Run after sql/secure_skill_insights_rpcs.sql. Idempotent — safe to re-run.
-- ============================================================

DROP MATERIALIZED VIEW IF EXISTS public.skill_demand_by_category;

CREATE MATERIALIZED VIEW public.skill_demand_by_category AS
SELECT
  lower(coalesce(jp.category, 'uncategorized')) AS category,
  trim(requirement) AS requirement,
  count(*)::integer AS demand_count
FROM public.job_postings jp,
  LATERAL unnest(jp.requirements) AS requirement
WHERE jp.status = 'open'
  AND coalesce(jp.vacancies, 1) > 0
  AND (jp.deadline IS NULL OR jp.deadline >= (now() AT TIME ZONE 'Asia/Manila')::date)
  AND jp.requirements IS NOT NULL
  AND array_length(jp.requirements, 1) > 0
  AND trim(requirement) <> ''
GROUP BY lower(coalesce(jp.category, 'uncategorized')), trim(requirement);

CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_demand_category_req
  ON public.skill_demand_by_category (category, requirement);

CREATE INDEX IF NOT EXISTS idx_skill_demand_category_count
  ON public.skill_demand_by_category (category, demand_count DESC);

-- Recreating the view resets its privileges; keep direct client reads closed.
REVOKE ALL ON public.skill_demand_by_category FROM PUBLIC, anon, authenticated;
