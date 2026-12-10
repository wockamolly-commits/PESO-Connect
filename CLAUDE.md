# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev              # Vite dev server on :5173 (opens browser)
npm run build            # Production build to dist/
npm run preview          # Preview built output
npm run lint             # ESLint across the repo
npm test                 # Vitest (run once)
npm run test:watch       # Vitest in watch mode
npm run test:coverage    # Vitest with v8 coverage
```

Run a single test file: `npx vitest run src/pages/Login.test.jsx`
Run tests by name: `npx vitest run -t "renders login"`

Vitest uses `jsdom` and `src/test/setup.js`. The `.worktrees/**` folder is excluded from test discovery.

## Stack

React 18 + Vite + React Router 6 + TailwindCSS, Supabase (`@supabase/supabase-js`) for auth/DB/storage/realtime, Supabase Edge Functions (Deno/TypeScript) for matching and notification email. Gemini (`@google/genai`) and Cohere (server-side) are used for AI-assisted matching/explanations.

## Architecture

### Auth + user data flow (central)
`src/contexts/AuthContext.jsx` is the single source of truth for the logged-in user. It:
- Wraps the app in `AuthProvider` (see `src/App.jsx`).
- On login/session restore, calls `fetchUserData(userId)` which **merges** `public.users` (base record) with the appropriate role profile table (`jobseeker_profiles`, `employer_profiles`, or `individual_profiles` — "homeowner" in UI maps to `individual` in the DB). The merged object is what the rest of the app consumes as `userData`.
- Caches the merged profile in `localStorage` under `peso-profile-${userId}` so the navbar/dashboard render immediately on reload without a "User" flash. `createAccount`, `saveRegistrationStep`, and `completeRegistration` all keep this cache in sync.
- Exposes `fetchUserData` in the context value — pages that mutate profile data (e.g. `JobseekerProfileEdit`) must call it after saving so the merged cache refreshes.
- Uses `signOut({ scope: 'local' })` for instant logout (no server round-trip).
- `onAuthStateChange` hydrates from the localStorage cache first, then replaces with the fresh merged fetch.

When adding a new profile field, it must be added to (a) the role profile table migration in `sql/`, (b) the registration page that writes it, (c) the profile-edit page, and (d) anywhere `fetchUserData`'s merge consumers read it. The base `public.users` row is auto-created on signup by the DB trigger `handle_new_user()` (see `sql/create_trigger_new_user.sql`).

### Roles and routing
Three end-user roles: `jobseeker`, `employer`, `homeowner` (DB: `individual`), plus `admin`. Role gating is done in `src/App.jsx` via `<ProtectedRoute allowedRoles={[...]} requireVerified>`. Admin routes live under `/admin/*` and the navbar/footer are hidden for them (`AppContent` in `App.jsx`).

Registration is a multi-step wizard with resumable state — `users.registration_step` + `registration_complete` drive `RegistrationContinue.jsx`. Separate registration pages per role (`JobseekerRegistration`, `EmployerRegistration`, `HomeownerRegistration`) and matching profile-edit pages share form components under `src/components/registration` and `src/components/forms`.

Employer `PostJob` is reused in edit mode via the `/edit-job/:id` route (detects an `:id` param and switches between insert and update). `MyListings` surfaces per-job Edit/View/Delete actions.

### Database
Supabase Postgres. Key tables (see `sql/` for migrations — applied in roughly numeric/phase order):
- `public.users` — base user (id, email, role, registration state, verification)
- `public.jobseeker_profiles` / `employer_profiles` / `individual_profiles` — role-specific fields (skills, work_experiences, company info, etc.)
- `public.job_postings` + `public.applications` (UNIQUE on `(job_id, user_id)`) — `sql/phase3_jobs_tables.sql`
- `public.conversations` (text PK formed from sorted `uid1_uid2`, `text[]` participants) + `public.messages` — `sql/phase5_messaging_tables.sql`, with Supabase Realtime publication enabled
- Embeddings/matching tables — `sql/create_hybrid_matching_tables.sql`, `sql/add_match_scoring_columns.sql`

RLS policies are spread across the migration files; check `phase2_public_read_policies.sql`, `add_applicant_update_policy.sql` etc. when touching read/write access.

#### Schools
Migrations `supabase/migrations/202612090002`–`0009` (order and warnings in `supabase/migrations/README.md`; SQL tests in `supabase/tests/`, local database only).
- Tables (RLS on, no client policies; all access through SECURITY DEFINER RPCs):
  - `public.schools` — the directory. `status` is `approved` / `pending` / `rejected`; rows are never deleted. A merged school is `rejected` with `merged_into` set. `name_norm` is a stored generated column from `school_name_norm()`, which must stay identical to `src/utils/schoolName.js` and `supabase/functions/_shared/schoolName.ts`; changing the normaliser means rewriting the stored values.
  - `public.hire_records` — one permanent row per hire, written by a trigger on `applications.status`; it outlives the application, job and jobseeker.
  - `public.school_legacy_map_log` — what each profile's `school_name` was before the one-time mapping (`source = 'migration'`) or an admin link (`source = 'admin'`) changed it.
- `jobseeker_profiles.school_id` + `school_name` are ONE value. **Write contract:** always write `school_id` together with the exact official `school_name`, resolved with `resolveSchoolPair()` (`src/services/schoolService.js`) right before saving. A school can be renamed or merged while a form is open; a stale pair loses the link.
- Triggers on `jobseeker_profiles`: `trg_jobseeker_profiles_school_link` clears a `school_id` whose school is missing, rejected or whose normalised name differs from `school_name` (it never raises, so clients that only write `school_name` keep working); the two re-verification triggers flag a verified profile when the normalised `school_name` changes. All three are skipped only while the transaction-local setting `peso.school_system_update` is `'1'`. Set it only inside a SECURITY DEFINER system function, around its own UPDATE, with `set_config(..., true)`, and reset it straight after. It must never be settable from an exposed function that lets a client choose the profile values, and never session-wide.
- Client RPCs: `list_schools`, `get_school` (follows `merged_into` to the surviving school), `submit_school`. Admin RPCs need `manage_schools`: `admin_list_schools`, `admin_review_school`, `admin_add_school`, `admin_list_unlinked_school_names`, `admin_link_typed_school`. `get_school_hiring_stats(p_graduates_only)` needs `view_school_hiring`. Both permissions are in `src/utils/adminPermissions.js`.
- UI: `src/components/forms/SchoolPicker.jsx` (registration step 4 and profile edit), `src/components/admin/SchoolDirectorySection.jsx` (admin Schools section), `src/pages/admin/SchoolHiring.jsx`.
- Edge function `verify-school` checks a school a jobseeker typed (one Tavily search + one Cohere call; decision logic in `_shared/schoolVerification.ts`, which fails closed) and applies the result through `school_apply_verification` (service role only). It needs the `TAVILY_API_KEY` secret (and the existing `COHERE_API_KEY`); without it schools stay pending for an admin.

#### KYC
Migrations `supabase/migrations/202612100001`–`0003` (deploy checklist in `supabase/migrations/README.md`).
- Tables/columns: `public.kyc_submissions` (RLS on, no client policies; `status`, `decided_at`, `images_purged_at`), `users.kyc_*`, `jobseeker_profiles.credentials_*`, private bucket `kyc-documents` (`{uid}/{submission_id}/{kind}.{ext}`; employer legacy files in `{uid}/legacy/`).
- A guard trigger on `users`, `jobseeker_profiles` and `employer_profiles` rejects client changes to verification columns (`is_verified`, `kyc_*`, `verified_for_year`, `*_status`, `credentials_*`) and to `users.role`. It is skipped only while the transaction-local setting `peso.kyc_system_update` is `'1'`. Set it only inside SECURITY DEFINER system functions, via `kyc_system_begin()` / `kyc_system_end()` around their own UPDATE; never session-wide, never from a function that lets a client choose the values. Being owned by `postgres` does not exempt a function called through the API.
- The only paths to `is_verified = true`: `kyc_apply_decision` (service role, called by `kyc-verify`), `admin_kyc_decide` (`review_kyc`) and the system RPCs (`verify_homeowner_self`, `admin_review_credentials`, `reset_expired_verifications`, `admin_process_reverification`). The client never writes verification columns or `users.role`.
- Edge functions: `kyc-verify` (runs the identity provider set by `KYC_IDENTITY_PROVIDER`, or sends the submission to staff review; emails its own decision), `kyc-admin-files` (audited signed URLs for admins with `review_kyc`), `kyc-purge-images` (service role only, `verify_jwt = false`, daily: closes attempts abandoned in `awaiting_upload`, deletes images of approved/rejected/error submissions 90 days after `decided_at` and of never-checked `challenge_expired` attempts at once). `annual-verification-reset` also runs daily. Admin decisions (`admin_kyc_decide`) are emailed by `send-notification-email` from the notifications webhook (`kyc_status` rows with `data.source = 'admin'`).
- Providers: `kyc-verify` reads `KYC_IDENTITY_PROVIDER` (`gemini` | `manual`; unset = manual, i.e. every submission goes to the admin queue with reason `manual_review`). The provider is never chosen by key presence. A free-tier `GEMINI_API_KEY` is for dummy/redacted documents only; real users need a paid key or `manual`. Employers are never auto-approved until an official registry check exists (records that pass go to the admin queue as `business_review`). `admin_kyc_decide` takes `p_id_expires_on`: an approval of an ID type that expires needs an expiry date (read by the checker or entered by the admin). `extracted` is null under manual review.
- Legacy access = `is_verified AND kyc_verified_at IS NULL AND kyc_status <> 'exempt'` (jobseeker/employer). It lasts to the Jan 31 deadline even after failed KYC attempts; use this rule (client: `hasLegacyAccess` in `src/utils/kycStatusCopy.js`), not `kyc_status = 'legacy'`.
- Names other users see are server-controlled: a real change of `users.name` / `first_name` / `middle_name` / `surname` (one the profile does not already hold) or of the profile name fields sends a verified user back to KYC; `job_postings.employer_name` and `applications.applicant_name` are overwritten by triggers from the owner's profile (client values are ignored).

### Messaging
`src/services/messagingService.js` wraps conversations/messages and subscribes to Supabase Realtime (`postgres_changes`). Messaging UI components in `src/components/messaging` use **snake_case** field names that mirror the DB (`participant_info`, `unread_count`, …) — do not camelCase them at the component boundary.

### Matching / AI
Two-layer system:
1. **Client**: `src/services/matchingService.js` orchestrates job-matching requests; `src/services/matching/deterministicScore.js` mirrors the scoring logic used server-side for local/preview scoring; `src/services/geminiService.js` calls Gemini for explanations.
2. **Server (Supabase Edge Functions, `supabase/functions/`)**:
   - `match-jobs` — main matcher. Combines a deterministic rule score (`_shared/deterministicScore.ts`) with Cohere embeddings (`_shared/cohere.ts`, `_shared/embeddingStore.ts`, `_shared/similarity.ts`). Current matcher version string is `inferential-v1`.
   - `refresh-job-embedding` / `refresh-profile-embedding` — regenerate stored embeddings when underlying text changes. Use `_shared/matchingText.ts` + `_shared/hash.ts` for text canonicalization and change detection.
   - `generate-match-explanation` — LLM-generated rationale for a specific match.
   - `send-notification-email` — transactional email (see `EMAIL_NOTIFICATIONS_SETUP.md`).

If you change how profile or job text is built for embeddings, update `_shared/matchingText.ts` and trigger an embedding refresh; the hash in `_shared/hash.ts` is what detects staleness.

### Tests
Test files live next to source (`*.test.jsx`/`*.test.js`). `src/test/setup.js` wires up `@testing-library/jest-dom`. Shared mocks in `src/test/mocks/` — prefer extending those over re-mocking Supabase per file. `src/test/test-utils.jsx` provides a render helper that wraps with providers.

## Conventions specific to this repo

- **"Homeowner" vs "individual"**: UI/routes say `homeowner`; DB role + table say `individual`. `/register/individual` is redirected to `/register/homeowner`. Don't "fix" one to match the other.
- Firebase migration is complete. `src/config/firebase.js` may still exist but nothing should import it — always use `src/config/supabase.js`.
- **School pair**: never write `school_id` or `school_name` on their own. Call `resolveSchoolPair()` right before saving and write both values it returns (see Architecture → Database → Schools).
- **KYC**: never update verification columns, `kyc_*`, `credentials_*` or `users.role` from the client, or from a function that lets a client pick the values. Go through `kyc_apply_decision` / `admin_kyc_decide` / the system RPCs, and wrap any new system UPDATE in `kyc_system_begin()` / `kyc_system_end()`.
- **UI**: use the design system in `DESIGN.md` (classes in `src/index.css`, `<Select>` / `<Modal>` in `src/components/common`); no ad-hoc button/field styling, no native `<select>` unless a test or optgroup needs it. Admin uses the same light theme. Gallery: `/dev/design-system` (dev only).
- Every route in `App.jsx` is individually wrapped in `<ErrorBoundary>` — keep that pattern when adding new routes.
- After any mutation of a user's own profile, call `fetchUserData(user.id)` from `AuthContext` so the merged cache + localStorage stay current.
