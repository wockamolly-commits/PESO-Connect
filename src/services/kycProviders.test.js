import { describe, expect, it } from 'vitest'
import {
    classifyGeminiResponse,
    resolveKycProviders,
    verifyBusinessRegistry,
} from '../../supabase/functions/_shared/kycProviders.ts'

const env = (o) => (k) => o[k]

describe('resolveKycProviders', () => {
    it('unset setting resolves to manual', () => {
        const r = resolveKycProviders(env({}))
        expect(r).toMatchObject({ identity: 'manual', identityConfigured: false })
        expect(r.notConfiguredReason).toBeTruthy()
    })

    it('gemini with a key resolves to gemini', () => {
        expect(resolveKycProviders(env({ KYC_IDENTITY_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' })))
            .toEqual({ identity: 'gemini', identityConfigured: true, notConfiguredReason: null })
    })

    it('gemini without a key resolves to manual', () => {
        const r = resolveKycProviders(env({ KYC_IDENTITY_PROVIDER: 'gemini' }))
        expect(r).toMatchObject({ identity: 'manual', identityConfigured: false })
        expect(r.notConfiguredReason).toBeTruthy()
    })

    it('a key alone never selects a provider', () => {
        const r = resolveKycProviders(env({ GEMINI_API_KEY: 'k' }))
        expect(r.identity).toBe('manual')
    })

    it('an unknown value resolves to manual with a reason, even with a key', () => {
        const r = resolveKycProviders(env({ KYC_IDENTITY_PROVIDER: 'other-vendor', GEMINI_API_KEY: 'k' }))
        expect(r).toMatchObject({ identity: 'manual', identityConfigured: false })
        expect(r.notConfiguredReason).toMatch(/unknown/i)
    })

    it('explicit manual and unknown values resolve to manual', () => {
        expect(resolveKycProviders(env({ KYC_IDENTITY_PROVIDER: 'manual', GEMINI_API_KEY: 'k' })).identity).toBe('manual')
        expect(resolveKycProviders(env({ KYC_IDENTITY_PROVIDER: 'bogus' })).identity).toBe('manual')
    })

    it('trims and lowercases the setting; blank key counts as missing', () => {
        expect(resolveKycProviders(env({ KYC_IDENTITY_PROVIDER: ' Gemini ', GEMINI_API_KEY: 'k' })).identity).toBe('gemini')
        expect(resolveKycProviders(env({ KYC_IDENTITY_PROVIDER: 'gemini', GEMINI_API_KEY: '  ' })).identity).toBe('manual')
    })
})

// Google's documented error shape (google.rpc.Status with ErrorInfo details).
const googleError = (code, status, reason) => ({
    error: {
        code,
        message: 'error message',
        status,
        details: reason
            ? [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com', metadata: { service: 'generativelanguage.googleapis.com' } }]
            : [],
    },
})

describe('classifyGeminiResponse', () => {
    it.each([
        [200, null, 'ok'],
        [400, googleError(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID'), 'not_configured'],
        [403, googleError(403, 'PERMISSION_DENIED', 'SERVICE_DISABLED'), 'not_configured'],
        [401, googleError(401, 'UNAUTHENTICATED'), 'not_configured'],
        [400, googleError(400, 'PERMISSION_DENIED'), 'not_configured'],
        [401, null, 'not_configured'],
        [403, null, 'not_configured'],
        [402, null, 'quota'],
        [429, googleError(429, 'RESOURCE_EXHAUSTED'), 'transient'],
        [400, googleError(400, 'INVALID_ARGUMENT'), 'transient'],
        [400, googleError(400, 'FAILED_PRECONDITION', 'SOMETHING_ELSE'), 'transient'],
        [400, null, 'transient'],
        [400, 'not json', 'transient'],
        [500, googleError(500, 'INTERNAL'), 'transient'],
        [503, null, 'transient'],
        [0, null, 'transient'],
        [404, googleError(404, 'NOT_FOUND'), 'transient'],
        [500, googleError(500, 'PERMISSION_DENIED', 'API_KEY_INVALID'), 'transient'],
    ])('%i %j -> %s', (status, body, expected) => {
        expect(classifyGeminiResponse(status, body)).toBe(expected)
    })
})

describe('verifyBusinessRegistry', () => {
    it('is unavailable until a registry integration exists', () => {
        expect(verifyBusinessRegistry()).toBe('unavailable')
    })
})
