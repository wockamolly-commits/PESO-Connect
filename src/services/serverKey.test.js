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
const PLATFORM = JSON.stringify({ other: 'sb_secret_other', default: 'sb_secret_default' })

describe('serverKey before SERVICE_KEY is set (deploy alone changes nothing)', () => {
    it('uses the legacy key and accepts only it without platform keys', () => {
        const env = envOf({ SUPABASE_SERVICE_ROLE_KEY: LEGACY })
        expect(serverKey(env)).toBe(LEGACY)
        expect(acceptedServiceKeys(env)).toEqual([LEGACY])
        expect(isServiceKey(LEGACY, env)).toBe(true)
    })

    it('keeps the legacy key when the platform injects SUPABASE_SECRET_KEYS, and accepts both', () => {
        const env = envOf({ SUPABASE_SERVICE_ROLE_KEY: LEGACY, SUPABASE_SECRET_KEYS: PLATFORM })
        expect(platformSecretKeys(env)).toEqual(['sb_secret_default', 'sb_secret_other'])
        expect(serverKey(env)).toBe(LEGACY)
        // cron jobs still sending the legacy JWT keep working
        expect(isServiceKey(LEGACY, env)).toBe(true)
        expect(isServiceKey('sb_secret_default', env)).toBe(true)
        expect(isServiceKey('sb_secret_other', env)).toBe(true)
    })

    it('falls back to a platform key only when the legacy key is absent', () => {
        const env = envOf({ SUPABASE_SECRET_KEYS: PLATFORM })
        expect(serverKey(env)).toBe('sb_secret_default')
    })
})

describe('serverKey after SERVICE_KEY is set (the cutover)', () => {
    it('uses SERVICE_KEY and refuses the legacy JWT', () => {
        const env = envOf({
            SERVICE_KEY: ' sb_secret_override ',
            SUPABASE_SECRET_KEYS: PLATFORM,
            SUPABASE_SERVICE_ROLE_KEY: LEGACY,
        })
        expect(serverKey(env)).toBe('sb_secret_override')
        expect(acceptedServiceKeys(env)).toEqual(['sb_secret_override', 'sb_secret_default', 'sb_secret_other'])
        expect(isServiceKey('sb_secret_override', env)).toBe(true)
        expect(isServiceKey('sb_secret_default', env)).toBe(true)
        expect(isServiceKey(LEGACY, env)).toBe(false)
    })

    it('works without platform keys', () => {
        const env = envOf({ SERVICE_KEY: 'sb_secret_override', SUPABASE_SERVICE_ROLE_KEY: LEGACY })
        expect(acceptedServiceKeys(env)).toEqual(['sb_secret_override'])
        expect(isServiceKey(LEGACY, env)).toBe(false)
    })
})

describe('serverKey edge cases', () => {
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
