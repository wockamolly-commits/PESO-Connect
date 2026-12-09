import { describe, it, expect } from 'vitest'
import {
    acceptedServiceKeys,
    bearerToken,
    isServiceKey,
    platformSecretKeys,
    serverKey,
} from '../../supabase/functions/_shared/serverKey'

const envOf = (values) => (k) => values[k]
const LEGACY = 'legacy-service-role-jwt'

describe('serverKey', () => {
    it('falls back to the legacy service role key when no new key exists', () => {
        const env = envOf({ SUPABASE_SERVICE_ROLE_KEY: LEGACY })
        expect(serverKey(env)).toBe(LEGACY)
        expect(acceptedServiceKeys(env)).toEqual([LEGACY])
        expect(isServiceKey(LEGACY, env)).toBe(true)
    })

    it('prefers SUPABASE_SECRET_KEYS.default over the legacy key', () => {
        const env = envOf({
            SUPABASE_SERVICE_ROLE_KEY: LEGACY,
            SUPABASE_SECRET_KEYS: JSON.stringify({ other: 'sb_secret_other', default: 'sb_secret_default' }),
        })
        expect(platformSecretKeys(env)).toEqual(['sb_secret_default', 'sb_secret_other'])
        expect(serverKey(env)).toBe('sb_secret_default')
        expect(isServiceKey('sb_secret_other', env)).toBe(true)
        // once a new key exists, the legacy JWT is no longer accepted as a bearer
        expect(isServiceKey(LEGACY, env)).toBe(false)
    })

    it('prefers the SERVICE_KEY override over everything', () => {
        const env = envOf({
            SERVICE_KEY: ' sb_secret_override ',
            SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_default' }),
            SUPABASE_SERVICE_ROLE_KEY: LEGACY,
        })
        expect(serverKey(env)).toBe('sb_secret_override')
        expect(isServiceKey('sb_secret_override', env)).toBe(true)
        expect(isServiceKey(LEGACY, env)).toBe(false)
    })

    it('ignores a malformed SUPABASE_SECRET_KEYS value', () => {
        const env = envOf({ SUPABASE_SECRET_KEYS: 'not json', SUPABASE_SERVICE_ROLE_KEY: LEGACY })
        expect(platformSecretKeys(env)).toEqual([])
        expect(serverKey(env)).toBe(LEGACY)
        expect(platformSecretKeys(envOf({ SUPABASE_SECRET_KEYS: '["a"]' }))).toEqual([])
    })

    it('refuses empty tokens and works with no keys configured', () => {
        expect(isServiceKey('', envOf({ SUPABASE_SERVICE_ROLE_KEY: LEGACY }))).toBe(false)
        expect(isServiceKey('anything', envOf({}))).toBe(false)
        expect(serverKey(envOf({}))).toBe('')
    })

    it('parses bearer headers', () => {
        expect(bearerToken('Bearer abc ')).toBe('abc')
        expect(bearerToken('bearer abc')).toBe('abc')
        expect(bearerToken('Basic abc')).toBe('')
        expect(bearerToken(null)).toBe('')
    })
})
