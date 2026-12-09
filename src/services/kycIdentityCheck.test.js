import { describe, expect, it, vi } from 'vitest'
import { runIdentityCheck } from '../../supabase/functions/_shared/kycIdentityCheck.ts'

const env = (o) => (k) => o[k]
const GEMINI = { KYC_IDENTITY_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' }

const request = (over = {}) => ({
    role: 'jobseeker',
    idType: 'drivers_license',
    businessDocType: null,
    pose: 'thumbs up',
    images: vi.fn(() => [{ mime: 'image/jpeg', base64: 'AAAA' }]),
    ...over,
})

const fixture = {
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
}
const geminiBody = (obj) => ({
    candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }],
})
const jsonResponse = (status, body) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json' },
})
// Google's documented error shape (google.rpc.Status).
const googleError = (code, status, reason) => ({
    error: {
        code,
        message: 'API key not valid. Please pass a valid API key.',
        status,
        details: reason
            ? [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com' }]
            : [],
    },
})

const deps = (envObj, fetchImpl) => {
    const log = vi.fn()
    const logError = vi.fn()
    const fetch = vi.fn(fetchImpl ?? (async () => { throw new Error('fetch must not be called') }))
    return { env: env(envObj), fetch, log, logError }
}

describe('runIdentityCheck wiring', () => {
    it('setting unset with a key present: no fetch call, not_configured', async () => {
        const d = deps({ GEMINI_API_KEY: 'test-key' })
        const req = request()
        const r = await runIdentityCheck(req, d)
        expect(r).toEqual({ provider: 'manual', providerOutcome: 'not_configured', extraction: null, httpStatus: 0 })
        expect(d.fetch).not.toHaveBeenCalled()
        expect(req.images).not.toHaveBeenCalled()
    })

    it('gemini + 400 API_KEY_INVALID -> not_configured, body never logged', async () => {
        const d = deps(GEMINI, async () => jsonResponse(400, googleError(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID')))
        const r = await runIdentityCheck(request(), d)
        expect(r).toMatchObject({ provider: 'gemini', providerOutcome: 'not_configured', extraction: null, httpStatus: 400 })
        expect(d.fetch).toHaveBeenCalledTimes(1)
        const logged = JSON.stringify([...d.log.mock.calls, ...d.logError.mock.calls])
        expect(logged).not.toMatch(/API key not valid|API_KEY_INVALID|INVALID_ARGUMENT/)
        expect(d.logError).toHaveBeenCalledWith('kyc-verify: gemini http', 400, 'not_configured')
    })

    it('sends the key header, model and images to the Gemini endpoint', async () => {
        const d = deps({ ...GEMINI, GEMINI_MODEL: 'my-model' }, async () => jsonResponse(200, geminiBody(fixture)))
        await runIdentityCheck(request(), d)
        const [url, init] = d.fetch.mock.calls[0]
        expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/my-model:generateContent')
        expect(init.headers['x-goog-api-key']).toBe('test-key')
        expect(JSON.parse(init.body).contents[0].parts).toHaveLength(2)
    })

    it('402 -> quota', async () => {
        const d = deps(GEMINI, async () => jsonResponse(402, {}))
        expect((await runIdentityCheck(request(), d)).providerOutcome).toBe('quota')
    })

    it('429 RESOURCE_EXHAUSTED -> transient', async () => {
        const d = deps(GEMINI, async () => jsonResponse(429, googleError(429, 'RESOURCE_EXHAUSTED')))
        expect((await runIdentityCheck(request(), d)).providerOutcome).toBe('transient')
    })

    it('200 well-formed -> ok with an extraction', async () => {
        const d = deps(GEMINI, async () => jsonResponse(200, geminiBody(fixture)))
        const r = await runIdentityCheck(request(), d)
        expect(r.providerOutcome).toBe('ok')
        expect(r.extraction).toMatchObject({ full_name: 'Juan Dela Cruz', provider: 'gemini' })
    })

    it('200 unparseable -> ok with a null extraction', async () => {
        const d = deps(GEMINI, async () => jsonResponse(200, geminiBody('not the schema')))
        const r = await runIdentityCheck(request(), d)
        expect(r).toMatchObject({ providerOutcome: 'ok', extraction: null, httpStatus: 200 })
    })

    it('network throw -> transient', async () => {
        const d = deps(GEMINI, async () => { throw new TypeError('network down') })
        const r = await runIdentityCheck(request(), d)
        expect(r).toMatchObject({ providerOutcome: 'transient', extraction: null, httpStatus: 0 })
    })

    it('timeout -> transient', async () => {
        const d = deps(GEMINI, (_url, init) => new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }))
        d.timeoutMs = 10
        const r = await runIdentityCheck(request(), d)
        expect(r).toMatchObject({ providerOutcome: 'transient', extraction: null, httpStatus: 0 })
        expect(d.logError).toHaveBeenCalledWith('kyc-verify: gemini request failed', expect.any(String))
    })
})
