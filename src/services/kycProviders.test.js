import { describe, expect, it } from 'vitest'
import {
    classifyGeminiStatus,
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

    it('didit resolves to manual with a reason, even with a key', () => {
        const r = resolveKycProviders(env({ KYC_IDENTITY_PROVIDER: 'didit', DIDIT_API_KEY: 'k', GEMINI_API_KEY: 'k' }))
        expect(r).toMatchObject({ identity: 'manual', identityConfigured: false })
        expect(r.notConfiguredReason).toMatch(/didit/i)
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

describe('classifyGeminiStatus', () => {
    it.each([
        [200, 'ok'], [402, 'quota'], [401, 'not_configured'], [403, 'not_configured'],
        [429, 'transient'], [500, 'transient'], [503, 'transient'], [0, 'transient'],
        [400, 'transient'], [404, 'transient'],
    ])('%i -> %s', (status, expected) => {
        expect(classifyGeminiStatus(status)).toBe(expected)
    })
})

describe('verifyBusinessRegistry', () => {
    it('is unavailable until a registry integration exists', () => {
        expect(verifyBusinessRegistry()).toBe('unavailable')
    })
})
