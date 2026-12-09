// Pure, fail-closed KYC decision logic. No Deno, network or clock access:
// "today" is always passed in. Imported by Edge Functions and by Vitest.

export const ID_TYPES = [
    'philsys', 'drivers_license', 'passport', 'umid', 'sss', 'prc',
    'postal', 'voters', 'philhealth', 'tin', 'senior_citizen', 'pwd',
] as const
export const NO_EXPIRY_ID_TYPES: readonly string[] = ['philsys', 'senior_citizen', 'pwd']
export const BUSINESS_DOC_TYPES = ['dti', 'sec', 'mayors_permit', 'bir_2303'] as const
export const OFFICIAL_QR_HOSTS: readonly string[] = ['bnrs.dti.gov.ph', 'bir.gov.ph', 'verify.philsys.gov.ph']

export const THRESHOLDS = { faceApprove: 0.85, poseApprove: 0.80, faceReject: 0.50, qrBoost: 0.05 }
export const POSE_REJECT = 0.5

export type KycProviderName = 'gemini' | 'didit'
export interface ProviderThresholds {
    faceApprove: number
    faceReject: number
    poseApprove: number
    poseReject: number
    livenessApprove: number
    livenessReject: number
    qrBoost: number
}
export const THRESHOLDS_BY_PROVIDER: Record<KycProviderName, ProviderThresholds> = {
    gemini: {
        faceApprove: THRESHOLDS.faceApprove, faceReject: THRESHOLDS.faceReject,
        poseApprove: THRESHOLDS.poseApprove, poseReject: POSE_REJECT,
        livenessApprove: 0.80, livenessReject: 0.30, qrBoost: THRESHOLDS.qrBoost,
    },
    didit: {
        faceApprove: 0.80, faceReject: 0.30,
        poseApprove: THRESHOLDS.poseApprove, poseReject: POSE_REJECT,
        livenessApprove: 0.80, livenessReject: 0.30, qrBoost: THRESHOLDS.qrBoost,
    },
}
export const FRAUD_ESCALATION_COUNT = 2

export const GENERIC_FRAUD_MESSAGE =
    "We couldn't confirm your identity from these photos. Retake them in good light, holding your physical ID."

export const MANUAL_REVIEW_MESSAGE =
    'Your documents are being reviewed by PESO staff. We will notify you once it is done.'

export const REASON_CODES = {
    approved: 'approved',
    id_expired: 'id_expired',
    name_mismatch: 'name_mismatch',
    id_not_visible: 'id_not_visible',
    unreadable: 'unreadable',
    wrong_id_type: 'wrong_id_type',
    identity_unconfirmed: 'identity_unconfirmed',
    business_mismatch: 'business_mismatch',
    business_doc_expired: 'business_doc_expired',
    qr_untrusted: 'qr_untrusted',
    low_confidence: 'low_confidence',
    repeated_fraud_signals: 'repeated_fraud_signals',
    checker_error: 'checker_error',
    manual_review: 'manual_review',
    business_review: 'business_review',
} as const
export type ReasonCode = typeof REASON_CODES[keyof typeof REASON_CODES]

export interface KycBusinessDoc {
    doc_type: string | null
    business_name: string | null
    registration_number: string | null
    validity_date: string | null
    representative_name_if_present: string | null
}

export interface KycExtraction {
    id_type_detected: string | null
    full_name: string | null
    id_number: string | null
    birthdate: string | null
    expiry_date: string | null
    is_legible: boolean
    is_screen_photo: boolean
    tampering_signs: string[]
    id_visible_in_selfie: boolean | null
    selfie_face_matches_id: number
    pose_performed: number | null
    business_doc: KycBusinessDoc | null
    // Optional so older Gemini-shaped extractions keep working:
    // missing provider = 'gemini', missing liveness = null, etc.
    provider?: KycProviderName
    liveness?: number | null
    provider_warnings?: string[]
    document_review?: boolean
}

export type ProviderOutcome = 'ok' | 'not_configured' | 'quota' | 'transient' | 'unrecognised_document'
export type BusinessRegistryResult = 'confirmed' | 'mismatch' | 'unavailable'

export interface KycProfile {
    firstName: string
    middleName?: string
    lastName: string
    companyName?: string
    businessRegNumber?: string
}

export interface KycDecisionInput {
    role: 'jobseeker' | 'employer'
    idType: string
    businessDocType?: string
    profile: KycProfile
    extraction: KycExtraction | null
    qrPayloads: { source: 'id' | 'business_doc'; payload: string }[]
    today: string
    recentFraudRejections: number
    consecutiveErrors: number
    providerOutcome?: ProviderOutcome
    businessRegistry?: BusinessRegistryResult
}

export interface KycCheck { pass: boolean; score?: number; detail?: string }
export interface KycDecision {
    outcome: 'approved' | 'rejected' | 'needs_review' | 'error'
    reasonCode: ReasonCode
    userMessage: string
    checks: Record<string, KycCheck>
}

// ---------- names ----------

const PERSON_SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv'])
const LEGAL_FORM_TOKENS = new Set([
    'inc', 'corp', 'corporation', 'co', 'company', 'ltd', 'opc', 'enterprise', 'enterprises', 'trading',
])

function baseNormalize(s: string): string {
    return String(s ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
}

export function normalizePersonName(s: string): string {
    return baseNormalize(s).split(' ').filter((t) => t && !PERSON_SUFFIXES.has(t)).join(' ')
}

function editDistance(a: string, b: string): number {
    const prev = Array.from({ length: b.length + 1 }, (_, j) => j)
    for (let i = 1; i <= a.length; i++) {
        let diag = prev[0]
        prev[0] = i
        for (let j = 1; j <= b.length; j++) {
            const tmp = prev[j]
            prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
            diag = tmp
        }
    }
    return prev[b.length]
}

function tokenMatches(want: string, have: string): boolean {
    if (want === have) return true
    return want.length >= 5 && have.length >= 5 && editDistance(want, have) <= 1
}

function allTokensPresent(wanted: string[], pool: string[]): boolean {
    return wanted.every((w) => pool.some((h) => tokenMatches(w, h)))
}

export function namesMatch(
    idName: string,
    p: { firstName: string; middleName?: string; lastName: string },
): boolean {
    const idTokens = normalizePersonName(idName).split(' ').filter(Boolean)
    const first = normalizePersonName(p.firstName).split(' ').filter(Boolean)
    const last = normalizePersonName(p.lastName).split(' ').filter(Boolean)
    if (!first.length || !last.length || !idTokens.length) return false
    if (!allTokensPresent(first, idTokens) || !allTokensPresent(last, idTokens)) return false

    // A lone initial on the ID must be the profile's middle initial.
    const middle = normalizePersonName(p.middleName ?? '')
    if (middle) {
        const initials = idTokens.filter((t) => t.length === 1 && !first.includes(t) && !last.includes(t))
        if (initials.some((t) => t !== middle[0])) return false
    }
    return true
}

export function businessNamesMatch(docName: string, companyName: string): boolean {
    const strip = (s: string) => baseNormalize(s).split(' ').filter((t) => t && !LEGAL_FORM_TOKENS.has(t)).join(' ')
    const a = strip(docName)
    const b = strip(companyName)
    if (!a || !b) return false
    return a === b || a.includes(b) || b.includes(a)
}

// ---------- QR ----------

export function classifyQrUrl(payload: string): 'official' | 'non_gov' | 'not_url' {
    let u: URL
    try {
        u = new URL(String(payload ?? '').trim())
    } catch {
        return 'not_url'
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'not_url'
    if (u.protocol !== 'https:' || u.username || u.password) return 'non_gov'
    const host = u.hostname.toLowerCase().replace(/\.$/, '')
    const official = OFFICIAL_QR_HOSTS.some((h) => host === h || host.endsWith('.' + h))
    return official ? 'official' : 'non_gov'
}

const alnum = (s: string | null | undefined) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

function payloadContains(payload: string, identifier: string | null | undefined): boolean {
    const id = alnum(identifier)
    return id.length > 0 && alnum(payload).includes(id)
}

// ---------- decision ----------

const MSG = {
    unreadable: 'Photo too blurry or hard to read',
    id_not_visible: 'Your ID must be visible in your selfie',
    id_expired: 'ID is expired',
    name_mismatch: "Name on ID doesn't match your profile",
    checker_error: "We couldn't check your documents right now. Please try again.",
    review: 'Your documents need a quick manual review. We will notify you once it is done.',
    low_confidence: 'Your documents need a quick manual review. We will notify you once it is done.',
    manual_review: MANUAL_REVIEW_MESSAGE,
}

function out(
    outcome: KycDecision['outcome'],
    reasonCode: ReasonCode,
    userMessage: string,
    checks: Record<string, KycCheck>,
): KycDecision {
    return { outcome, reasonCode, userMessage, checks }
}

export function decideKyc(input: KycDecisionInput): KycDecision {
    const { extraction: x, today } = input
    const checks: Record<string, KycCheck> = {}

    const providerOutcome = input.providerOutcome ?? 'ok'
    const registry = input.businessRegistry ?? 'unavailable'

    // 0. provider outcome
    if (providerOutcome === 'not_configured' || providerOutcome === 'quota') {
        checks.provider = { pass: false, detail: providerOutcome }
        return out('needs_review', 'manual_review', MSG.manual_review, checks)
    }
    if (providerOutcome === 'unrecognised_document') {
        checks.provider = { pass: false, detail: providerOutcome }
        return out('needs_review', 'low_confidence', MSG.low_confidence, checks)
    }

    // 1. no extraction (also providerOutcome 'transient')
    if (x === null || providerOutcome === 'transient') {
        checks.extraction = { pass: false, detail: 'checker returned nothing usable' }
        return input.consecutiveErrors >= 1
            ? out('needs_review', 'checker_error', MSG.review, checks)
            : out('error', 'checker_error', MSG.checker_error, checks)
    }

    // 2. hard fails
    checks.legible = { pass: x.is_legible === true }
    if (!checks.legible.pass) return out('rejected', 'unreadable', MSG.unreadable, checks)

    // null = the provider does not report it. Only Didit may skip the check;
    // for every other provider a missing answer fails it.
    if (!(x.provider === 'didit' && x.id_visible_in_selfie === null)) {
        checks.id_in_selfie = { pass: x.id_visible_in_selfie === true }
        if (!checks.id_in_selfie.pass) return out('rejected', 'id_not_visible', MSG.id_not_visible, checks)
    }

    const expiry = x.expiry_date
    checks.expiry = { pass: !(expiry && expiry < today), detail: expiry ?? 'none' }
    if (!checks.expiry.pass) return out('rejected', 'id_expired', MSG.id_expired, checks)

    checks.name = { pass: namesMatch(x.full_name ?? '', input.profile) }
    if (!checks.name.pass) return out('rejected', 'name_mismatch', MSG.name_mismatch, checks)

    // 3. fraud signals
    const idQrs = input.qrPayloads.filter((q) => q.source === 'id' && classifyQrUrl(q.payload) === 'official')
    const idQrMatches = idQrs.some((q) => payloadContains(q.payload, x.id_number))
    // An unreadable id_number is an OCR miss, not fraud: only a real number that differs counts.
    const idQrConflict = idQrs.length > 0 && !idQrMatches && alnum(x.id_number).length > 0
    const idQrUnverifiable = idQrs.length > 0 && alnum(x.id_number).length === 0

    const T = THRESHOLDS_BY_PROVIDER[x.provider ?? 'gemini'] ?? THRESHOLDS_BY_PROVIDER.gemini
    const face = x.selfie_face_matches_id
    const pose = x.pose_performed ?? null
    const liveness = x.liveness ?? null
    const signals: string[] = []
    if (x.is_screen_photo) signals.push('screen_photo')
    if (x.tampering_signs.length > 0) signals.push('tampering')
    if (!(face >= T.faceReject)) signals.push('face_below_reject')
    if (pose !== null && !(pose >= T.poseReject)) signals.push('pose_below_reject')
    if (liveness !== null && !(liveness >= T.livenessReject)) signals.push('liveness_below_reject')
    if (idQrConflict) signals.push('id_qr_mismatch')
    checks.fraud = { pass: signals.length === 0, detail: signals.join(',') || undefined }
    checks.face = { pass: face >= T.faceApprove, score: face }
    if (pose !== null) checks.pose = { pass: pose >= T.poseApprove, score: pose }
    if (liveness !== null) checks.liveness = { pass: liveness >= T.livenessApprove, score: liveness }

    if (signals.length > 0) {
        return input.recentFraudRejections >= FRAUD_ESCALATION_COUNT
            ? out('needs_review', 'repeated_fraud_signals', MSG.review, checks)
            : out('rejected', 'identity_unconfirmed', GENERIC_FRAUD_MESSAGE, checks)
    }

    if (idQrUnverifiable) {
        checks.id_qr = { pass: false, detail: 'id number not read' }
        return out('needs_review', 'low_confidence', MSG.low_confidence, checks)
    }

    // 3b. provider asked for a human look
    if (x.document_review === true) {
        checks.document_review = { pass: false, detail: 'provider flagged the document for review' }
        return out('needs_review', 'low_confidence', MSG.low_confidence, checks)
    }

    // 4. null expiry on an ID that normally has one
    if (expiry == null && !NO_EXPIRY_ID_TYPES.includes(input.idType)) {
        checks.expiry = { pass: false, detail: 'no expiry read' }
        return out('needs_review', 'low_confidence', MSG.low_confidence, checks)
    }

    // 4b. no liveness evidence at all (or a Didit result without its liveness): never approve
    if ((pose === null && liveness === null) || (x.provider === 'didit' && liveness === null)) {
        checks.liveness_evidence = { pass: false, detail: 'no pose or liveness result' }
        return out('needs_review', 'low_confidence', MSG.low_confidence, checks)
    }

    // 5. employer business document
    let businessQrMatches = false
    if (input.role === 'employer') {
        const doc = x.business_doc
        const selectedType = input.businessDocType ?? ''
        if (!doc) {
            checks.business = { pass: false, detail: 'no business document extracted' }
            return out('needs_review', 'business_review', MSG.review, checks)
        }
        const detectedType = doc.doc_type ?? ''
        if (detectedType && selectedType && detectedType !== selectedType) {
            checks.business = { pass: false, detail: 'document type differs from selection' }
            return out('needs_review', 'business_mismatch', MSG.review, checks)
        }
        const docType = selectedType || detectedType
        const qrGated = [selectedType, detectedType].some((t) => t === 'dti' || t === 'bir_2303')
        if (!businessNamesMatch(doc.business_name ?? '', input.profile.companyName ?? '')) {
            checks.business = { pass: false, detail: 'name' }
            return out('needs_review', 'business_mismatch', MSG.review, checks)
        }
        const validity = doc.validity_date
        const permitYearWrong = docType === 'mayors_permit' &&
            (!validity || validity.slice(0, 4) !== today.slice(0, 4))
        if ((validity && validity < today) || permitYearWrong) {
            checks.business = { pass: false, detail: 'expired' }
            return out('needs_review', 'business_doc_expired', MSG.review, checks)
        }
        const profileReg = alnum(input.profile.businessRegNumber)
        if (profileReg) {
            const docReg = alnum(doc.registration_number)
            if (!docReg || !(docReg.includes(profileReg) || profileReg.includes(docReg))) {
                checks.business = { pass: false, detail: 'registration number' }
                return out('needs_review', 'business_mismatch', MSG.review, checks)
            }
        }
        const bizQrs = input.qrPayloads.filter((q) => q.source === 'business_doc')
        const officialBizQrs = bizQrs.filter((q) => classifyQrUrl(q.payload) === 'official')
        if (qrGated && officialBizQrs.length === 0) {
            checks.business = { pass: false, detail: 'qr' }
            return out('needs_review', 'qr_untrusted', MSG.review, checks)
        }
        businessQrMatches = officialBizQrs.some((q) => payloadContains(q.payload, doc.registration_number))
        // Every record check passed. The registry result is recorded on its own and
        // applied after the identity thresholds (step 8), so a business_review never
        // hides an identity score in the review band.
        checks.business = { pass: true }
        checks.business_registry = { pass: registry === 'confirmed', detail: registry }
    }

    // 6. QR boost
    let effectiveFace = face
    if (idQrMatches || businessQrMatches) {
        effectiveFace = face + T.qrBoost
        checks.qr_boost = { pass: true, score: effectiveFace }
    }

    // 7. thresholds
    const identityOk =
        effectiveFace >= T.faceApprove &&
        (pose === null || pose >= T.poseApprove) &&
        (liveness === null || liveness >= T.livenessApprove)
    if (!identityOk) return out('needs_review', 'low_confidence', MSG.low_confidence, checks)

    // 8. employer registry: records alone never approve an employer.
    if (input.role === 'employer') {
        if (registry === 'mismatch') return out('needs_review', 'business_mismatch', MSG.review, checks)
        if (registry !== 'confirmed') return out('needs_review', 'business_review', MSG.review, checks)
    }
    return out('approved', 'approved', 'Your identity has been verified.', checks)
}
