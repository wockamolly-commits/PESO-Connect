import { describe, expect, it } from 'vitest'
import {
    GENERIC_FRAUD_MESSAGE,
    MANUAL_REVIEW_MESSAGE,
    THRESHOLDS_BY_PROVIDER,
    NO_EXPIRY_ID_TYPES,
    OFFICIAL_QR_HOSTS,
    REASON_CODES,
    THRESHOLDS,
    businessNamesMatch,
    classifyQrUrl,
    decideKyc,
    namesMatch,
    normalizePersonName,
} from '../../supabase/functions/_shared/kycDecision.ts'

const TODAY = '2026-12-09'
const profile = { firstName: 'Juan', middleName: 'Pablo', lastName: 'Dela Cruz' }

const extraction = (over = {}) => ({
    id_type_detected: 'drivers_license',
    full_name: 'DELA CRUZ, JUAN P.',
    id_number: 'N01-23-456789',
    birthdate: '1990-01-01',
    expiry_date: '2030-01-01',
    is_legible: true,
    is_screen_photo: false,
    tampering_signs: [],
    id_visible_in_selfie: true,
    selfie_face_matches_id: 0.9,
    pose_performed: 0.9,
    business_doc: null,
    ...over,
})

const input = (over = {}) => ({
    role: 'jobseeker',
    idType: 'drivers_license',
    profile,
    extraction: extraction(),
    qrPayloads: [],
    today: TODAY,
    recentFraudRejections: 0,
    consecutiveErrors: 0,
    ...over,
})

const bizDoc = (over = {}) => ({
    doc_type: 'dti',
    business_name: 'ABC Trading',
    registration_number: 'BN-123456',
    validity_date: '2027-05-01',
    representative_name_if_present: null,
    ...over,
})
const employer = (docOver = {}, over = {}) => input({
    role: 'employer',
    businessDocType: 'dti',
    profile: { ...profile, companyName: 'ABC Trading Corp.', businessRegNumber: 'BN-123456' },
    extraction: extraction({ business_doc: bizDoc(docOver) }),
    qrPayloads: [{ source: 'business_doc', payload: 'https://bnrs.dti.gov.ph/verify?n=BN123456' }],
    businessRegistry: 'confirmed',
    ...over,
})

describe('normalizePersonName', () => {
    it('lowercases, strips accents, punctuation and suffixes', () => {
        expect(normalizePersonName('  Peña, JUAN Jr.  III ')).toBe('pena juan')
    })
})

describe('namesMatch handles PH ID formats', () => {
    it('LAST, FIRST M. format', () => {
        expect(namesMatch('DELA CRUZ, JUAN P.', profile)).toBe(true)
    })
    it('full name with suffix', () => {
        expect(namesMatch('Juan Pablo Dela Cruz Jr.', profile)).toBe(true)
    })
    it('accent-insensitive', () => {
        expect(namesMatch('JUAN PENA', { firstName: 'Juan', lastName: 'Peña' })).toBe(true)
    })
    it('different first name fails', () => {
        expect(namesMatch('Maria Santos', { firstName: 'Juan', lastName: 'Santos' })).toBe(false)
    })
    it('missing last name fails', () => {
        expect(namesMatch('Juan Pablo', profile)).toBe(false)
    })
    it('allows one typo only in tokens of length >= 5', () => {
        expect(namesMatch('Jhuan Dela Cruz', profile)).toBe(false) // 4-char "juan" needs exact
        expect(namesMatch('Roberto Santos', { firstName: 'Robarto', lastName: 'Santos' })).toBe(true)
        expect(namesMatch('Roberto Santos', { firstName: 'Rebarta', lastName: 'Santos' })).toBe(false)
    })
    it('wrong middle initial fails', () => {
        expect(namesMatch('DELA CRUZ, JUAN M.', profile)).toBe(false)
    })
    it('middle name optional', () => {
        expect(namesMatch('Juan Dela Cruz', profile)).toBe(true)
    })
})

describe('businessNamesMatch', () => {
    it('ignores legal-form words', () => {
        expect(businessNamesMatch('ABC TRADING CORP.', 'ABC Trading')).toBe(true)
    })
    it('different business fails', () => {
        expect(businessNamesMatch('XYZ Inc', 'ABC Inc')).toBe(false)
    })
    it('empty after stripping fails', () => {
        expect(businessNamesMatch('Inc.', 'Corp')).toBe(false)
    })
    it('containment', () => {
        expect(businessNamesMatch('ABC Hardware and Construction Supply', 'ABC Hardware')).toBe(true)
    })
})

describe('classifyQrUrl', () => {
    it('official hosts', () => {
        expect(classifyQrUrl('https://bnrs.dti.gov.ph/verify?x=1')).toBe('official')
        expect(classifyQrUrl('https://x.verify.philsys.gov.ph/')).toBe('official')
        expect(classifyQrUrl('https://bir.gov.ph/')).toBe('official')
    })
    it('lookalikes and shorteners are non_gov', () => {
        expect(classifyQrUrl('https://bir.gov.ph.evil.com/')).toBe('non_gov')
        expect(classifyQrUrl('https://evilbir.gov.ph/')).toBe('non_gov')
        expect(classifyQrUrl('https://bir.gov.ph@evil.com/')).toBe('non_gov')
        expect(classifyQrUrl('http://bit.ly/abc')).toBe('non_gov')
        expect(classifyQrUrl('http://bir.gov.ph/')).toBe('non_gov')
    })
    it('non-urls', () => {
        expect(classifyQrUrl('PCN:1234')).toBe('not_url')
        expect(classifyQrUrl('')).toBe('not_url')
    })
    it('exports constants', () => {
        expect(OFFICIAL_QR_HOSTS).toEqual(['bnrs.dti.gov.ph', 'bir.gov.ph', 'verify.philsys.gov.ph'])
        expect(NO_EXPIRY_ID_TYPES).toEqual(['philsys', 'senior_citizen', 'pwd'])
        expect(THRESHOLDS).toEqual({ faceApprove: 0.85, poseApprove: 0.80, faceReject: 0.50, qrBoost: 0.05 })
    })
})

describe('decideKyc', () => {
    const ex = (o) => extraction(o)

    it('step 1: null extraction -> error, then needs_review after a prior error', () => {
        const a = decideKyc(input({ extraction: null }))
        expect([a.outcome, a.reasonCode]).toEqual(['error', 'checker_error'])
        const b = decideKyc(input({ extraction: null, consecutiveErrors: 1 }))
        expect([b.outcome, b.reasonCode]).toEqual(['needs_review', 'checker_error'])
    })

    it('step 2: hard fails reject with honest messages', () => {
        const cases = [
            [{ is_legible: false }, 'unreadable'],
            [{ id_visible_in_selfie: false }, 'id_not_visible'],
            [{ expiry_date: '2026-12-08' }, 'id_expired'],
            [{ full_name: 'Maria Santos' }, 'name_mismatch'],
        ]
        for (const [o, code] of cases) {
            const d = decideKyc(input({ extraction: ex(o) }))
            expect([d.outcome, d.reasonCode]).toEqual(['rejected', code])
            expect(d.userMessage).not.toBe(GENERIC_FRAUD_MESSAGE)
        }
    })

    it('expiry equal to today is still valid', () => {
        expect(decideKyc(input({ extraction: ex({ expiry_date: TODAY }) })).outcome).toBe('approved')
    })

    it('hard fails take precedence over fraud signals', () => {
        const d = decideKyc(input({ extraction: ex({ is_screen_photo: true, expiry_date: '2020-01-01' }) }))
        expect(d.reasonCode).toBe('id_expired')
    })

    it('step 3: each fraud signal -> generic message', () => {
        const cases = [
            { is_screen_photo: true },
            { tampering_signs: ['font mismatch'] },
            { selfie_face_matches_id: 0.49 },
            { pose_performed: 0.49 },
        ]
        for (const o of cases) {
            const d = decideKyc(input({ extraction: ex(o) }))
            expect([d.outcome, d.reasonCode]).toEqual(['rejected', 'identity_unconfirmed'])
            expect(d.userMessage).toBe(GENERIC_FRAUD_MESSAGE)
        }
    })

    it('face exactly 0.50 and pose exactly 0.50 are not fraud signals', () => {
        const d = decideKyc(input({ extraction: ex({ selfie_face_matches_id: 0.5, pose_performed: 0.5 }) }))
        expect([d.outcome, d.reasonCode]).toEqual(['needs_review', 'low_confidence'])
    })

    it('official ID QR with unreadable id number is an OCR miss: review, not fraud, no escalation', () => {
        const qrPayloads = [{ source: 'id', payload: 'https://verify.philsys.gov.ph/?id=999' }]
        const d = decideKyc(input({ extraction: extraction({ id_number: null }), qrPayloads, recentFraudRejections: 2 }))
        expect([d.outcome, d.reasonCode]).toEqual(['needs_review', 'low_confidence'])
        expect(d.checks.fraud.pass).toBe(true)
    })

    it('official ID QR with mismatching id number is fraud', () => {
        const d = decideKyc(input({ qrPayloads: [{ source: 'id', payload: 'https://verify.philsys.gov.ph/?id=999' }] }))
        expect([d.outcome, d.reasonCode]).toEqual(['rejected', 'identity_unconfirmed'])
        expect(d.userMessage).toBe(GENERIC_FRAUD_MESSAGE)
    })

    it('non-official or non-url ID QR is ignored', () => {
        const d = decideKyc(input({ qrPayloads: [
            { source: 'id', payload: 'https://evil.example/?id=1' },
            { source: 'id', payload: 'PCN:1234' },
        ] }))
        expect(d.outcome).toBe('approved')
    })

    it('escalation: 2 recent fraud rejections -> needs_review', () => {
        const d = decideKyc(input({ extraction: ex({ is_screen_photo: true }), recentFraudRejections: 2 }))
        expect([d.outcome, d.reasonCode]).toEqual(['needs_review', 'repeated_fraud_signals'])
        const e = decideKyc(input({ extraction: ex({ is_screen_photo: true }), recentFraudRejections: 1 }))
        expect(e.outcome).toBe('rejected')
    })

    it('escalation does not affect honest hard fails', () => {
        const d = decideKyc(input({ extraction: ex({ expiry_date: '2020-01-01' }), recentFraudRejections: 5 }))
        expect(d.reasonCode).toBe('id_expired')
    })

    it('step 4: null expiry', () => {
        const p = decideKyc(input({ idType: 'philsys', extraction: ex({ expiry_date: null }) }))
        expect(p.outcome).toBe('approved')
        const d = decideKyc(input({ extraction: ex({ expiry_date: null }) }))
        expect([d.outcome, d.reasonCode]).toEqual(['needs_review', 'low_confidence'])
    })

    it('step 7: thresholds are inclusive at 0.85 / 0.80', () => {
        const ok = decideKyc(input({ extraction: ex({ selfie_face_matches_id: 0.85, pose_performed: 0.8 }) }))
        expect(ok.outcome).toBe('approved')
        expect(ok.reasonCode).toBe('approved')
        const lowFace = decideKyc(input({ extraction: ex({ selfie_face_matches_id: 0.84, pose_performed: 0.9 }) }))
        expect([lowFace.outcome, lowFace.reasonCode]).toEqual(['needs_review', 'low_confidence'])
        const lowPose = decideKyc(input({ extraction: ex({ selfie_face_matches_id: 0.9, pose_performed: 0.79 }) }))
        expect(lowPose.outcome).toBe('needs_review')
    })

    it('step 6: official ID QR with matching id lifts 0.82 -> approved; no QR stays review', () => {
        const e = ex({ selfie_face_matches_id: 0.82 })
        expect(decideKyc(input({ extraction: e })).outcome).toBe('needs_review')
        const qr = [{ source: 'id', payload: 'https://verify.philsys.gov.ph/?pcn=N0123456789' }]
        expect(decideKyc(input({ extraction: e, qrPayloads: qr })).outcome).toBe('approved')
    })

    it('QR boost does not help below 0.80 face', () => {
        const qr = [{ source: 'id', payload: 'https://verify.philsys.gov.ph/?pcn=N0123456789' }]
        expect(decideKyc(input({ extraction: ex({ selfie_face_matches_id: 0.79 }), qrPayloads: qr })).outcome).toBe('needs_review')
    })

    it('step 5: employer business checks', () => {
        expect(decideKyc(employer()).outcome).toBe('approved')

        const cases = [
            [{ business_name: 'XYZ Hardware' }, 'business_mismatch'],
            [{ validity_date: '2026-12-08' }, 'business_doc_expired'],
            [{ registration_number: 'BN-999999' }, 'business_mismatch'],
        ]
        for (const [o, code] of cases) {
            const d = decideKyc(employer(o))
            expect([d.outcome, d.reasonCode]).toEqual(['needs_review', code])
        }
    })

    it('business doc valid through today is still valid', () => {
        expect(decideKyc(employer({ validity_date: TODAY })).outcome).toBe('approved')
    })

    it('step 5: business QR must be official for dti / bir_2303', () => {
        for (const payload of ['https://evil.example/BN123456', 'BN-123456']) {
            const d = decideKyc(employer({}, { qrPayloads: [{ source: 'business_doc', payload }] }))
            expect([d.outcome, d.reasonCode]).toEqual(['needs_review', 'qr_untrusted'])
        }
        const none = decideKyc(employer({}, { qrPayloads: [] }))
        expect(none.reasonCode).toBe('qr_untrusted')
    })

    it('step 5: sec / mayors_permit need no QR; permit year must be current year', () => {
        const sec = employer({ doc_type: 'sec' }, { businessDocType: 'sec', qrPayloads: [] })
        expect(decideKyc(sec).outcome).toBe('approved')
        const ok = employer({ doc_type: 'mayors_permit', validity_date: '2026-12-31' }, { businessDocType: 'mayors_permit', qrPayloads: [] })
        expect(decideKyc(ok).outcome).toBe('approved')
        const old = employer({ doc_type: 'mayors_permit', validity_date: '2025-12-31' }, { businessDocType: 'mayors_permit', qrPayloads: [] })
        expect(decideKyc(old).reasonCode).toBe('business_doc_expired')
        const future = employer({ doc_type: 'mayors_permit', validity_date: '2027-12-31' }, { businessDocType: 'mayors_permit', qrPayloads: [] })
        expect(decideKyc(future).reasonCode).toBe('business_doc_expired')
    })

    it('employer without extracted business doc needs review', () => {
        const d = decideKyc(employer({}, { extraction: extraction({ business_doc: null }) }))
        expect([d.outcome, d.reasonCode]).toEqual(['needs_review', 'business_review'])
    })

    it('official business QR with matching reg number lifts face 0.82', () => {
        const e = extraction({ selfie_face_matches_id: 0.82, business_doc: bizDoc() })
        expect(decideKyc(employer({}, { extraction: e })).outcome).toBe('approved')
        const bad = employer({}, { extraction: e, qrPayloads: [{ source: 'business_doc', payload: 'https://bnrs.dti.gov.ph/verify?n=OTHER' }] })
        expect(decideKyc(bad).outcome).toBe('needs_review')
    })

    it('jobseekers ignore business data', () => {
        const d = decideKyc(input({ extraction: extraction({ business_doc: bizDoc({ business_name: 'junk' }) }) }))
        expect(d.outcome).toBe('approved')
    })

    it('approved carries a checks record', () => {
        const d = decideKyc(input())
        expect(d.checks.name.pass).toBe(true)
        expect(d.checks.face.score).toBe(0.9)
    })

    it('detected dti but selected sec -> needs_review business_mismatch', () => {
        const d = decideKyc(employer({ doc_type: 'dti' }, { businessDocType: 'sec', qrPayloads: [{ source: 'business_doc', payload: 'https://evil.example/x' }] }))
        expect([d.outcome, d.reasonCode]).toEqual(['needs_review', 'business_mismatch'])
    })

    it('QR gate applies when the detected type is dti even if selection is absent', () => {
        const d = decideKyc(employer({ doc_type: 'dti' }, { businessDocType: undefined, qrPayloads: [{ source: 'business_doc', payload: 'https://evil.example/x' }] }))
        expect(d.reasonCode).toBe('qr_untrusted')
    })

    it('every returned reasonCode is a known REASON_CODES value', () => {
        const known = Object.values(REASON_CODES)
        const cases = [
            input({ extraction: null }), input({ extraction: null, consecutiveErrors: 1 }),
            input({ extraction: extraction({ is_legible: false }) }),
            input({ extraction: extraction({ id_visible_in_selfie: false }) }),
            input({ extraction: extraction({ expiry_date: '2020-01-01' }) }),
            input({ extraction: extraction({ full_name: 'X Y' }) }),
            input({ extraction: extraction({ is_screen_photo: true }) }),
            input({ extraction: extraction({ is_screen_photo: true }), recentFraudRejections: 2 }),
            input({ extraction: extraction({ expiry_date: null }) }),
            input(), employer({ business_name: 'Zzz' }), employer({ validity_date: '2020-01-01' }),
            employer({}, { qrPayloads: [] }),
        ]
        for (const c of cases) expect(known).toContain(decideKyc(c).reasonCode)
    })
})

describe('provider-neutral decisions', () => {
    const didit = (o = {}) => extraction({
        provider: 'didit', liveness: 0.95, pose_performed: null, id_visible_in_selfie: null,
        selfie_face_matches_id: 0.92, provider_warnings: [], document_review: false, ...o,
    })
    const dec = (o) => decideKyc(input(o))
    const pair = (d) => [d.outcome, d.reasonCode]

    it('exports provider thresholds with gemini unchanged', () => {
        expect(THRESHOLDS_BY_PROVIDER.didit).toMatchObject({ faceApprove: 0.80, faceReject: 0.30, livenessApprove: 0.80, livenessReject: 0.30 })
        expect(THRESHOLDS_BY_PROVIDER.gemini).toMatchObject({ faceApprove: 0.85, faceReject: 0.50, poseApprove: 0.80 })
    })

    it('not_configured and quota go straight to manual review', () => {
        for (const providerOutcome of ['not_configured', 'quota']) {
            for (const consecutiveErrors of [0, 3]) {
                const d = dec({ extraction: null, providerOutcome, consecutiveErrors })
                expect(pair(d)).toEqual(['needs_review', 'manual_review'])
                expect(d.userMessage).toBe(MANUAL_REVIEW_MESSAGE)
            }
        }
    })

    it('transient follows the existing error rule', () => {
        expect(pair(dec({ extraction: null, providerOutcome: 'transient' }))).toEqual(['error', 'checker_error'])
        expect(pair(dec({ extraction: null, providerOutcome: 'transient', consecutiveErrors: 1 }))).toEqual(['needs_review', 'checker_error'])
    })

    it('unrecognised_document needs review, never rejects', () => {
        expect(pair(dec({ extraction: null, providerOutcome: 'unrecognised_document' }))).toEqual(['needs_review', 'low_confidence'])
    })

    it('didit good scores approve a jobseeker', () => {
        expect(pair(dec({ extraction: didit() }))).toEqual(['approved', 'approved'])
    })

    it('didit face and liveness thresholds', () => {
        expect(pair(dec({ extraction: didit({ selfie_face_matches_id: 0.75 }) }))).toEqual(['needs_review', 'low_confidence'])
        expect(pair(dec({ extraction: didit({ selfie_face_matches_id: 0.80 }) }))).toEqual(['approved', 'approved'])
        expect(pair(dec({ extraction: didit({ selfie_face_matches_id: 0.20 }) }))).toEqual(['rejected', 'identity_unconfirmed'])
        expect(pair(dec({ extraction: didit({ liveness: 0.20 }) }))).toEqual(['rejected', 'identity_unconfirmed'])
        expect(pair(dec({ extraction: didit({ liveness: 0.60 }) }))).toEqual(['needs_review', 'low_confidence'])
    })

    it('didit document_review forces review', () => {
        expect(pair(dec({ extraction: didit({ document_review: true }) }))).toEqual(['needs_review', 'low_confidence'])
    })

    it('our name rule wins over a vendor approval', () => {
        expect(pair(dec({ extraction: didit({ full_name: 'Maria Santos' }) }))).toEqual(['rejected', 'name_mismatch'])
    })

    it('no liveness evidence is never approved', () => {
        const d = dec({ extraction: extraction({ pose_performed: null, liveness: null }) })
        expect(pair(d)).toEqual(['needs_review', 'low_confidence'])
    })

    it('a didit extraction without liveness never approves, even with a pose score', () => {
        expect(pair(dec({ extraction: didit({ liveness: null, pose_performed: 0.95 }) }))).toEqual(['needs_review', 'low_confidence'])
        expect(pair(dec({ extraction: didit({ liveness: null }) }))).toEqual(['needs_review', 'low_confidence'])
    })

    it('id_visible_in_selfie null is skipped only for didit', () => {
        expect(pair(dec({ extraction: extraction({ id_visible_in_selfie: null }) }))).toEqual(['rejected', 'id_not_visible'])
        expect(pair(dec({ extraction: extraction({ provider: 'gemini', id_visible_in_selfie: null }) }))).toEqual(['rejected', 'id_not_visible'])
        expect(pair(dec({ extraction: didit({ id_visible_in_selfie: false }) }))).toEqual(['rejected', 'id_not_visible'])
        expect(pair(dec({ extraction: didit() }))).toEqual(['approved', 'approved'])
    })

    it('an unknown provider value falls back to the gemini thresholds', () => {
        const x = extraction({ provider: 'mystery', selfie_face_matches_id: 0.82 })
        expect(pair(dec({ extraction: x }))).toEqual(['needs_review', 'low_confidence'])
        expect(pair(dec({ extraction: extraction({ provider: 'mystery' }) }))).toEqual(['approved', 'approved'])
    })

    it('didit threshold boundaries', () => {
        expect(pair(dec({ extraction: didit({ selfie_face_matches_id: 0.30 }) }))).toEqual(['needs_review', 'low_confidence'])
        expect(pair(dec({ extraction: didit({ liveness: 0.30 }) }))).toEqual(['needs_review', 'low_confidence'])
        expect(pair(dec({ extraction: didit({ liveness: 0.80 }) }))).toEqual(['approved', 'approved'])
    })

    it('not_configured and quota win even with a name mismatch', () => {
        const x = extraction({ full_name: 'Maria Santos' })
        for (const providerOutcome of ['not_configured', 'quota']) {
            expect(pair(dec({ extraction: x, providerOutcome }))).toEqual(['needs_review', 'manual_review'])
        }
    })

    it('repeated fraud escalation applies to didit', () => {
        const x = didit({ is_screen_photo: true })
        expect(pair(dec({ extraction: x, recentFraudRejections: 2 }))).toEqual(['needs_review', 'repeated_fraud_signals'])
        expect(pair(dec({ extraction: x }))).toEqual(['rejected', 'identity_unconfirmed'])
    })

    it('employer never approves without a confirmed registry', () => {
        expect(pair(decideKyc(employer({}, { businessRegistry: 'unavailable' })))).toEqual(['needs_review', 'business_review'])
        expect(pair(decideKyc(employer({}, { businessRegistry: 'confirmed' })))).toEqual(['approved', 'approved'])
        expect(pair(decideKyc(employer({}, { businessRegistry: 'mismatch' })))).toEqual(['needs_review', 'business_mismatch'])
    })

    it('omitted providerOutcome / businessRegistry default to ok / unavailable', () => {
        const e = employer()
        delete e.businessRegistry
        expect(pair(decideKyc(e))).toEqual(['needs_review', 'business_review'])
    })

    it('employer with passing records but review-band identity is low_confidence, not business_review', () => {
        for (const registry of ['unavailable', 'mismatch']) {
            // face 0.7 (+0.05 QR boost = 0.75) is in the review band
            const e = extraction({ selfie_face_matches_id: 0.7, business_doc: bizDoc() })
            expect(pair(decideKyc(employer({}, { extraction: e, businessRegistry: registry })))).toEqual(['needs_review', 'low_confidence'])
            const p = extraction({ selfie_face_matches_id: 0.6, pose_performed: 0.7, business_doc: bizDoc({ doc_type: 'sec' }) })
            const d = decideKyc(employer({ doc_type: 'sec' }, { extraction: p, businessDocType: 'sec', qrPayloads: [], businessRegistry: registry }))
            expect(pair(d)).toEqual(['needs_review', 'low_confidence'])
            expect(d.checks.business).toEqual({ pass: true })
            expect(d.checks.business_registry).toEqual({ pass: false, detail: registry })
        }
    })

    it('employer with passing records and identity but no registry is business_review, records pass', () => {
        const d = decideKyc(employer({}, { businessRegistry: 'unavailable' }))
        expect(pair(d)).toEqual(['needs_review', 'business_review'])
        expect(d.checks.business).toEqual({ pass: true })
        expect(d.checks.business_registry).toEqual({ pass: false, detail: 'unavailable' })
        const c = decideKyc(employer())
        expect(c.checks.business_registry).toEqual({ pass: true, detail: 'confirmed' })
    })

    it('employer with no business doc is business_review', () => {
        const d = decideKyc(employer({}, { extraction: extraction({ business_doc: null }) }))
        expect(pair(d)).toEqual(['needs_review', 'business_review'])
    })

    it('employer failing an identity hard rule is still rejected', () => {
        const d = decideKyc(employer({}, { extraction: extraction({ expiry_date: '2020-01-01', business_doc: bizDoc() }) }))
        expect(pair(d)).toEqual(['rejected', 'id_expired'])
    })
})
