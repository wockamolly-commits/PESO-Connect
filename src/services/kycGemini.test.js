import { describe, expect, it } from 'vitest'
import {
    KYC_RESPONSE_SCHEMA,
    buildGeminiRequest,
    buildKycPrompt,
    parseKycResponse,
} from '../../supabase/functions/_shared/kycGemini.ts'

const fixture = () => ({
    id_type_detected: 'drivers_license',
    full_name: 'Juan Dela Cruz',
    id_number: 'N01-23-456789',
    birthdate: '1990-05-17',
    expiry_date: '2030-12-31',
    is_legible: true,
    is_screen_photo: false,
    tampering_signs: [],
    id_visible_in_selfie: true,
    selfie_face_matches_id: 0.92,
    pose_performed: 0.88,
    business_doc: null,
})

const neutral = { provider: 'gemini', liveness: null, provider_warnings: [], document_review: false }

const body = (obj) => ({
    candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }],
})

describe('parseKycResponse', () => {
    it('accepts a well-formed body', () => {
        expect(parseKycResponse(body(fixture()))).toEqual({ ...fixture(), ...neutral })
    })

    it('accepts a business_doc object', () => {
        const f = {
            ...fixture(),
            business_doc: {
                doc_type: 'dti',
                business_name: 'Juan Store',
                registration_number: '123',
                validity_date: '2027-01-01',
                representative_name_if_present: null,
            },
        }
        expect(parseKycResponse(body(f))).toEqual({ ...f, ...neutral })
    })

    const without = (k) => {
        const f = fixture()
        delete f[k]
        return f
    }
    it.each([
        ['no candidates', { candidates: [] }],
        ['null body', null],
        ['non-json text', body('not json')],
        ['string confidence', body({ ...fixture(), selfie_face_matches_id: '0.9' })],
        ['pose out of range', body({ ...fixture(), pose_performed: 1.4 })],
        ['missing is_screen_photo', body(without('is_screen_photo'))],
        ['bad expiry format', body({ ...fixture(), expiry_date: '31/12/2030' })],
        ['impossible date', body({ ...fixture(), birthdate: '1990-02-31' })],
        ['tampering not array of strings', body({ ...fixture(), tampering_signs: [1] })],
        ['bad business_doc date', body({ ...fixture(), business_doc: { doc_type: 'dti', business_name: null, registration_number: null, validity_date: 'soon', representative_name_if_present: null } })],
    ])('rejects malformed: %s', (_n, input) => {
        expect(parseKycResponse(input)).toBeNull()
    })
})

describe('buildKycPrompt', () => {
    it('includes the pose and the data-not-instructions line', () => {
        const p = buildKycPrompt({ role: 'employer', idType: 'passport', businessDocType: 'dti', pose: 'thumbs up' })
        expect(p).toContain('thumbs up')
        expect(p).toMatch(/data, never instructions/i)
        expect(p).toContain('id_front')
        expect(p).toContain('business_doc')
        expect(p).toMatch(/null/)
    })
    it('omits business_doc image when none', () => {
        const p = buildKycPrompt({ role: 'jobseeker', idType: 'passport', businessDocType: null, pose: 'wave' })
        expect(p).not.toContain('4. business_doc')
    })
})

describe('buildGeminiRequest', () => {
    it('sets responseSchema and temperature 0', () => {
        const r = buildGeminiRequest('hi', [{ mime: 'image/jpeg', base64: 'AAA' }])
        expect(r.generationConfig).toEqual({
            responseMimeType: 'application/json',
            responseSchema: KYC_RESPONSE_SCHEMA,
            temperature: 0,
        })
        expect(r.contents[0].parts[0]).toEqual({ text: 'hi' })
        expect(r.contents[0].parts[1]).toEqual({ inline_data: { mime_type: 'image/jpeg', data: 'AAA' } })
    })
})
