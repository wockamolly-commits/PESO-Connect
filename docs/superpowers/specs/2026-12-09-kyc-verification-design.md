# KYC Identity Verification — Design

## Context / why
Fraud is the driver: fake employers posting scam jobs and people registering with someone else's identity. Today "verification" is one manual admin approve/reject click (`src/pages/admin/Dashboard.jsx` `handleApprove`/`handleReject`, direct table updates from the browser). Nothing proves identity:
- Jobseekers upload no ID at all.
- Employers upload a gov ID + business permit, but these are stored as **Base64 text in `employer_profiles.gov_id_url` / `business_permit_url`**, readable by anyone who can read the row.
- Verification is enforced only in the UI. `job_postings` INSERT and `applications` INSERT RLS only check `auth.uid()`.
- No record of who approved what. `admin_audit_log` exists but only `delete-user` writes to it.

**Outcome:** jobseekers and employers verify identity with a PH government ID + live selfie, checked automatically by a server-side AI checker. Clear passes are auto-approved, clear fails are auto-rejected with a retryable reason, uncertain cases go to an admin queue. Documents are private, short-lived, and auditable.

## Goals
- **Jobseeker KYC:** front + back of a valid PH government ID, plus a live camera selfie holding the ID while doing a random pose.
- **Employer KYC:** the same person check for the HR representative, plus one business document (DTI Certificate, SEC registration, current Mayor's/Business Permit, or BIR Form 2303).
- **Automatic decision:** extract name / ID number / expiry; check the face matches and the pose was performed; check for screen glare or tampering; decode QR codes (PhilSys, DTI). Then:
  - auto-approve if name matches the profile, the ID is unexpired and confidence is high;
  - auto-reject with a reason if clearly failed;
  - otherwise send to an admin queue.
- **KYC replaces** the current manual approve/reject. The old verification pages become the KYC review queue.
- **Status tracking:** the user sees Not started / Processing / Under review / Verified / Rejected (with reason + retry) / Expired.
- **Security:** a private bucket; a single privileged path to "verified"; verification enforced in the database; an audit trail; image retention limits.

## Non-goals
- No paid third-party KYC vendor.
- No cryptographic verification of PhilSys QR signatures in v1 (the PSA public key is not confirmed available). The QR payload is cross-checked against the printed text and the profile instead.
- No live lookup against government registries (DTI BNRS / SEC / BIR) in v1. QR URLs are checked for an official host plus an identifier match only; they are not fetched.
- Homeowners (`individual` role) stay auto-verified. They are out of scope.

## Anti-goals (failure even if it "works")
- A fraudster can iterate against exact fraud-signal reasons until they pass.
- A legitimate user is stuck forever with no human to escalate to.
- ID or selfie images reachable by other users, by any employer, or via the client-side Gemini key.
- The client can mark itself verified, or post or apply while unverified by calling the API directly.
- Production verified users are locked out on deploy.

## Decisions made with the user
- **Driver:** fraud / fake accounts.
- **Checker:** fully automated ID + selfie with Gemini structured JSON output. Gallery uploads are blocked for the selfie, which uses a random gesture/pose prompt. QR codes are decoded.
- **Grey zone:** goes to the admin queue (not retry-only, not soft pass).
- **KYC replaces** the existing manual approval.
- **Existing verified users** keep access. KYC is required at the next annual renewal (Jan 1, `reset_expired_verifications`) or when they change a name field.
- **Approach A:** a synchronous server-side Edge Function, same pattern as `verify-school`. The 90-day image retention after a decision was approved.

- **Renewal:** re-KYC only if needed. On Jan 1 a user stays verified unless their ID `expiry_date` has passed or they changed a name field (then `kyc_status='required'`). KYC approvals dated Dec 1 or later count for the next year: `verified_for_year = year+1`, and expiry is Jan 1 of year+2. Legacy users (`kyc_status='legacy'`) get a rolling window to Jan 31 instead of a midnight Jan 1 cutoff. Change `reset_expired_verifications` accordingly.
- **Credentials:** a separate credential review. KYC decides identity, which gates applying. Jobseeker credentials (licenses, civil service cert, training certs) get their own lightweight admin review: `credentials_status` + a "Credentials verified" badge shown to employers. It **does not block applying**. The existing reverification queue for credential-field edits feeds this review instead of revoking identity.
- **Employer business doc rules:**
  - Accepted docs: DTI Certificate, SEC registration, current Mayor's/Business Permit, **BIR Form 2303**.
  - Auto-approve requires a normalised business name match with `company_name` and a document that is unexpired or a current-year permit. When `business_reg_number` is given, it must match the registration number on the doc.
  - Any mismatch goes to the **admin queue, not reject**.
- **QR (user-specified):** decode QR codes on the business doc and PhilSys ID server-side before the Gemini call.
  - **Official domain:** a QR that resolves to an official host (`bnrs.dti.gov.ph`, `bir.gov.ph`, `verify.philsys.gov.ph`) boosts confidence.
  - **Bad URL:** a QR on a DTI or BIR certificate that points to a non-government or invalid URL sends the submission to the admin queue.
  - **Guardrail (my call):** anyone can print a QR containing a gov URL, so the boost applies only when the QR payload's identifier (cert/TIN/PCN) also matches the number Gemini read from the document. The boost can lift a borderline score but can never override a hard fail or tamper flag. Host matching is exact host / subdomain (no `bir.gov.ph.evil.com`).

## Calls made by me (from the builder check — flag if wrong)
- **Homeowner auto-verify** moves from the client (`completeRegistration` in `AuthContext.jsx`) into a SECURITY DEFINER RPC, because the new trigger blocks client writes to `is_verified`.
- **Subtype switching:** `SubtypeSwitcher.jsx` stops writing `is_verified` and calls an RPC instead. KYC is per person, so an approved KYC carries across the homeowner↔jobseeker switch. A homeowner who never did KYC and switches to jobseeker must do KYC; homeowner auto-verify does not carry over.
- **Name change on a verified profile:** it drops `is_verified` **immediately** (`kyc_status='required'`), because a renamed verified account is an impersonation vector.
  - Jobseeker name fields: first, middle and last name.
  - Employer name fields: `company_name`, `owner_name`, `representative_name`.
  - Other watched fields (tin, reg number, credentials) go to today's reverification / credential review instead.
- **Admin revoke** (`admin_process_reverification` revoke) sets `kyc_status='required'`. The user must redo KYC.
- **Legacy pending employers** whose Base64 docs were migrated must submit KYC. Admins cannot approve from legacy docs alone, so `admin_kyc_decide` stays submission-only.

## Open prerequisite
- ~~A paid-tier Gemini API key~~ — superseded by the provider change below: launch needs no paid key.

## Change 2026-12-09: swappable providers, Didit for identity (decided with the user)
Why: the panel requires fully automated KYC, the launch budget is zero, and Gemini's free tier forbids personal data ("Do not submit sensitive, confidential, or personal information to the Unpaid Services"; content is used to improve Google products and may be read by humans). The $300 Google Cloud trial cannot pay for the Gemini API.

- **Identity provider** chosen by one Edge secret, `KYC_IDENTITY_PROVIDER` = `didit` | `gemini` | `manual`. **Unset means `manual`** (never fall through to a provider by key presence, so a free Gemini key can never receive real IDs by accident).
  - `didit` (launch choice): Didit standalone APIs, base `https://verification.didit.me`, header `x-api-key: $DIDIT_API_KEY`. Three calls: `POST /v3/id-verification/` (front_image, back_image, perform_document_liveness=true), `POST /v3/passive-liveness/` (selfie), `POST /v3/face-match/` (user_image=selfie, ref_image=the portrait the ID call returns). **Every call sends `save_api_request=false`** (Didit stores nothing and does not enrol the face). Free plan: $10 credit/month ≈ 33 people at $0.30; out of credit → HTTP 403 "not enough credits".
  - `gemini`: the existing single call, for when a paid key exists.
  - `manual`: no external call; the submission goes straight to the admin queue.
- **Didit replaces the pose check with passive liveness.** Pose and "ID visible in selfie" are only checked when the provider reports them (Gemini). Each provider has its own thresholds in `kycDecision.ts`.
- **Didit result mapping** (fail closed): screen capture / printed copy → screen photo; portrait manipulation, specimen, public-image, inconsistent data, MRZ failures → tampering; document expired → expired; name/number/DOB not detected → unreadable; document liveness not computed, unrecognised document (400 COULD_NOT_RECOGNIZE_DOCUMENT), or any "In Review" → **admin queue, never reject** (Didit's Philippine list is confirmed for PhilID/ePhilID, passport, UMID, postal, PRC professional ID, professional driver's licence, barangay ID, NBI clearance, seafarer's ID; SSS, voter's and others are unconfirmed, so an unrecognised ID must not hurt a legitimate user).
- **Fallback to manual review:** provider not configured, out of credit (Didit 403 credits / Gemini 402), or not configured key → `needs_review` immediately with reason `manual_review`. Transient failures (timeout, 429, 5xx) keep the existing rule: `error` (retry) once, then `needs_review`.
- **Business documents never auto-approve on AI alone.** An employer whose identity check passes gets `needs_review` (reason `business_review`) unless an official-registry verifier confirms the business. No registry access exists yet, so the verifier is an interface returning `unavailable`; business checks (name, validity, registration number, QR) are still recorded for the admin. This replaces "Employer business doc rules → auto-approve" above. Identity failures still reject as before.
- **Business document analysis** has its own setting, `KYC_BUSINESS_DOC_PROVIDER` = `gemini` | `none` (unset = `none`). With `gemini` it is one Gemini call on the business document only, to pre-fill and flag for the admin. With identity provider `gemini` the existing combined call already extracts it. **Production uses `gemini` only with a paid key**; the free key is for local testing with dummy or redacted documents.
- **Secrets** live only in Supabase Edge secrets (`DIDIT_API_KEY`, `GEMINI_API_KEY`, the two provider settings); none is read by the client.
- **Didit account settings (deploy checklist):** turn off "model training" (on by default), set retention to the minimum, sign up with a work email. The consent notice on `/verify-identity` names Didit (and Google for business documents) as processors; Didit processes in the EEA.
- **Admin queue** shows which provider decided and the provider's warning codes.
- **Upgrade path:** paid Didit or Gemini plans need no code change; switching provider is one secret.

## Approaches considered
- **A (chosen): synchronous `kyc-verify` Edge Function** with a pure decision module, a service-role-only apply RPC, and an admin queue for the grey zone. It mirrors `verify-school` + `_shared/schoolVerification.ts` (fail closed). One Gemini call takes ~10–20 s, well under the Edge Function limit.
- **B: Gemini in the browser.** Rejected: it exposes the API key, and the client could forge the result.
- **C: async queue (cron / pg_net worker).** More resilient, but more moving parts. Revisit only if volume grows.

## Design

### Data (new migration(s) in `supabase/migrations/`, applied by hand per README)
- **`public.kyc_submissions`** — one row per attempt. RLS on. The owner can SELECT their own rows (status + user-facing reason only, via a view or RPC). No client INSERT/UPDATE.
  - Who and what: `id`, `user_id`, `role` (`jobseeker`/`employer`), `id_type`.
  - Files: `id_front_path`, `id_back_path`, `selfie_path`, `business_doc_type`, `business_doc_path`, `pose_challenge` (server-issued).
  - Outcome: `status` (`processing`/`approved`/`rejected`/`needs_review`/`error`), `extracted` jsonb, `checks` jsonb (per-check pass/fail/score), `reason_code`, `user_message`.
  - Decision trail: `decided_by` (`auto` | admin uuid), `decided_at`, `created_at`, `images_purged_at`.
- **Profile columns** (both `jobseeker_profiles` and `employer_profiles`, mirrored on `users` where verification already lives): `kyc_status`, `kyc_submission_id`, `kyc_verified_at`. Existing `is_verified` / year-expiry columns are kept and set by the apply RPC.
- **Private bucket `kyc-documents`:** JPEG/PNG/PDF only, 8 MB limit.
  - Path: `{uid}/{submission_id}/{kind}.{ext}`.
  - Owner may INSERT only into a submission they own that is still `processing`. The owner cannot read back (the client keeps a local preview).
  - Admin SELECT requires a new `review_kyc` permission. No employer access ever.
- **`kyc_challenges`:** server-issued pose + nonce with a 10-min expiry, consumed once.
- **Rate limit:** max 3 submissions per user per 24 h, enforced in `kyc_start_submission`.

### RPCs
- **`kyc_start_submission(p_role, p_id_type, p_business_doc_type)`:** authenticated, SECURITY DEFINER. Checks the rate limit, creates the row and issues the pose challenge. Returns `submission_id` + pose.
- **`kyc_apply_decision(...)`:** service role only. The **only** path that sets `is_verified=true`.
  - Writes the status, profile columns and year expiry (reuse the logic of `getVerificationMetadata`).
  - Clears `profile_modified_since_verification` and refreshes `verified_snapshot`.
  - Writes `admin_audit_log`, sends the in-app notification, and is called by the Edge Function.
- **`admin_kyc_queue()`, `admin_kyc_decide(p_submission_id, p_action, p_reason)`:** require `review_kyc`. A decision goes through the same internal apply logic and is audited with the admin id.
- **Enforcement:** add a `is_kyc_verified(uid)` helper and tighten the RLS checks.
  - `job_postings` INSERT requires a verified employer.
  - `applications` INSERT requires a verified jobseeker.
  - Homeowners are exempt.
  - Messaging stays as it is today.
- **Lock down `users.is_verified`:** add a trigger rejecting client changes to `is_verified` / `kyc_*` unless set inside the SECURITY DEFINER functions (same transaction-local flag pattern as `peso.school_system_update`). This closes the "no UPDATE policy in repo" gap.

### Edge Function `kyc-verify`
- **Input:** `submission_id`. Auth is the user's JWT, and it must own the submission.
- **Steps:**
  1. Load the submission and challenge. Download the images with the service role.
  2. Run the pre-checks: file present / type / size, challenge not expired, capture timestamp within the challenge window, and QR decode server-side (zxing-wasm or jsQR in Deno).
  3. Make **one Gemini call** (server secret `GEMINI_API_KEY`, paid tier so data is not used for training) with a strict response schema:
     - ID: `id_type_detected`, `full_name`, `id_number`, `birthdate`, `expiry_date`.
     - Image quality: `is_screen_photo`, `tampering_signs[]`, `is_legible`.
     - Selfie: `selfie_face_matches_id` with confidence 0–1, `pose_performed` with confidence, `id_visible_in_selfie`.
     - Employer extras: `business_doc_type`, `business_name`, `registration_number`, `validity_date`, `representative_name_if_present`.
  4. **Pure decision module** `_shared/kycDecision.ts` (unit tested, fail closed, like `schoolVerification.ts`):
     - Name match against the profile reuses a normaliser like `school_name_norm`: case, accents, ñ, middle-name/initial tolerance.
     - Also checks expiry ≥ today, QR payload consistency, the confidence thresholds and the tamper flags.
     - Output is `approved` | `rejected(reason_code)` | `needs_review(reason_code)`.
  5. Call `kyc_apply_decision`, then email via `send-notification-email` with new templates `KYC_APPROVED` / `KYC_REJECTED` / `KYC_UNDER_REVIEW`.
- **Thresholds** (constants in one place): auto-approve only when every hard check passes AND face ≥ 0.85 AND pose ≥ 0.8 AND no tamper flags. A hard fail (expired, name mismatch, no ID visible, unreadable) means reject. Everything else means review.
- **User-facing reasons:**
  - Honest problems get exact messages ("ID is expired", "Name on ID doesn't match your profile", "Photo too blurry").
  - Fraud signals (screen photo, tampering, face mismatch, pose fail, QR inconsistency) get a generic "We couldn't confirm your identity from these photos. Retake them in good light, holding your physical ID."
  - Repeated fraud-signal fails (2 in 24 h) go to `needs_review` instead of yet another retry.
- **On Gemini / network error:** status becomes `error` and the user may retry without it counting against the limit. Two consecutive errors send the submission to `needs_review`.

### Client
- **New route `/verify-identity`** (ErrorBoundary-wrapped, roles jobseeker/employer). It is a separate flow after registration, not a new wizard step, so `registration_step` resume logic is untouched.
- **Registration hand-off:** after `completeRegistration`, both registration pages redirect here.
- **Employer step 5 change:** the step 5 documents move out of `EmployerRegistration` into this flow. Stop writing Base64 to `gov_id_url` / `business_permit_url`.
- **Steps:**
  1. Choose ID type from the accepted PH IDs list.
  2. ID front, then ID back. Upload or camera is allowed.
  3. **Live selfie:** `getUserMedia` camera only, with no file input, showing the server-issued pose ("hold the ID beside your face and raise two fingers"). Capture to canvas, then JPEG.
  4. Employer only: business doc type + upload.
  5. Submit → the processing screen polls the status. Show the result.
- **Status everywhere:** `ProtectedRoute` (`src/components/ProtectedRoute.jsx`), the `Dashboard.jsx` banners and `Profile.jsx` read `kyc_status`. They gain "Verify your identity" / "Under review" / "Retry" states linking to `/verify-identity`. `isVerified()` in `AuthContext` is unchanged in meaning.
- **Profile refresh:** call `fetchUserData(user.id)` after the result, per repo convention.
- **Client hygiene:** client-side resize/compress images before upload (reuse `src/utils/fileUtils.js` resize, but keep ≥1600 px so text stays legible). Strip EXIF GPS.

### Admin
- **New `review_kyc` permission** in `src/utils/adminPermissions.js`.
- **`employers` / `jobseekers` sections become the KYC review queue** ("Identity Verification", tabs Jobseekers / Employers / Needs review / Recent auto-decisions).
- **Each card shows:**
  - signed-URL images (600 s, like `certificateUtils`), using `DocumentViewer`;
  - the extracted fields next to the profile fields;
  - per-check results, the AI reason, and the attempt history.
- **Actions:** Approve / Reject (with reason via `RejectModal`) through `admin_kyc_decide`.
- **Remove the old direct-update path:** `handleApprove` / `handleReject` direct-table updates are removed.
- **Re-verification:** a name-field change on a verified profile sets `kyc_status='required'` (extend the existing reverification triggers). Other watched-field changes keep today's reverification queue.

### Migration of existing data
- **Existing verified users:** keep `is_verified`, `kyc_status='legacy'`. On the Jan 1 reset (`reset_expired_verifications`, `annual-verification-reset` function), renewal requires KYC instead of admin approval.
- **Pending (unverified) users:** at deploy, they're prompted to do KYC.
- **Employer Base64 docs:** a one-time script moves `gov_id_url` / `business_permit_url` Base64 into `kyc-documents` as legacy files (so admins keep them), then nulls the columns. After that, column reads/writes are removed.

### Privacy (RA 10173)
- **Images:** purged 90 days after a final decision by a scheduled function (extend the cron pattern of `annual-verification-reset`). Purged storage objects get `images_purged_at` set. `extracted` / `checks` are kept, with `id_number` stored masked (last 4) except while under review.
- **Consent:** a checkbox on `/verify-identity` with a short notice (purpose, retention, processor = Google Gemini).
- **Access:** no employer or other-user access to any KYC artifact. Admin image access is logged to `admin_audit_log` via an RPC that issues the signed URL.

## Left to the builder
- Exact accepted-ID list and ID-type enum.
- QR library choice in Deno.
- Pose prompt set.
- Gemini model choice (default latest Flash-class with vision + JSON schema).
- Prompt wording.
- Polling vs realtime for the status screen.
- Exact layout of the admin queue cards (follow the existing `EmployerCard` / `JobseekerCard` style).

## Critical files
- **New:**
  - `supabase/functions/kyc-verify/index.ts`, `supabase/functions/_shared/kycDecision.ts` (+ tests).
  - `supabase/migrations/2026121000xx_kyc_*.sql`.
  - `src/pages/VerifyIdentity.jsx`.
  - `src/components/kyc/*` (CameraCapture, IdUpload, StatusPanel).
  - `src/services/kycService.js`.
  - `src/components/admin/KycReviewSection.jsx`.
- **Modified:**
  - `src/App.jsx` (route).
  - `src/components/ProtectedRoute.jsx`, `src/contexts/AuthContext.jsx` (kyc fields in merge/cache).
  - `src/pages/EmployerRegistration.jsx` (remove Base64 docs step), `src/pages/JobseekerRegistration.jsx` (redirect).
  - `src/pages/admin/Dashboard.jsx`, `src/components/admin/AdminSidebar.jsx`, `src/utils/adminPermissions.js`.
  - `supabase/functions/send-notification-email/index.ts`.
  - `reset_expired_verifications` / `annual-verification-reset`; reverification triggers.
  - `SubtypeSwitcher.jsx` (switch via RPC).
  - `src/components/admin/JobseekerCard.jsx` (credentials review moves here, `credentials_status`).
  - `src/components/admin/ReverificationQueue.jsx`.

## Verification
- **Unit:** `_shared/kycDecision.ts` covers the full matrix (pass / each hard fail / each fraud signal / grey zone / error escalation), plus name-normaliser cases. Use mutation testing like the school checker.
- **Vitest:** VerifyIdentity flow (camera mocked), ProtectedRoute states, KycReviewSection, permission gating. `npm test`, `npm run build`, `npm run lint`.
- **SQL tests** in `supabase/tests/` (local DB):
  - the client cannot set `is_verified` / `kyc_*`;
  - unverified users cannot insert `job_postings` / `applications`;
  - the owner cannot read others' `kyc-documents`;
  - the rate limit holds;
  - only the service role can call `kyc_apply_decision`.
- **End to end on localhost** with a deployed function:
  - real ID + selfie → approved;
  - photo-of-screen → generic reject;
  - name mismatch → exact reject;
  - borderline → appears in the admin queue, admin approves, user gains access;
  - verify the audit log rows and email.
