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

const KEY_PROBLEM_STATUSES = new Set(['PERMISSION_DENIED', 'UNAUTHENTICATED'])
const KEY_PROBLEM_REASONS = new Set(['API_KEY_INVALID'])

/**
 * Gemini HTTP status (0 = network error or timeout) plus its parsed JSON error
 * body (or null) -> provider outcome. Google's error shape:
 *   { error: { code, message, status: 'INVALID_ARGUMENT' | 'PERMISSION_DENIED' | ...,
 *              details: [{ '@type': '...ErrorInfo', reason: 'API_KEY_INVALID', ... }] } }
 * An invalid key comes back as 400 INVALID_ARGUMENT with reason API_KEY_INVALID,
 * so the body decides. A key problem means the checker is not configured
 * (staff review); 402 is billing (staff review). 429 RESOURCE_EXHAUSTED (rate or
 * free-tier limit) stays transient: the first attempt ends in an error and the
 * next attempt goes to staff review. Any other 400 is transient too.
 */
export function classifyGeminiResponse(
    status: number,
    body: unknown,
): 'ok' | 'quota' | 'not_configured' | 'transient' {
    if (status === 200) return 'ok'
    if (status === 402) return 'quota'
    if (status === 400 || status === 401 || status === 403) {
        const err = (body && typeof body === 'object') ? (body as { error?: unknown }).error : null
        const e = (err && typeof err === 'object') ? err as { status?: unknown; details?: unknown } : null
        const errStatus = typeof e?.status === 'string' ? e.status : ''
        const reasons = Array.isArray(e?.details)
            ? e.details.map((d) => (d && typeof d === 'object') ? (d as { reason?: unknown }).reason : null)
                .filter((r): r is string => typeof r === 'string')
            : []
        if (KEY_PROBLEM_STATUSES.has(errStatus) || reasons.some((r) => KEY_PROBLEM_REASONS.has(r))) {
            return 'not_configured'
        }
        // 401 / 403 without a readable body are still an auth problem.
        if (status === 401 || status === 403) return 'not_configured'
    }
    return 'transient'
}
