# School Directory and School Hiring Analytics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the typed School field with a verified school directory, and add an admin School Hiring section that ranks schools by hires, split by San Carlos City residents and everyone else.

**Architecture:** A `schools` table is the official list; `jobseeker_profiles.school_id` links to it while `school_name` stays as the display copy every existing reader uses. A database trigger writes a permanent `hire_records` row whenever an application becomes `hired`, and an admin-only RPC aggregates those records live. Unlisted schools are submitted as `pending`, checked by a `verify-school` edge function (Tavily search + the existing Cohere model), and either auto-approved or left for an admin queue.

**Tech Stack:** React 18, Vite, Tailwind, Vitest + Testing Library, Supabase Postgres (RLS, SECURITY DEFINER RPCs, triggers), Supabase Edge Functions (Deno), Cohere chat API, Tavily search API.

**Spec:** `docs/superpowers/specs/2026-12-09-school-directory-and-hiring-analytics-design.md`

## Global Constraints

- Production (`wyhevfmedkokvelzknrh`) is read-only until Task 12. Only `npx supabase db query --linked --read-only "..."` may touch it before then. Never pass `--yes`.
- No existing row is deleted or overwritten except `jobseeker_profiles.school_name` / `school_id` during the reviewed legacy mapping (Task 5), which records the old value first.
- `jobseeker_profiles.school_name` always holds the display name. No existing reader of it is changed.
- Rows in `schools` and `hire_records` are never hard-deleted.
- Both live re-verification triggers react to `school_name`: `trg_jobseeker_reverification` (`fn_set_jobseeker_reverification_flag`, normalised compare) and `trg_jobseeker_profiles_reverification_guard` (`jobseeker_profiles_reverification_guard`, exact compare). System updates must bypass both.
- San Carlos resident test, exactly: `province = 'Negros Occidental' AND city ILIKE 'San Carlos City%'`. Production holds both `San Carlos City` (48) and `San Carlos City, Negros Occidental` (4) under that province, and one `Pangasinan / San Carlos City` that must count as outside.
- Every new edge function calls `getAuthenticatedUser` from `_shared/auth.ts`; `verify_jwt` alone is not enough.
- Admin-only RPCs check `public.has_admin_permission(auth.uid(), '<perm>')` and raise errcode `42501` otherwise; `REVOKE ALL ... FROM PUBLIC, anon`.
- New migrations go in `supabase/migrations/` as `2026120900NN_<name>.sql`, idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`).
- UI field names stay snake_case to mirror the DB. Admin UI follows the dark slate styling of `src/pages/admin/SkillInsights.jsx`.
- The Tavily key exists only as the edge secret `TAVILY_API_KEY`. Never in the repo, never `VITE_`-prefixed.
- Work on a branch `feat/school-directory-hiring-analytics`, one commit per task.

## Review Focus

1. **Legacy city spelling.** A profile whose city is `San Carlos City, Negros Occidental` counts as a San Carlos resident, and the school picker still pre-fills its city. (Tests: Task 10 Step 1, Task 6 Step 1.)
2. **Verification outage.** Tavily or Cohere down, slow, over quota, or `TAVILY_API_KEY` missing: the school stays `pending`, the jobseeker's save succeeds, nothing is auto-approved. (Test: Task 8 Step 1.)
3. **Hire, un-hire, re-hire.** An application marked hired, moved back to shortlisted, then hired again counts as exactly one hire; left un-hired it counts as zero. (Test: Task 2 Step 1.)
4. **Same unlisted school submitted twice.** Two jobseekers typing the same school in the same city (different capitalisation or punctuation) end up linked to one row. (Test: Task 1 Step 1.)
5. **AI invents a name.** The model returns an official name that appears in none of the search results: no auto-approval. (Test: Task 8 Step 1.)

---

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/202612090002_school_directory.sql` | `schools`, `school_name_norm`, `school_id`, read/submit RPCs |
| `supabase/migrations/202612090003_hire_records.sql` | `hire_records`, triggers, backfill |
| `supabase/migrations/202612090004_school_review_rpcs.sql` | re-verification bypass, verification and admin review RPCs |
| `supabase/migrations/202612090005_school_hiring_stats.sql` | `get_school_hiring_stats` |
| `supabase/migrations/202612090006_seed_schools_negros.sql`, `..0007_seed_schools_tertiary_ph.sql` | generated seed loads |
| `supabase/migrations/202612090008_map_legacy_schools.sql` | generated legacy mapping |
| `supabase/seed/schools_negros.json`, `schools_tertiary_ph.json`, `legacy_school_map.json` | reviewed source data |
| `supabase/tests/*.sql` | SQL assertions run on the local stack |
| `scripts/build-schools-seed.js` | JSON → seed/mapping migrations |
| `src/utils/schoolName.js` (+ `supabase/functions/_shared/schoolName.ts`) | name normalisation mirror |
| `src/services/schoolService.js` | client access to school RPCs |
| `src/components/forms/SchoolPicker.jsx` | city + school dropdown + "not listed" |
| `supabase/functions/verify-school/index.ts`, `_shared/schoolVerification.ts` | search, judge, decide |
| `src/components/admin/SchoolDirectorySection.jsx` | admin queue and list |
| `src/pages/admin/SchoolHiring.jsx` | analytics page |

---

### Task 0: Local database for SQL tests

**Files:**
- Create: `supabase/tests/README.md`

- [ ] **Step 1:** Create the branch `feat/school-directory-hiring-analytics`.
- [ ] **Step 2:** Dump the production schema only (read-only): `npx supabase db dump --linked --schema public -f "<scratchpad>/prod_schema.sql"`. Do not dump data.
- [ ] **Step 3:** Start the local stack (`npx supabase start`, needs Docker Desktop running) and load the dump into it with `psql` against the local DB URL the command prints.
- [ ] **Step 4:** Verify: `select count(*) from pg_trigger where tgrelid='public.jobseeker_profiles'::regclass and not tgisinternal` returns 3 locally.
- [ ] **Step 5:** Write `supabase/tests/README.md`: the three commands above and "run each `*.sql` test with `psql -v ON_ERROR_STOP=1 -f`; each file wraps itself in `BEGIN; ... ROLLBACK;` and fails via `RAISE EXCEPTION`". Commit.

If Docker cannot run, stop and report; do not substitute production.

### Task 1: School directory schema

**Files:**
- Create: `supabase/migrations/202612090002_school_directory.sql`, `supabase/tests/school_directory.test.sql`, `src/utils/schoolName.js`, `src/utils/schoolName.test.js`, `supabase/functions/_shared/schoolName.ts`

**Interfaces — Produces:**
- `public.school_name_norm(text) returns text` (immutable): lowercase; `&` → `and`; every run of characters other than letters/digits → one space; trim. Accented letters are kept (`Tañon` stays `tañon`).
- `normalizeSchoolName(name: string): string` in JS and TS, identical behaviour.
- Table `public.schools(id uuid pk, name text not null, name_norm text generated always as (school_name_norm(name)) stored, province text not null, city text not null, level text null check in ('basic','tertiary','techvoc'), status text not null default 'pending' check in ('approved','pending','rejected'), source text not null check in ('seed','ai_verified','admin','user_submitted'), merged_into uuid null references schools(id), submitted_by uuid null, reviewed_by uuid null, evidence jsonb null, created_at, updated_at)`; unique index on `(name_norm, province, city) where status <> 'rejected'`; RLS enabled with no client policies.
- `jobseeker_profiles.school_id uuid null references public.schools(id)` (no cascade), indexed.
- `list_schools(p_province text, p_city text) returns table(id uuid, name text, level text)`: approved only, ordered by name; `authenticated`.
- `get_school(p_id uuid) returns table(id uuid, name text, province text, city text, status text)`: `authenticated`.
- `submit_school(p_name text, p_province text, p_city text) returns table(id uuid, name text, status text)`: requires `auth.uid()`; returns the existing non-rejected row with the same norm/province/city if there is one, else inserts `pending` / `user_submitted`; raises `P0001 'school_submission_limit'` when the caller already created 5 schools in the last 24 hours; rejects names shorter than 3 characters.

- [ ] **Step 1: Write failing tests.** `schoolName.test.js`:

```js
it.each([
  ['  CPSU - DJVV Campus ', 'cpsu djvv campus'],
  ['St. Paul University Dumaguete', 'st paul university dumaguete'],
  ['Tañon College', 'tañon college'],
  ['Asian college of technology', 'asian college of technology'],
  ['Arts & Trades', 'arts and trades'],
  ['', ''],
])('normalizes %j', (input, out) => expect(normalizeSchoolName(input)).toBe(out))
```

`school_directory.test.sql` asserts: `school_name_norm` gives the same six outputs; `submit_school('colegio de sta rita','Negros Occidental','San Carlos City')` after `submit_school('Colegio de Sta. Rita', ...)` by a second user returns the same id and one row exists; the sixth submission in 24h by one user raises `school_submission_limit`; `list_schools` omits pending and rejected rows; calling `submit_school` with `auth.uid()` null raises.
- [ ] **Step 2:** Run `npx vitest run src/utils/schoolName.test.js` and the SQL test. Expected: both fail (missing module / missing function).
- [ ] **Step 3:** Implement the migration and the two normalisers. In SQL tests, simulate users with `set local request.jwt.claims`.
- [ ] **Step 4:** Re-run both. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 2: Permanent hire records

**Files:**
- Create: `supabase/migrations/202612090003_hire_records.sql`, `supabase/tests/hire_records.test.sql`

**Interfaces — Produces:**
- Table `public.hire_records(id uuid pk, application_id uuid not null unique, job_id uuid, jobseeker_id uuid not null, employer_id uuid, job_title text, employer_name text, hired_at timestamptz not null, reversed_at timestamptz null, snap_school_id uuid null references schools(id), snap_school_name text, snap_province text, snap_city text, snap_did_not_graduate boolean, snap_currently_in_school boolean, snapshot_at timestamptz null)`. `application_id`, `job_id`, `jobseeker_id`, `employer_id` carry no foreign keys. RLS enabled, no client policies.
- Trigger `trg_applications_hire_record` AFTER INSERT OR UPDATE OF status ON `applications`: status becomes `hired` → upsert on `application_id`, clearing `reversed_at` and keeping the original `hired_at` only when the row was never reversed; status leaves `hired` → set `reversed_at = now()`. `employer_name` comes from the employer's profile (confirm the column in the dumped schema; fall back to `users.name`).
- Trigger `trg_jobseeker_profiles_hire_snapshot` BEFORE DELETE ON `jobseeker_profiles`: copy school, province, city and the two graduation flags into the `snap_*` columns of that jobseeker's records and set `snapshot_at`.
- Backfill (in the migration, idempotent via `ON CONFLICT DO NOTHING`): one record per application with `status = 'hired'`; `hired_at` = latest `application_status_history.changed_at` with `status='hired'` for it, else `applications.updated_at`.

- [ ] **Step 1: Write the failing SQL test** asserting, on fixture rows it inserts: hire → 1 record, `reversed_at` null; hire → shortlisted → `reversed_at` set; → hired again → still 1 record, `reversed_at` null; deleting the job posting (cascades the application) leaves the record with its `job_title`; deleting the jobseeker's `users` row leaves the record with `snap_school_name`, `snap_city` and `snapshot_at` filled; running the backfill twice adds nothing.
- [ ] **Step 2:** Run it. Expected: FAIL, relation `hire_records` does not exist.
- [ ] **Step 3:** Implement the migration. SECURITY DEFINER trigger functions with `set search_path = public`.
- [ ] **Step 4:** Run the test. Expected: PASS. Also confirm `trg_applications_guard_vacancies` still fires (hire a fixture applicant and check vacancies are unchanged from pre-migration behaviour).
- [ ] **Step 5:** Commit.

### Task 3: Re-verification bypass and review RPCs

**Files:**
- Create: `supabase/migrations/202612090004_school_review_rpcs.sql`, `supabase/tests/school_review.test.sql`

**Interfaces — Consumes:** Task 1 tables and `school_name_norm`.
**Produces:**
- Both trigger functions recreated **from their deployed text** (`select pg_get_functiondef('public.fn_set_jobseeker_reverification_flag'::regproc)` and the same for `jobseeker_profiles_reverification_guard`, read-only on production), changing only the `school_name` comparison to: changed when `current_setting('peso.school_system_update', true) is distinct from '1'` AND `school_name_norm(NEW.school_name) is distinct from school_name_norm(OLD.school_name)`. Everything else byte-for-byte.
- Internal `school_relink_profiles(p_from uuid, p_to uuid)`: sets `peso.school_system_update` to `'1'` transaction-locally, points profiles at `p_to` and sets their `school_name` to its name. Not granted to clients.
- `school_apply_verification(p_school_id uuid, p_official_name text, p_evidence jsonb) returns text`: `service_role` only; acts only on `pending` rows. If an approved school already has the same norm/province/city → relink to it, mark the pending row `rejected` with `merged_into`, return `'merged'`. Otherwise rename, set `approved` / `ai_verified`, store evidence, sync linked profiles, return `'approved'`.
- `admin_list_schools(p_status text, p_search text, p_limit int default 50, p_offset int default 0) returns table(id, name, province, city, level, status, source, evidence, submitted_by, created_at, linked_profiles bigint, total_count bigint)`.
- `admin_review_school(p_school_id uuid, p_action text, p_name text default null, p_province text default null, p_city text default null, p_level text default null, p_merge_into uuid default null) returns void`: actions `approve` (optionally with corrected fields; source becomes `admin` unless already `ai_verified`/`seed`), `update`, `merge` (requires an approved `p_merge_into`), `reject` (linked profiles get `school_id = null`, `school_name` untouched).
- `admin_add_school(p_name text, p_province text, p_city text, p_level text) returns uuid`: approved / `admin`.
- All three admin RPCs require `manage_schools` and set `reviewed_by`.

- [ ] **Step 1: Write the failing SQL test**: a verified jobseeker linked to pending "CPSU - DJVV Campus"; `school_apply_verification` with a different official name renames the profile's `school_name` and leaves `profile_modified_since_verification` false; the same jobseeker changing `school_name` themselves to a different school sets it true; changing only capitalisation/punctuation themselves leaves it false; a verified jobseeker changing `first_name` still sets it true under both triggers; `merge` relinks and marks `merged_into`; `reject` nulls `school_id` and keeps `school_name`; each admin RPC raises `42501` for a caller without `manage_schools`; `school_apply_verification` on an already-approved row changes nothing.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Diff each recreated trigger function against its deployed definition and confirm only the school line differs; paste both diffs into the commit message.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 4: Compile the starting school list

**Files:**
- Create: `supabase/seed/schools_negros.json`, `supabase/seed/schools_tertiary_ph.json`, `scripts/build-schools-seed.js`, `src/test/schoolsSeed.test.js`, generated `supabase/migrations/202612090006_seed_schools_negros.sql`, `...0007_seed_schools_tertiary_ph.sql`

**Interfaces — Produces:** seed rows `{ name, province, city, level, source_url }`; migrations inserting them as `approved` / `seed` with `ON CONFLICT DO NOTHING` on the unique index, `evidence = {"source_url": ...}`.

- [ ] **Step 1: Write the failing test** `schoolsSeed.test.js`, for both files: every `province` and `city` exists as a pair in `src/data/psgc.json`; `level` is one of the three values; every row has an `https` `source_url`; no two rows share `normalizeSchoolName(name)` + province + city; `schools_negros.json` contains only Negros Occidental and Negros Oriental and has at least one `basic` and one `tertiary` school for San Carlos City; `schools_tertiary_ph.json` contains only `tertiary`/`techvoc`.
- [ ] **Step 2:** Run. Expected: FAIL, files missing.
- [ ] **Step 3:** Compile `schools_negros.json`: all levels, both provinces, from official listings only (DepEd school lists and division offices, CHED regional lists, TESDA registered institutions, UniFAST HEI list). A school found only on unofficial pages is left out. Use the official name as listed. It must include every real school among the 29 names currently in production (list them with the read-only query in Task 5 Step 1).
- [ ] **Step 4:** Compile `schools_tertiary_ph.json` the same way for colleges and universities in all other provinces.
- [ ] **Step 5:** Implement `scripts/build-schools-seed.js` (Node, no new dependencies) to emit the two migrations; run it; run the test. Expected: PASS. Record row counts per province in the commit message, and state plainly in it which provinces are known to be incomplete.
- [ ] **Step 6:** Commit.

### Task 5: Map existing accounts

**Files:**
- Create: `supabase/seed/legacy_school_map.json`, generated `supabase/migrations/202612090008_map_legacy_schools.sql`, `supabase/tests/legacy_map.test.sql`
- Modify: `scripts/build-schools-seed.js`

**Interfaces — Produces:** table `public.school_legacy_map_log(profile_id uuid, old_school_name text, new_school_id uuid, mapped_at timestamptz)`; map entries `{ typed, action: 'link', name, province, city }` or `{ typed, action: 'unverified', reason }`.

- [ ] **Step 1:** Read-only on production: `select coalesce(nullif(trim(school_name),''),'(blank)') s, count(*) from public.jobseeker_profiles group by 1 order by 2 desc`. Expect 29 distinct values over 57 profiles.
- [ ] **Step 2:** Write `legacy_school_map.json` with one entry per distinct typed value. `link` only when the seed holds that school; variants of one school (`Central Philippine State University`, `Central Philippines State University`, campus-suffixed forms) map to the specific campus only when the typed text names it, otherwise `unverified` with a reason. `College graduate` and blank are `unverified`.
- [ ] **Step 3: Write the failing SQL test**: after seed + mapping on fixture profiles, a `link` profile has `school_id` set, `school_name` equal to the official name, a log row holding the old text, and `profile_modified_since_verification` unchanged; an `unverified` profile is untouched; running the mapping twice changes nothing.
- [ ] **Step 4:** Extend the build script to emit the mapping migration (matches on exact trimmed `school_name`, sets the bypass flag, writes the log first). Run the test. Expected: PASS.
- [ ] **Step 5:** Produce a dry-run table for the user (typed value, profiles affected, target school or reason) from the JSON and the Step 1 counts, and include it in the Task 12 hand-off. Commit.

### Task 6: School service and picker

**Files:**
- Create: `src/services/schoolService.js`, `src/services/schoolService.test.js`, `src/components/forms/SchoolPicker.jsx`, `src/components/forms/SchoolPicker.test.jsx`

**Interfaces — Produces:**
- `listSchools(province, city): Promise<{id,name,level}[]>`, `getSchool(id): Promise<{id,name,province,city,status}|null>`, `submitSchool({name, province, city}): Promise<{id,name,status}>` (maps `school_submission_limit` to the message `You've added several schools today. Please try again tomorrow or contact PESO.`), `requestSchoolVerification(schoolId): Promise<void>` (invokes `verify-school`, never throws).
- `<SchoolPicker value={{ school_id, school_name }} defaultProvince defaultCity onChange={({ school_id, school_name }) => …} error />`. Province and city selectors built from `psgc.json` like `Step3ContactEmployment.jsx`; searchable school list; last option `My school isn't listed`; typed entry calls `submitSchool` on confirm, then `requestSchoolVerification`, and shows `We're checking this school. You can continue.`

- [ ] **Step 1: Write failing tests.** Service: each function calls the right RPC with the right parameter names; `requestSchoolVerification` resolves when the invoke rejects. Picker: pre-fills city `San Carlos City` when `defaultCity` is `San Carlos City, Negros Occidental`; changing city reloads the list; choosing a school calls `onChange({ school_id, school_name })` with the official name; choosing "not listed", typing `Tanon College` and confirming calls `submitSchool` then `onChange` with the returned id; a `submitSchool` failure shows the message and leaves the previous value; with a `school_id` and no defaults it loads the school's own city via `getSchool`; a legacy value (`school_name` set, `school_id` null) shows `Please select your school from the list` with the old text visible.
- [ ] **Step 2:** Run both test files. Expected: FAIL.
- [ ] **Step 3:** Implement, reusing `src/test/mocks/` for Supabase.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 7: Use the picker in registration and profile edit

**Files:**
- Modify: `src/components/registration/Step4Education.jsx:167`, `src/components/registration/Step4Education.test.jsx`, `src/pages/JobseekerRegistration.jsx` (initial state ~126, hydrate ~239, save ~486), `src/pages/JobseekerProfileEdit.jsx` (state ~206, hydrate ~419, field ~1235, save payload)

**Interfaces — Consumes:** `SchoolPicker` (Task 6).

- [ ] **Step 1: Write failing tests** in `Step4Education.test.jsx`: the picker renders in place of the text input with defaults taken from `formData.province` / `formData.city`; selecting a school sets both `school_id` and `school_name` on form data; the existing "School name is required" error still shows when `school_name` is empty.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Replace the input in both pages; add `school_id` to initial state, hydration from `userData`, and both save payloads. Leave every other field and the vocational training inputs as they are. Profile edit keeps calling `fetchUserData(user.id)` after save.
- [ ] **Step 4:** Run `npx vitest run src/components/registration src/pages/JobseekerProfileEdit` and the full `npm test`. Expected: PASS, no previously passing test fails.
- [ ] **Step 5:** Commit.

### Task 8: `verify-school` edge function

**Files:**
- Create: `supabase/functions/_shared/schoolVerification.ts`, `src/services/schoolVerification.test.js` (imports the TS module, as `deterministicParity.test.js` does for the shared scorer), `supabase/functions/verify-school/index.ts`
- Modify: `supabase/config.toml` (function entry, `verify_jwt = true`)

**Interfaces — Consumes:** `school_apply_verification` (Task 3), `normalizeSchoolName` (Task 1).
**Produces:**
- `decideVerification(judgement, results): { action: 'approve' | 'review', officialName?: string, reason: string }` where `judgement = { exists: boolean, in_city: boolean, official_name: string, confidence: 'high'|'medium'|'low', evidence_urls: string[] }` and `results = { url, title, content }[]`. Approve only when all hold: `exists`, `in_city`, `confidence === 'high'`; at least one `evidence_urls` entry is the URL of a result; and that result's title or content, normalised, contains the normalised `official_name`. Everything else is `review`.
- `POST verify-school { school_id }` → `{ status: 'approved' | 'merged' | 'pending' }`. Signed-in caller must be the row's `submitted_by`. Missing `TAVILY_API_KEY`, any non-200 from Tavily or Cohere, a 10 s timeout, or unparseable JSON → respond 200 `{ status: 'pending' }` and write the reason into the row's `evidence`. Cohere call follows `ai-json` (same model, `response_format: json_object`, temperature 0), with the search results as the only permitted evidence in the prompt.

- [ ] **Step 1: Write failing tests** for `decideVerification`: full match → `approve` with the official name; `confidence: 'medium'` → `review`; `in_city: false` → `review`; evidence URL not among the results → `review`; official name absent from every result's text → `review`; empty results → `review`; malformed judgement (missing fields) → `review`.
- [ ] **Step 2:** Run `npx vitest run src/services/schoolVerification.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement the decision module, then the function.
- [ ] **Step 4:** Run the test. Expected: PASS. Serve locally (`npx supabase functions serve verify-school`) without `TAVILY_API_KEY` and POST a pending school id as a signed-in local user. Expected: 200 `{ "status": "pending" }`, row still `pending`, anonymous call returns 401.
- [ ] **Step 5:** Commit.

### Task 9: Admin permissions and Schools section

**Files:**
- Modify: `src/utils/adminPermissions.js` (add `view_school_hiring`, `manage_schools` to `ALL_PERMISSIONS`; `school_hiring: 'view_school_hiring'`, `schools: 'manage_schools'` to `SECTION_PERMISSIONS`), its test file if present, `src/components/admin/AdminSidebar.jsx` (items `School Hiring` with `GraduationCap`, `Schools` with `School`, after `skill_insights`), `src/components/admin/index.js`, `src/pages/admin/Dashboard.jsx` (render both sections behind `hasAdminPermission`, pending-schools sidebar badge)
- Create: `src/components/admin/SchoolDirectorySection.jsx`, `SchoolDirectorySection.test.jsx`

**Interfaces — Consumes:** `admin_list_schools`, `admin_review_school`, `admin_add_school` (Task 3).

- [ ] **Step 1:** Read-only on production: check whether `admin_access.permissions` has a check constraint or trigger limiting allowed values. If it does, add the two values in a new idempotent migration `202612090009_school_admin_permissions.sql`.
- [ ] **Step 2: Write failing tests**: a sub-admin with only `manage_schools` sees `schools` and not `school_hiring` from `getVisibleAdminSections`; the section lists pending schools with their evidence links; Approve calls `admin_review_school` with `p_action: 'approve'`; editing the name then approving sends `p_name`; Reject asks for confirmation first; Merge requires choosing an approved school; AI-added rows show an `AI-verified` badge; an RPC error is shown and the row stays.
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4:** Implement with tabs `Pending review` / `Approved` / `Rejected`, search, pagination and an `Add school` form, modelled on `UserManagementSection.jsx`.
- [ ] **Step 5:** Run the new tests and `npm test`. Expected: PASS. Commit.

### Task 10: Hiring statistics RPC

**Files:**
- Create: `supabase/migrations/202612090005_school_hiring_stats.sql`, `supabase/tests/school_hiring_stats.test.sql`

**Interfaces — Consumes:** `hire_records`, `schools`, `jobseeker_profiles`.
**Produces:** `get_school_hiring_stats(p_graduates_only boolean default false) returns table(resident_group text, school_id uuid, school_name text, school_city text, hires bigint, people bigint, breakdown jsonb)`. `resident_group` is `'san_carlos'` or `'outside'`. One row per group and approved school; hires with no approved school form one row per group with `school_id` null and `school_name` `'Unverified school'`. Reads the live profile, falling back to `snap_*` when the profile is gone. Excludes records with `reversed_at` set. `breakdown` is `[{ job_title, employer_name, hires }]` ordered by hires descending. Requires `view_school_hiring`.

- [ ] **Step 1: Write the failing SQL test** on fixtures: residents with city `San Carlos City` and `San Carlos City, Negros Occidental` (province Negros Occidental) both land in `san_carlos`; `Pangasinan / San Carlos City` and `Cebu / Cebu City` land in `outside`; one jobseeker hired for two jobs gives `hires = 2`, `people = 1`; a reversed record is not counted; a jobseeker linked to a pending school counts under `Unverified school`; `p_graduates_only = true` drops jobseekers with `did_not_graduate` or `currently_in_school` true; after deleting a hired jobseeker's account the hire still counts under the same school and group; the sum of `hires` over all rows equals the count of non-reversed records; a caller without the permission gets `42501`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement (STABLE, SECURITY DEFINER, `set search_path = public`, revoke from `PUBLIC, anon`).
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 11: School Hiring page

**Files:**
- Create: `src/pages/admin/SchoolHiring.jsx`, `src/pages/admin/SchoolHiring.test.jsx`
- Modify: `src/pages/admin/Dashboard.jsx` (render for `school_hiring`)

**Interfaces — Consumes:** `get_school_hiring_stats` row shape (Task 10).
**Produces:** `rankSchools(rows)` → verified-school rows sorted by `hires` desc then `school_name` asc, each with `rank` using competition ranking (5, 5, 3 → 1, 1, 3); `summarize(rows)` → `{ totalHires, schoolsWithHires, unverifiedHires }` where `totalHires` includes unverified.

- [ ] **Step 1: Write failing tests.** Pure: `rankSchools` on hires `[3,5,5]` with names C, B, A gives order A(1), B(1), C(3) and never includes the `school_id: null` row; `summarize` on hires 5, 3 and unverified 2 gives `{ totalHires: 10, schoolsWithHires: 2, unverifiedHires: 2 }`; both handle `[]`. Component: two tabs labelled `San Carlos City, Negros Occidental` and `Outside San Carlos City`, each showing only its group's rows and totals; ticking `Graduates only` re-calls the RPC with `p_graduates_only: true`; expanding a row lists its breakdown with counts; Refresh re-fetches; with fake timers the RPC is called again after 60 s and the interval is cleared on unmount; an empty group shows `No hires recorded yet for this group.`; an RPC error shows the retry state used in `SkillInsights.jsx`.
- [ ] **Step 2:** Run `npx vitest run src/pages/admin/SchoolHiring.test.jsx`. Expected: FAIL.
- [ ] **Step 3:** Implement, following `SkillInsights.jsx` for layout, loading and error states. A failed background refresh keeps the last figures and shows a small "could not refresh" note.
- [ ] **Step 4:** Run the file, then `npm test`, `npm run lint`, `npm run build`. Expected: all pass.
- [ ] **Step 5:** Commit.

### Task 12: Hand-off for production (stops for the user's go-ahead)

- [ ] **Step 1:** Run every `supabase/tests/*.sql` on the local stack in migration order from a fresh schema load. Expected: all pass.
- [ ] **Step 2:** Read-only on production, record the "before" figures: profile count, distinct `school_name` count, hired application count, and `profile_modified_since_verification` true count.
- [ ] **Step 3:** Present to the user and wait: the migration order (0002 → 0009), the Task 5 dry-run table, seed row counts and known gaps, and the key set-up command they run themselves so the key never appears in chat: `npx supabase secrets set TAVILY_API_KEY=<their key> --project-ref wyhevfmedkokvelzknrh`, then `npx supabase functions deploy verify-school`.
- [ ] **Step 4 (only after an explicit go-ahead):** apply the migrations in order, then re-run the Step 2 queries. Expected: profile count unchanged; hire records equal hired applications; `profile_modified_since_verification` true count unchanged; `sum(hires)` from `get_school_hiring_stats` (called as an admin in the app) equals the hired application count.
- [ ] **Step 5:** Open the PR from the branch. Do not merge.
