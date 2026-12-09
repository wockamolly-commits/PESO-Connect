// The identity-provider step of kyc-verify: resolve the configured provider,
// call Gemini when it is selected, classify the answer and parse the extraction.
// fetch and the env getter are injected, so Vitest can drive it without network
// or Deno. Logged: only the HTTP status and the classification, never the request,
// the response body or the extracted fields.

import type { KycExtraction, ProviderOutcome } from './kycDecision.ts'
import { buildGeminiRequest, buildKycPrompt, parseKycResponse } from './kycGemini.ts'
import { classifyGeminiResponse, resolveKycProviders } from './kycProviders.ts'

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'
export const GEMINI_TIMEOUT_MS = 45_000
/** Google's JSON error bodies are small; anything bigger is not read. */
const MAX_ERROR_BODY_CHARS = 16 * 1024

export interface IdentityCheckDeps {
    env: (k: string) => string | undefined
    fetch: (url: string, init: RequestInit) => Promise<Response>
    log?: (...args: unknown[]) => void
    logError?: (...args: unknown[]) => void
    timeoutMs?: number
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

    let status = 0
    let body: unknown = null
    let extraction: KycExtraction | null = null
    const controller = new AbortController()
    // one timer covers the request and reading the body
    const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? GEMINI_TIMEOUT_MS)
    try {
        const res = await deps.fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
                body: JSON.stringify(buildGeminiRequest(prompt, req.images())),
                signal: controller.signal,
            },
        )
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

    const providerOutcome = classifyGeminiResponse(status, body)
    if (providerOutcome !== 'ok') logError('kyc-verify: gemini http', status, providerOutcome)
    return { provider: 'gemini', providerOutcome, extraction, httpStatus: status }
}
