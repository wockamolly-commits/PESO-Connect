// Which server (service-role) key the Edge Functions use, and which bearer
// tokens count as "the service role" for functions that check it themselves
// (kyc-purge-images, annual-verification-reset, send-notification-email).
// Pure: the env getter is injected, so Vitest can drive it.
//
// SERVICE_KEY (a custom function secret: supabase secrets set
// SERVICE_KEY=sb_secret_...) is the ONLY switch from the legacy key to the new
// API keys. Deploying alone changes nothing, even when the platform already
// injects SUPABASE_SECRET_KEYS (a JSON dictionary of the project's secret keys):
//
//   SERVICE_KEY not set  serverKey()          = SUPABASE_SERVICE_ROLE_KEY (legacy JWT);
//                                               a platform secret key only if legacy is absent
//                        acceptedServiceKeys() = legacy + platform secret keys
//   SERVICE_KEY set      serverKey()          = SERVICE_KEY
//                        acceptedServiceKeys() = SERVICE_KEY + platform secret keys
//                                               (the legacy JWT is no longer accepted)
//
// Once SERVICE_KEY is set the legacy JWT is refused by these functions (they
// run with verify_jwt = false), so a revoked, leaked legacy key cannot keep
// working against them even if its value is still injected.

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
  return clean(env('SERVICE_KEY')) || clean(env('SUPABASE_SERVICE_ROLE_KEY')) || platformSecretKeys(env)[0] || ''
}

/** Bearer tokens accepted as the service role by functions that check it themselves. */
export function acceptedServiceKeys(env: EnvGetter): string[] {
  const explicit = clean(env('SERVICE_KEY'))
  const keys = explicit
    ? [explicit, ...platformSecretKeys(env)]
    : [clean(env('SUPABASE_SERVICE_ROLE_KEY')), ...platformSecretKeys(env)]
  return [...new Set(keys.filter(Boolean))]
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
