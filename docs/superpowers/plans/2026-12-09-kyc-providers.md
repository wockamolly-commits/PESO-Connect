# KYC Providers (Didit + manual fallback) Implementation Plan

> **Note (2026-12-09):** Didit was dropped (user decision). The Didit tasks, constraints and tests below are void and were removed from the code; the design is Gemini or manual only. The rest is kept as history.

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

### Task 2: Provider settings and wiring into kyc-verify (Gemini + manual)

> 2026-12-09 user decision: Didit is set aside. Gemini (free tier, dummy/redacted documents only) runs every check in development; the Didit adapter and the business-only Gemini call are deferred. The decision rules from Task 1 keep the Didit branch for later.

**Files:**
- Create: `supabase/functions/_shared/kycProviders.ts` (pure: `resolveKycProviders(get: (k: string) => string | undefined)`, `verifyBusinessRegistry(): 'unavailable'`, `classifyGeminiStatus(status: number): 'ok'|'quota'|'not_configured'|'transient'`)
- Modify: `supabase/functions/kyc-verify/index.ts`
- Test: `src/services/kycProviders.test.js`

**Interfaces:**
- Consumes: Task 1's `providerOutcome`, `businessRegistry`, `MANUAL_REVIEW_MESSAGE`.
- Produces: `resolveKycProviders(get) → { identity: 'gemini' | 'manual', identityConfigured: boolean, notConfiguredReason: string | null }`. Values other than `gemini`/`manual` (including `didit`, until its adapter exists) resolve to `manual` with a reason. `gemini` without `GEMINI_API_KEY` → `manual`.
- `classifyGeminiStatus`: 200 → `ok`; 402 → `quota`; 401/403 → `not_configured`; 429, 5xx, 0 (network/timeout) → `transient`; any other 4xx → `transient`.

- [ ] Step 1: failing tests: resolver table (unset → manual; `gemini`+key → gemini; `gemini` without key → manual; key present but setting unset → manual (Review Focus 4); `didit` → manual with reason); status classification table.
- [ ] Step 2: implement the module; tests PASS.
- [ ] Step 3: in `kyc-verify`, replace step 6: resolve providers; `manual` → `providerOutcome:'not_configured'`, no external call; `gemini` → today's call, with the HTTP status classified (`quota`/`not_configured`/`transient` become the provider outcome; an unparseable 200 stays `ok` with a null extraction, i.e. the existing error rule). Pass `businessRegistry: verifyBusinessRegistry()`. Log only status codes and the classification.
- [ ] Step 4: `npx -y deno check` on a scratch copy → clean. Local smoke with `npx supabase functions serve` (disable the notifications webhook trigger while inserting, re-enable after): `KYC_IDENTITY_PROVIDER` unset with a dummy `GEMINI_API_KEY` set → `needs_review`/`manual_review` and no Gemini request; `gemini` with an invalid key → `needs_review`/`manual_review` (401/403 → not configured). Clean up rows, objects and processes.
- [ ] Step 5: `npm test` green; commit `feat(kyc): provider setting, manual review fallback in kyc-verify`.

### Task 3: (deferred) Didit adapter and business-only Gemini call
Not built now. When resumed, it follows the Didit constraints above.

### Task 4: Admin card, consent copy, docs (dispatched as the third task)

**Files:**
- Modify: `src/components/admin/KycSubmissionCard.jsx` (show `extracted.provider`, liveness score when present, `provider_warnings`; labels for `manual_review` and `business_review`)
- Modify: `src/pages/VerifyIdentity.jsx` consent notice: names Google (Gemini) as the automated checker that processes the ID, selfie and business document; keeps the 90-day retention line.
- Modify: `supabase/migrations/README.md` KYC deploy checklist; `CLAUDE.md` KYC subsection (one paragraph on providers + the two settings); `supabase/functions/.env.example` if it exists (setting names, no values).
- Test: `src/components/admin/KycSubmissionCard.test.jsx`, `src/pages/VerifyIdentity.test.jsx`

- [ ] Step 1: failing tests: card shows the provider ("Gemini") when `extracted.provider` is set and any `provider_warnings`; shows "Manual review (no automated check)" for `manual_review` and a business-review label for `business_review`; consent text names Google Gemini.
- [ ] Step 2: implement; tests PASS.
- [ ] Step 3: README checklist adds: `KYC_IDENTITY_PROVIDER` (unset = manual review) and `GEMINI_API_KEY`; development uses a free-tier key in `supabase/functions/.env` with dummy or redacted documents only (Google's free-tier terms: "Do not submit sensitive, confidential, or personal information to the Unpaid Services"); **before real users: a paid Gemini key (≥ $5 prepaid) in its own billing-enabled project, or keep `manual`**; free-tier 429s fall back to retry then admin review; employers always reach the admin queue until an official DTI/SEC registry check exists; Didit is a future provider option (adapter not built).
- [ ] Step 4: `npm test`, `npm run lint` (only the known pre-existing error), `npm run build` → pass.
- [ ] Step 5: commit `feat(kyc): show provider results to admins, name processors in consent, document settings`.
