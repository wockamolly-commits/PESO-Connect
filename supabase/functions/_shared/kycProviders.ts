// Pure provider settings for kyc-verify. No Deno or network access: the caller
// passes an env getter. A provider is chosen only by KYC_IDENTITY_PROVIDER,
// never by the mere presence of a key.

export type IdentityProvider = 'gemini' | 'manual'

export interface ResolvedKycProviders {
    identity: IdentityProvider
    identityConfigured: boolean
    notConfiguredReason: string | null
}

export function resolveKycProviders(get: (k: string) => string | undefined): ResolvedKycProviders {
    const setting = String(get('KYC_IDENTITY_PROVIDER') ?? '').trim().toLowerCase()
    const manual = (reason: string): ResolvedKycProviders => ({
        identity: 'manual', identityConfigured: false, notConfiguredReason: reason,
    })

    if (setting === 'gemini') {
        if (!String(get('GEMINI_API_KEY') ?? '').trim()) return manual('gemini selected but GEMINI_API_KEY is missing')
        return { identity: 'gemini', identityConfigured: true, notConfiguredReason: null }
    }
    if (setting === 'didit') return manual('didit adapter is not available yet')
    if (setting === 'manual' || setting === '') {
        return manual(setting === '' ? 'KYC_IDENTITY_PROVIDER is not set' : 'manual review selected')
    }
    return manual('unknown KYC_IDENTITY_PROVIDER value')
}

/** No registry integration exists yet, so a business is never auto-confirmed. */
export function verifyBusinessRegistry(): 'unavailable' {
    return 'unavailable'
}

/** HTTP status of the Gemini call (0 = network error or timeout) -> provider outcome. */
export function classifyGeminiStatus(status: number): 'ok' | 'quota' | 'not_configured' | 'transient' {
    if (status === 200) return 'ok'
    if (status === 402) return 'quota'
    if (status === 401 || status === 403) return 'not_configured'
    return 'transient'
}
