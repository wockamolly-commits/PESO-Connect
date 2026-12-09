// The identity-provider step of kyc-verify: resolve the configured provider,
// call Gemini when it is selected, classify the answer and parse the extraction.
// fetch and the env getter are injected, so Vitest can drive it without network
// or Deno. Logged: only the HTTP status and the classification, never the request,
// the response body or the extracted fields.
//
// One retry, after a short wait, when Google answers 500/503 (overloaded) or the
// network fails without a timeout. Never on 429, other 4xx, any 200, or a timeout,
// and not once more than RETRY_BUDGET_MS have passed since the first attempt began.

import type { KycExtraction, ProviderOutcome } from './kycDecision.ts'
import { buildGeminiRequest, buildKycPrompt, parseKycResponse } from './kycGemini.ts'
import { classifyGeminiResponse, resolveKycProviders } from './kycProviders.ts'

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'
/** Free-tier calls were seen taking up to 43 s, so 45 s was too tight. */
export const GEMINI_TIMEOUT_MS = 75_000
/** Google's JSON error bodies are small; anything bigger is not read. */
const MAX_ERROR_BODY_CHARS = 16 * 1024
export const RETRY_DELAY_MS = 2_000
/**
 * No retry is started once this much time has passed since the first attempt began.
 * Worst case: 40 s + RETRY_DELAY_MS + GEMINI_TIMEOUT_MS = about 117 s, under the
 * 150 s Supabase Edge Function wall-clock limit.
 */
export const RETRY_BUDGET_MS = 40_000

export interface IdentityCheckDeps {
    env: (k: string) => string | undefined
    fetch: (url: string, init: RequestInit) => Promise<Response>
    log?: (...args: unknown[]) => void
    logError?: (...args: unknown[]) => void
    timeoutMs?: number
    /** Wait between the attempts; defaults to setTimeout. */
    sleep?: (ms: number) => Promise<void>
    /** Clock in ms for the retry budget; defaults to Date.now. */
    now?: () => number
}

export interface IdentityCheckRequest {
    role: string
    idType: string
    businessDocType: string | null
    pose: string
    /** Built only when a provider is actually called. */
    images: () => { mime: string; base64: string }[]
}

export interface IdentityCheckResult {
    provider: 'gemini' | 'manual'
    providerOutcome: ProviderOutcome
    extraction: KycExtraction | null
    /** HTTP status of the provider call; 0 = not called, network error or timeout. */
    httpStatus: number
}

/** Reads a non-200 body as JSON if it is small; never throws, never logs it. */
async function readErrorBody(res: Response): Promise<unknown> {
    try {
        const len = Number(res.headers.get('content-length') ?? '')
        if (Number.isFinite(len) && len > MAX_ERROR_BODY_CHARS) {
            await res.body?.cancel().catch(() => {})
            return null
        }
        const text = await res.text()
        if (text.length > MAX_ERROR_BODY_CHARS) return null
        return JSON.parse(text)
    } catch {
        return null
    }
}

export async function runIdentityCheck(
    req: IdentityCheckRequest,
    deps: IdentityCheckDeps,
): Promise<IdentityCheckResult> {
    const log = deps.log ?? (() => {})
    const logError = deps.logError ?? (() => {})

    // KYC_IDENTITY_PROVIDER picks the provider; anything not configured goes to
    // staff review without any external call.
    const providers = resolveKycProviders(deps.env)
    if (providers.identity === 'manual') {
        log('kyc-verify: manual review,', providers.notConfiguredReason)
        return { provider: 'manual', providerOutcome: 'not_configured', extraction: null, httpStatus: 0 }
    }

    const key = String(deps.env('GEMINI_API_KEY') ?? '').trim()
    const model = String(deps.env('GEMINI_MODEL') ?? '').trim() || DEFAULT_GEMINI_MODEL
    const prompt = buildKycPrompt({
        role: req.role,
        idType: req.idType,
        businessDocType: req.businessDocType,
        pose: req.pose,
    })

    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
    const now = deps.now ?? (() => Date.now())
    const startedAt = now()
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    const requestBody = JSON.stringify(buildGeminiRequest(prompt, req.images()))

    let status = 0
    let body: unknown = null
    let extraction: KycExtraction | null = null
    for (let attempt = 1; attempt <= 2; attempt++) {
        status = 0
        body = null
        extraction = null
        let timedOut = false
        const controller = new AbortController()
        // one timer per attempt covers the request and reading the body
        const timer = setTimeout(() => {
            timedOut = true
            controller.abort()
        }, deps.timeoutMs ?? GEMINI_TIMEOUT_MS)
        try {
            const res = await deps.fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
                body: requestBody,
                signal: controller.signal,
            })
            if (res.status === 200) {
                const parsed = await res.json()
                status = 200
                // an unparseable 200 stays 'ok' with a null extraction (decideKyc's error rule)
                extraction = parseKycResponse(parsed)
                if (!extraction) logError('kyc-verify: gemini response unparseable')
            } else {
                status = res.status
                body = await readErrorBody(res)
            }
        } catch (e) {
            status = 0
            extraction = null
            logError('kyc-verify: gemini request failed', e instanceof Error ? e.name : 'unknown')
        } finally {
            clearTimeout(timer)
        }

        const retryable = status === 500 || status === 503 || (status === 0 && !timedOut)
        if (attempt === 1 && retryable && now() - startedAt <= RETRY_BUDGET_MS) {
            log('kyc-verify: gemini attempt', attempt, 'status', status, 'retrying once')
            await sleep(RETRY_DELAY_MS)
            continue
        }
        break
    }

    const providerOutcome = classifyGeminiResponse(status, body)
    if (providerOutcome !== 'ok') logError('kyc-verify: gemini http', status, providerOutcome)
    return { provider: 'gemini', providerOutcome, extraction, httpStatus: status }
}
