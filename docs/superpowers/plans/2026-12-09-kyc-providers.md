# KYC Providers (Didit + manual fallback) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the KYC checker provider-agnostic: Didit for identity at launch, Gemini when a paid key exists, manual review when nothing is configured or a provider is out of quota, and never auto-approve a business on AI alone.

**Architecture:** Providers are adapters that fill the existing `KycExtraction` shape (extended with provider fields). The pure decision module `kycDecision.ts` keeps every approve/reject rule and gains a provider outcome input, per-provider thresholds and a business-registry input. `kyc-verify` only routes: resolve providers from secrets → call adapter(s) → `decideKyc` → `kyc_apply_decision`. No SQL change.

**Tech Stack:** Supabase Edge Functions (Deno), Vitest for pure `_shared` modules, React (admin card, consent copy).

**Spec:** `docs/superpowers/specs/2026-12-09-kyc-verification-design.md`, section "Change 2026-12-09: swappable providers".

## Global Constraints
- Settings (Edge secrets only, never client): `KYC_IDENTITY_PROVIDER` = `didit` | `gemini` | `manual`, unset → `manual`; `KYC_BUSINESS_DOC_PROVIDER` = `gemini` | `none`, unset → `none`; keys `DIDIT_API_KEY`, `GEMINI_API_KEY`; optional `DIDIT_BASE_URL` (default `https://verification.didit.me`, exists for local stubs).
- A provider is never chosen by key presence. `didit` without `DIDIT_API_KEY`, or `gemini` without `GEMINI_API_KEY`, behaves as `manual`.
- Didit endpoints: `POST /v3/id-verification/` (multipart: `front_image`, `back_image`, `perform_document_liveness=true`, `save_api_request=false`), `POST /v3/passive-liveness/` (`user_image`, `save_api_request=false`), `POST /v3/face-match/` (`user_image`=selfie, `ref_image`=ID portrait, `save_api_request=false`). Header `x-api-key`. Didit scores are 0–100; divide by 100.
- Didit thresholds: face approve ≥ 0.80, face reject < 0.30; liveness approve ≥ 0.80, liveness reject < 0.30. Gemini thresholds unchanged (face 0.85/0.50, pose 0.80/0.50).
- New reason codes: `manual_review` (message: "Your documents are being reviewed by PESO staff. We will notify you once it is done."), `business_review` (same message as the existing review message).
- Provider outcomes: `ok`, `not_configured`, `quota` → `needs_review`/`manual_review` immediately; `transient` → existing error rule (error once, then `needs_review`/`checker_error`); `unrecognised_document` → `needs_review`/`low_confidence`. Never `rejected` for an unrecognised document.
- An employer is `approved` only when identity passes AND every business check passes AND the registry verifier returns `confirmed`. The registry verifier returns `unavailable` today, so employers whose identity passes get `needs_review`/`business_review` (or the specific business reason if a business check failed).
- Never log or store: image bytes, base64, the Didit portrait, raw provider responses, QR payloads. `extracted` stores only the mapped fields plus `provider` and `provider_warnings` (warning codes only).
- Timeouts: each Didit call 30 s; Gemini unchanged (45 s).

## Review Focus
1. Didit says "Approved" but our name check fails → must still reject `name_mismatch` (our rules win over the vendor status).
2. Didit returns 400 `COULD_NOT_RECOGNIZE_DOCUMENT` for an ID type it doesn't support (e.g. SSS) → `needs_review`, not a rejection.
3. Didit 403 out-of-credit on the second or third call (after the ID call succeeded) → `manual_review`, no partial approval.
4. `KYC_IDENTITY_PROVIDER` unset with a `GEMINI_API_KEY` present → `manual`, no Gemini call.
5. A selfie with two faces (the ID portrait in frame) → Didit `MULTIPLE_FACES_DETECTED` is a warning only and must not reject.

---

### Task 1: Decision module — providers, liveness, manual review, business never auto-approved

**Files:**
- Modify: `supabase/functions/_shared/kycDecision.ts`
- Modify: `supabase/functions/_shared/kycGemini.ts` (parser fills the new fields: `provider:'gemini'`, `liveness:null`, `provider_warnings:[]`, `document_review:false`)
- Test: `src/services/kycDecision.test.js`, `src/services/kycGemini.test.js`

**Interfaces:**
- Produces: `KycExtraction` gains `provider: 'gemini' | 'didit'`, `liveness: number | null`, `provider_warnings: string[]`, `document_review: boolean`; `pose_performed: number | null`; `id_visible_in_selfie: boolean | null`.
- Produces: `KycDecisionInput` gains `providerOutcome: 'ok' | 'not_configured' | 'quota' | 'transient' | 'unrecognised_document'` and `businessRegistry: 'confirmed' | 'mismatch' | 'unavailable'`. `extraction === null` with `providerOutcome:'ok'` keeps today's behaviour.
- Produces: `THRESHOLDS_BY_PROVIDER: Record<'gemini'|'didit', {...}>`, `REASON_CODES.manual_review`, `REASON_CODES.business_review`, `MANUAL_REVIEW_MESSAGE`.

- [ ] Step 1: failing tests (each asserts `outcome` + `reasonCode`):
  - `not_configured` and `quota` → `needs_review`/`manual_review`, message `MANUAL_REVIEW_MESSAGE`, regardless of `consecutiveErrors`.
  - `transient` with `consecutiveErrors` 0 → `error`/`checker_error`; with 1 → `needs_review`/`checker_error`.
  - `unrecognised_document` → `needs_review`/`low_confidence`.
  - Didit extraction, good name, face 0.92, liveness 0.95, pose null, id_in_selfie null → jobseeker `approved`.
  - Didit face 0.75 → `needs_review`/`low_confidence`; face 0.20 → `rejected`/`identity_unconfirmed`; liveness 0.20 → `rejected`/`identity_unconfirmed`; liveness 0.60 → `needs_review`.
  - Didit `document_review:true` with otherwise perfect scores → `needs_review`/`low_confidence`.
  - Didit extraction with wrong name → `rejected`/`name_mismatch` (Review Focus 1).
  - Extraction with both `pose_performed` and `liveness` null → `needs_review` (no liveness evidence), never `approved`.
  - Gemini extraction (existing fixtures) → every existing test still passes unchanged except employer-approval tests.
  - Employer, identity perfect, business doc perfect, `businessRegistry:'unavailable'` → `needs_review`/`business_review`; with `'confirmed'` → `approved`; with `'mismatch'` → `needs_review`/`business_mismatch`.
  - Employer, identity perfect, `business_doc: null` → `needs_review`/`business_review` (was `business_mismatch`).
  - Employer whose identity check fails a hard rule → still `rejected` with that reason.
- [ ] Step 2: run `npx vitest run src/services/kycDecision.test.js src/services/kycGemini.test.js` → new tests FAIL.
- [ ] Step 3: implement. Order in `decideKyc`: provider outcome → null extraction → hard fails → fraud signals (pose and id-in-selfie only when non-null; liveness only when non-null; thresholds from `THRESHOLDS_BY_PROVIDER[x.provider]`) → QR rules → `document_review` → expiry-null rule → missing liveness evidence → employer business (record checks; never approve unless registry confirmed) → thresholds.
- [ ] Step 4: tests PASS; `npm test` green.
- [ ] Step 5: commit `feat(kyc): provider-neutral decision rules, manual review, business never auto-approved`.

### Task 2: Didit adapter, Gemini business-only call, provider resolver

**Files:**
- Create: `supabase/functions/_shared/kycDidit.ts` (pure: form builders, response mapping, HTTP classification)
- Create: `supabase/functions/_shared/kycProviders.ts` (pure: `resolveKycProviders(get: (k: string) => string | undefined)`, `verifyBusinessRegistry(): 'unavailable'`)
- Modify: `supabase/functions/_shared/kycGemini.ts` (`BUSINESS_DOC_RESPONSE_SCHEMA`, `buildBusinessDocPrompt(docType)`, `parseBusinessDocResponse(body): KycBusinessDoc | null`)
- Test: `src/services/kycDidit.test.js`, `src/services/kycProviders.test.js`, `src/services/kycGemini.test.js`

**Interfaces:**
- Consumes: Task 1's `KycExtraction`, provider outcomes.
- Produces: `resolveKycProviders(get) → { identity: 'didit'|'gemini'|'manual', identityConfigured: boolean, businessDoc: 'gemini'|'none', diditBaseUrl: string }`.
- Produces: `buildDiditIdForm(front: Blob, back: Blob): FormData`, `buildDiditLivenessForm(selfie: Blob): FormData`, `buildDiditFaceMatchForm(selfie: Blob, portrait: Blob): FormData`; `classifyDiditResponse(status: number, body: unknown): 'ok'|'quota'|'not_configured'|'transient'|'unrecognised_document'` (403 whose body mentions credits → `quota`; 401/other 403 → `not_configured`; 400 `COULD_NOT_RECOGNIZE_DOCUMENT` → `unrecognised_document`; other 400 → `unrecognised_document`; 429/5xx/network → `transient`); `diditPortrait(idBody): Blob | null` (decodes the base64 `portrait_image`); `mapDiditResults(id, liveness, faceMatch): KycExtraction`.
- Warning mapping in `mapDiditResults`: `SCREEN_CAPTURE_DETECTED`, `PRINTED_COPY_DETECTED` → `is_screen_photo`; `PORTRAIT_MANIPULATION_DETECTED`, `SPECIMEN_DOCUMENT_DETECTED`, `PUBLIC_DOCUMENT_IMAGE_DETECTED`, `DATA_INCONSISTENT`, `MRZ_VALIDATION_FAILED`, `MRZ_AND_DATA_EXTRACTED_FROM_OCR_NOT_SAME`, `LIVENESS_FACE_ATTACK` → `tampering_signs`; `NAME_NOT_DETECTED`, `DATE_OF_BIRTH_NOT_DETECTED`, `DOCUMENT_NUMBER_NOT_DETECTED`, `COULD_NOT_DETECT_DOCUMENT_TYPE`, `NO_FACE_DETECTED` → `is_legible:false`; `DOCUMENT_LIVENESS_NOT_COMPUTED` or ID status `In Review` → `document_review:true`; `DOCUMENT_EXPIRED` → keep `expiration_date` (the decision rejects on date); `MULTIPLE_FACES_DETECTED` and information-level warnings → recorded in `provider_warnings` only. Unknown `error`-level warning codes → `tampering_signs` (fail closed). Every warning code is copied to `provider_warnings`. `full_name` = `full_name` or `first_name + last_name`; dates as YYYY-MM-DD or null.
- [ ] Step 1: failing tests: resolver table (unset → manual; `didit` + key → didit; `didit` without key → manual/not configured; `gemini` key present but setting unset → manual (Review Focus 4); business unset → none); classification table for each status above; mapping tests from fixture bodies shaped as Didit documents them (Approved, Declined with screen capture, In Review, multiple faces warning only, missing portrait → `diditPortrait` null); form builders set `save_api_request=false` on all three and `perform_document_liveness=true` on the ID form; business-only Gemini parser accepts a valid body and rejects malformed ones.
- [ ] Step 2: run the three test files → FAIL.
- [ ] Step 3: implement; no `Deno.*`, no `fetch` in these modules.
- [ ] Step 4: tests PASS; `npm test` green.
- [ ] Step 5: commit `feat(kyc): Didit adapter, business-document analysis call, provider settings`.

### Task 3: Wire providers into kyc-verify

**Files:**
- Modify: `supabase/functions/kyc-verify/index.ts`

**Interfaces:**
- Consumes: Task 1 and Task 2 exports.

- [ ] Step 1: replace step 6 with provider routing:
  - `manual` / not configured → `providerOutcome:'not_configured'`, no external call.
  - `didit`: ID call first (front+back); on `ok` take the portrait (none → `unrecognised_document`); then liveness and face match in parallel; any non-`ok` classification becomes the provider outcome (quota on a later call → `quota`, Review Focus 3); all three `ok` → `mapDiditResults`.
  - `gemini`: today's combined call; HTTP 402 → `quota`; other failure → `transient`.
  - Employer and `KYC_BUSINESS_DOC_PROVIDER=gemini` and identity provider is not `gemini` → one business-only Gemini call; its result fills `extraction.business_doc`; failure leaves it null (never blocks the identity decision).
  - `businessRegistry: verifyBusinessRegistry()`.
  - Each Didit call uses the 30 s timeout and multipart `fetch` (no JSON content type). Log only status codes and the classification.
  - `extracted` passed to `kyc_apply_decision` is the mapped extraction (no portrait, no raw bodies).
- [ ] Step 2: `npx -y deno check` on a scratch copy of the function (as in earlier tasks) → clean.
- [ ] Step 3: local smoke with `npx supabase functions serve` against the local stack (disable the notifications webhook trigger while inserting, re-enable after): (a) `KYC_IDENTITY_PROVIDER` unset → submission ends `needs_review`/`manual_review`; (b) `didit` with `DIDIT_BASE_URL` pointing at a small local stub (scratch dir) that returns documented Approved bodies → jobseeker `approved` when names match; (c) stub returns 403 credits on face match → `needs_review`/`manual_review`; (d) stub returns 400 `COULD_NOT_RECOGNIZE_DOCUMENT` → `needs_review`/`low_confidence`. Clean up all rows, objects and processes.
- [ ] Step 4: commit `feat(kyc): route kyc-verify through the configured provider`.

### Task 4: Admin card, consent copy, docs

**Files:**
- Modify: `src/components/admin/KycSubmissionCard.jsx` (show `extracted.provider`, liveness score when present, `provider_warnings`; labels for `manual_review` and `business_review`)
- Modify: `src/pages/VerifyIdentity.jsx` consent notice: names Didit as the identity verification provider (processing may happen outside the Philippines, in the EEA) and Google Gemini for employer business documents; keeps the 90-day retention line.
- Modify: `supabase/migrations/README.md` KYC deploy checklist; `CLAUDE.md` KYC subsection (one paragraph on providers + the two settings); `supabase/functions/.env.example` if it exists (setting names, no values).
- Test: `src/components/admin/KycSubmissionCard.test.jsx`, `src/pages/VerifyIdentity.test.jsx`

- [ ] Step 1: failing tests: card shows "Didit" and the warning codes for a Didit row; shows "Manual review (no automated check)" for `manual_review`; consent text contains "Didit".
- [ ] Step 2: implement; tests PASS.
- [ ] Step 3: README checklist adds: set `KYC_IDENTITY_PROVIDER=didit` and `DIDIT_API_KEY`; Didit account: work-email sign-up, turn off model training (Organization Settings → General → Privacy and data use), shortest retention; `KYC_BUSINESS_DOC_PROVIDER=gemini` only with a paid Gemini key (free-tier terms forbid personal data; free key for local testing with dummy or redacted documents only); free Didit credit ≈ 33 people/month, then submissions fall back to admin review; upgrading is a secret change.
- [ ] Step 4: `npm test`, `npm run lint` (only the known pre-existing error), `npm run build` → pass.
- [ ] Step 5: commit `feat(kyc): show provider results to admins, name processors in consent, document settings`.
