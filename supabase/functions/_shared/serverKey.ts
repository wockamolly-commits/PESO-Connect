// Which server (service-role) key the Edge Functions use, and which bearer
// tokens count as "the service role" for functions that check it themselves
// (kyc-purge-images, annual-verification-reset, send-notification-email).
// Pure: the env getter is injected, so Vitest can drive it.
//
// Order of preference:
//   1. SERVICE_KEY            - a custom function secret (supabase secrets set
//                               SERVICE_KEY=sb_secret_...), explicit override;
//   2. SUPABASE_SECRET_KEYS   - injected by the platform: a JSON dictionary of
//                               the project's secret API keys; 'default' is used;
//   3. SUPABASE_SERVICE_ROLE_KEY - the legacy service_role JWT (injected).
//
// Bearer checks accept the NEW keys only once one is available (1 or 2). The
// legacy JWT is accepted only when no new key exists: after the legacy keys
// are disabled in the dashboard the injected legacy value may still be present,
// and these functions run with verify_jwt = false, so accepting it then would
// keep a revoked (leaked) key working against them.

export type EnvGetter = (key: string) => string | undefined

const clean = (v: string | undefined) => (v ?? '').trim()

/** All values of SUPABASE_SECRET_KEYS ('default' first); [] if absent or not JSON. */
export function platformSecretKeys(env: EnvGetter): string[] {
  const raw = clean(env('SUPABASE_SECRET_KEYS'))
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
    const dict = parsed as Record<string, unknown>
    const values = Object.entries(dict)
      .sort(([a], [b]) => (a === 'default' ? -1 : b === 'default' ? 1 : 0))
      .map(([, v]) => (typeof v === 'string' ? v.trim() : ''))
      .filter(Boolean)
    return [...new Set(values)]
  } catch {
    return []
  }
}

/** The key to create service clients with and to call other functions with. */
export function serverKey(env: EnvGetter): string {
  return clean(env('SERVICE_KEY')) || platformSecretKeys(env)[0] || clean(env('SUPABASE_SERVICE_ROLE_KEY'))
}

/** Bearer tokens accepted as the service role by functions that check it themselves. */
export function acceptedServiceKeys(env: EnvGetter): string[] {
  const modern = [clean(env('SERVICE_KEY')), ...platformSecretKeys(env)].filter(Boolean)
  if (modern.length > 0) return [...new Set(modern)]
  const legacy = clean(env('SUPABASE_SERVICE_ROLE_KEY'))
  return legacy ? [legacy] : []
}

export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const x = enc.encode(a)
  const y = enc.encode(b)
  let diff = x.length ^ y.length
  const len = Math.max(x.length, y.length)
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

/** Constant-time per key; every accepted key is compared (no early exit). */
export function isServiceKey(token: string, env: EnvGetter): boolean {
  if (!token) return false
  let ok = false
  for (const key of acceptedServiceKeys(env)) {
    if (timingSafeEqual(token, key)) ok = true
  }
  return ok
}

/** Bearer token of an Authorization header value ('' if none). */
export function bearerToken(header: string | null | undefined): string {
  const h = header ?? ''
  return /^Bearer\s+/i.test(h) ? h.replace(/^Bearer\s+/i, '').trim() : ''
}
