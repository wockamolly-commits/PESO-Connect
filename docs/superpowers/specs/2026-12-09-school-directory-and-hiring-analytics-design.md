# School Directory and School Hiring Analytics — Design

Date: 2026-12-09
Status: approved by the user on 2026-12-09

## Intent

PESO admins want to see which schools' graduates actually get hired through
PESO Connect: a ranked list of schools by successful hires, with exact counts,
split between jobseekers who live in San Carlos City, Negros Occidental and
jobseekers who live anywhere else.

Today that ranking cannot be trusted, because the school is free text typed by
the jobseeker. The four hires in production come from four differently typed
names, and one profile's "school" is "College graduate". So the work has two
halves that depend on each other:

1. Make the school a controlled value (an official school directory, picked
   from a dropdown).
2. Build the analytics on top of it.

The reason PESO wants the ranking was asked and not answered. The design does
not depend on it.

## Goals

- Jobseekers pick their school from a dropdown filtered by city, in
  registration (step 4) and in profile edit.
- A jobseeker whose school is missing can type it and continue without being
  blocked.
- A typed school is checked automatically (exists, is in the chosen city,
  official spelling). Confident results join the official list. Everything else
  goes to a PESO admin for a decision.
- A new admin section ranks schools by number of hires, shows the exact count
  per school, and shows two separate groups with their own ranking and total:
  San Carlos City residents, and residents of everywhere else.
- Figures come from live application and profile records and reflect new hires
  without a deploy or manual step.

## Non-goals

- Vocational training institutions (`vocational_training[].institution`) stay
  free text.
- No change to matching, embeddings, resume export, CSV export, public profile
  or re-verification behaviour beyond what is listed under "What must keep
  working".
- No history of where a jobseeker lived at the time of hire. The split uses
  the jobseeker's current profile address.
- No multiple schools per jobseeker. The profile keeps one school, for the
  highest education level.
- No per-school drill-down into individual jobseekers' private details beyond
  what an admin can already see in All Users.

## Anti-goals

- A school that does not exist, or a misspelled duplicate, landing on the
  official list without a human or a web-confirmed check.
- A jobseeker unable to finish registration because their school is missing or
  the AI check is slow, down or out of quota.
- Hires silently disappearing from the ranking because an old typed name was
  never mapped. Unmapped hires must be visible as a counted "unverified school"
  bucket, not dropped.
- Verified jobseekers being thrown back into the re-verification queue because
  the system corrected the spelling of their school.

## Constraints found in the project

- A hire is `applications.status = 'hired'`, set by the employer in
  `src/pages/employer/JobApplicants.jsx` (single and bulk). There is no
  separate hires table. `application_status_history` records status changes.
- School lives in `jobseeker_profiles.school_name` (text). It is read by the
  resume export, CSV export, public profile RPC, admin cards, profile
  completeness, the re-verification trigger
  (`sql/add_reverification_trigger.sql`) and matching text.
- Jobseeker address is `jobseeker_profiles.province` / `city` / `barangay`,
  chosen from `src/data/psgc.json` (83 provinces, 1,653 cities and
  municipalities). There is more than one San Carlos City in the Philippines,
  so the split must test province and city together.
- Admin sections are gated by `SECTION_PERMISSIONS` in
  `src/utils/adminPermissions.js` and rendered from
  `src/pages/admin/Dashboard.jsx`; admin-only data goes through SECURITY
  DEFINER RPCs that call `public.has_admin_permission(auth.uid(), ...)`
  (pattern: `sql/secure_skill_insights_rpcs.sql`).
- The existing AI path is Cohere through the `ai-json` edge function. It has
  no web access. `verify_jwt` alone accepts the public anon key, so any new
  edge function must call `getAuthenticatedUser` itself.
- No school dataset exists in the repo, and no ready-made official download was
  found. DepEd and CHED lists are published in pieces or released on FOI
  request.

## Approaches considered

1. **Admin-managed list only**, with "not listed" entries reviewed by hand.
   Accurate, but every missing school waits on an admin.
2. **Fixed list shipped with the app.** Simple, but each new school needs a
   code change and the list cannot be complete.
3. **Compiled starting list plus "not listed" plus AI check plus admin
   fallback.** Chosen by the user. The starting list covers most jobseekers on
   day one, the AI check absorbs most of the rest, and admins only see the
   uncertain cases.

Within approach 3, the user chose the starting-list coverage: every level for
Negros Occidental and Negros Oriental, plus colleges and universities
nationwide. Nationwide all-levels was rejected as too large to check; San
Carlos-only was rejected as leaning too hard on the AI check.

## Decided by the user

- Dropdown replaces the typed School field, filtered by city.
- "My school isn't listed" lets the jobseeker type a name.
- AI verifies existence, city and official name; verified schools are added to
  the official list; uncertain ones go to PESO admin review.
- Analytics show two groups: San Carlos City, Negros Occidental residents, and
  everyone else, each with its own ranking and total.
- Starting-list coverage as above.
- Hires are kept in a permanent hire record, so historical counts survive the
  later deletion of a job posting, an application or an account.
- Everyone who attended a school counts by default, including current students
  and non-graduates. A "Graduates Only" toggle filters the analytics.
- Read-only production queries are allowed. Nothing may modify or delete
  production data without a separate go-ahead.
- Web search uses Tavily's free tier.
- Priorities: data accuracy, database integrity, backward compatibility.
  Existing records are preserved.

## Design (the author's calls unless marked as decided above)

### Data

New table `public.schools`:

- `id`, `name` (official name), a normalised name used for duplicate checks,
  `province`, `city` (same spellings as `psgc.json`), `level`
  (basic / tertiary / technical-vocational, where known)
- `status`: `approved`, `pending`, `rejected`
- `source`: `seed`, `ai_verified`, `admin`
- `submitted_by`, `reviewed_by`, timestamps, and the evidence the check
  returned (links and the AI's reasoning) so an admin can see why it passed
- unique on (normalised name, province, city) among non-rejected rows

`jobseeker_profiles` gains `school_id` (nullable, references `schools`).
`school_name` stays and always holds the display name, so every existing
reader keeps working unchanged. When a school is picked, both are written.

Reads: any signed-in or registering user can read approved schools for a city.
Writes: only through the submit function and admin RPCs.

### Jobseeker form

In `Step4Education.jsx` and `JobseekerProfileEdit.jsx`, the School text input
becomes:

- a city selector for the school, pre-filled with the jobseeker's own province
  and city from step 3, and changeable, because many jobseekers studied in a
  different city than they live in
- a searchable dropdown of approved schools in that city
- a "My school isn't listed" choice that reveals a text input

A typed school creates a `pending` row and links the profile to it. The
jobseeker sees "We're checking this school" and carries on. Existing
validation ("School name is required") still applies.

### Verification

New edge function `verify-school` (signed-in users only, rate limited per
user):

1. Normalise the typed name. If it matches an approved school in that city,
   link to it and stop.
2. Run a web search for the name and city, then ask the existing Cohere model
   to judge from the search results only: does it exist, is it in this city,
   what is the official name, and how confident.
3. Auto-approve only when the results confirm both the school and the city. If
   the corrected official name matches an existing approved school, link to
   that one instead of creating a duplicate.
4. Anything else, including search or AI failure, stays `pending` for admin
   review.

When a school's name is corrected (by AI or admin), every linked profile's
`school_name` is updated to match, without setting
`profile_modified_since_verification`.

Rejected schools: linked profiles keep their typed text with `school_id` null,
and the jobseeker is told to pick again.

This needs one new secret: a web search API key (Tavily suggested, free tier).

### Admin: school directory

A "Schools" admin section, gated by a new `manage_schools` permission:

- review queue of pending schools with the evidence, and approve / edit and
  approve / merge into an existing school / reject
- list of approved schools with their source; AI-added ones are labelled and
  can be edited, merged or removed
- add a school by hand

Pending count shows as a sidebar badge like the existing sections.

### Admin: School Hiring analytics

A "School Hiring" admin section, gated by a new `view_school_hiring`
permission, backed by an admin-only RPC that reads the permanent hire record
on every call (no materialised view).

New table `public.hire_records`, written by a database trigger when an
application's status becomes `hired` (the employer screens do not change):

- application id, job id, jobseeker id and employer id, stored without
  cascading deletes, so the row outlives the rows it came from
- snapshot of job title and employer name, for the breakdown after a deletion
- hired-at time
- unique per application, so re-marking does not double count
- if an application moves from `hired` to another status, the record is marked
  reversed and stops counting; it is never deleted
- existing hired applications are backfilled once, using
  `application_status_history` for the hire date where it exists

School, residence and graduation status are read from the jobseeker's current
profile while the profile exists, so school corrections and merges flow into
the ranking. They are copied onto the hire record only when the account is
deleted, so the hire keeps counting. (Author's call.)

- one hire = one non-reversed hire record
- school = the hired jobseeker's linked approved school
- "Graduates Only" excludes jobseekers with `did_not_graduate` or
  `currently_in_school` set
- group = "San Carlos City" when the jobseeker's province is Negros Occidental
  and city is San Carlos City; otherwise "Outside San Carlos City"

Sketch:

```
School Hiring                   [ ] Graduates only   [Refresh]

[ San Carlos City, Negros Occidental ]  [ Outside San Carlos City ]

Total hires: 12      Schools with hires: 5      Unverified school: 1

 #  School                                   City           Hires
 1  Central Philippine State University      San Carlos        5   >
 2  Colegio de Sta. Rita                     San Carlos        4   >
 3  ...
```

- the two groups are tabs; each has its own total and ranking
- ties rank equally and sort by name
- a row expands to show the exact count broken down by job title and employer
- hires whose jobseeker has no approved school are counted in "Unverified
  school" and never dropped
- the section loads fresh on open, has a Refresh button, and re-fetches on a
  short interval while open

### Existing accounts

A one-time mapping: each existing `school_name` is matched to the starting
list by normalised name. Unmatched names go through the same verification
path. Entries that are not schools end up rejected and show as "Unverified
school" until the jobseeker picks one.

### Starting list

Compiled from public sources (DepEd, CHED, TESDA and regional listings) into a
seed file in the repo, loaded by migration. City and province spellings must
match `psgc.json`. Each row records where it came from. Completeness is
best-effort and stated as such; the "not listed" path covers the gaps.

## Calls made after the reviewer pass (author's, not the user's)

- **Who compiles the starting list.** The builder compiles it from public
  sources and records the source per row. A row is "checked" when it appears
  in an official listing (DepEd, CHED, TESDA or a regional office) with a
  matching city. Rows found only on unofficial pages are left out. PESO admins
  can correct or remove any row in the Schools section afterwards.
- **Not a launch gate.** The feature can ship with Negros Occidental and
  Negros Oriental loaded first; nationwide colleges follow as a second seed
  load. The "not listed" path covers the gap in between.
- **Self-change versus system correction.** Updates made by the system
  (one-time mapping, AI or admin name correction, merge) never flag a profile
  for re-verification. A change made by the jobseeker flags it as today, with
  one exemption: picking the official entry whose normalised name equals the
  text already on the profile is treated as the same school and does not flag.
- **Which re-verification trigger is live.** The repo holds two trigger
  definitions that react to `school_name`. The builder must read the deployed
  definition (read-only) before changing either, and the bypass must cover
  whichever is live.

## What must keep working

- Registration save and resume, profile completeness, resume export, CSV
  export, public profile, admin jobseeker cards: all still read `school_name`.
- Re-verification: a jobseeker changing their own school still flags the
  profile; a system spelling correction does not.
- `fetchUserData(user.id)` is called after profile saves, as today.
- Employer hiring screens and their code are untouched; the hire record is
  written by the database.

## Left to the builder

- Exact column names and types, index choices, RLS policy wording.
- How the dropdown component is built (existing form components under
  `src/components/forms` and `src/components/common` first).
- The normalisation rule for school names and the exact confidence rule for
  auto-approval, provided both the school and the city are confirmed by search
  results.
- Rate limit numbers, refresh interval, and the exact stored spelling of San
  Carlos City in `psgc.json`.
- Where migrations live (`sql/` and `supabase/migrations/` as the repo does
  today) and test layout (tests next to source, shared mocks in
  `src/test/mocks/`).

## Needs from the user

- A web search API key, set as an edge function secret.
- A go-ahead before any migration or function is applied to the production
  database. Read-only production queries are approved. The mapping of
  existing names has not yet been sized beyond "about 25 distinct names".
- The Tavily key is set by the user as an edge function secret named
  `TAVILY_API_KEY`. It never goes in the repo, a `VITE_` variable or chat.
