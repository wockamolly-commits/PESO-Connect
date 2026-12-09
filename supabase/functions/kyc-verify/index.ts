// kyc-verify: checks one KYC submission (ID front/back, selfie, employer business
// document) with the configured identity provider (Gemini, or manual staff review)
// and applies the outcome.
//
// POST { submission_id } with the user's JWT -> 200 { status, reason_code, user_message }
//
// Order: auth -> load + ownership -> claim (awaiting_upload -> processing, once)
// -> uploads present and inside the challenge window -> profile names -> history
// -> QR decode -> identity provider -> decideKyc -> kyc_apply_decision -> email.
// Every path after a successful claim ends in exactly one kyc_apply_decision.
// Never logged: image bytes, base64, QR payloads, extracted fields (id_number).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getAuthenticatedUser } from '../_shared/auth.ts'
import { handleCorsPreflightRequest, jsonResponse } from '../_shared/cors.ts'
import {
  BUSINESS_DOC_TYPES,
  decideKyc,
  ID_TYPES,
  normalizePersonName,
  type KycCheck,
  type KycDecision,
  type KycDecisionInput,
  type KycExtraction,
  type KycProfile,
  type ProviderOutcome,
} from '../_shared/kycDecision.ts'
import { buildGeminiRequest, buildKycPrompt, parseKycResponse } from '../_shared/kycGemini.ts'
import { classifyGeminiStatus, resolveKycProviders, verifyBusinessRegistry } from '../_shared/kycProviders.ts'
import { decodeQrPayloads } from './qr.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-3.8-flash'
const GEMINI_TIMEOUT_MS = 45_000
const EMAIL_TIMEOUT_MS = 10_000
const BUCKET = 'kyc-documents'
const MAX_FILE_BYTES = 8 * 1024 * 1024
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FILE_RE = /^(id_front|id_back|selfie|business_doc)\.(jpe?g|png|pdf)$/i

const MSG_LATE = 'Some photos are missing or were taken too late. Start again.'
const MSG_BAD_FILE = 'One of your files is not a supported photo or document. Start again.'
const MSG_REVIEW = 'Your documents need a quick manual review. We will notify you once it is done.'

type Kind = 'id_front' | 'id_back' | 'selfie' | 'business_doc'
type Mime = 'image/jpeg' | 'image/png' | 'application/pdf'
interface Upload { kind: Kind; path: string; mime: Mime; bytes: Uint8Array }

interface SubmissionRow {
  id: string
  user_id: string
  role: string
  id_type: string
  business_doc_type: string | null
  pose_challenge: string
  challenge_expires_at: string
  status: string
  reason_code: string | null
  user_message: string | null
}

const decision = (
  outcome: KycDecision['outcome'],
  reasonCode: KycDecision['reasonCode'],
  userMessage: string,
  checks: Record<string, KycCheck>,
): KycDecision => ({ outcome, reasonCode, userMessage, checks })

/** Today's date in Asia/Manila as YYYY-MM-DD. */
function manilaToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
}

/** Content type from the file's leading bytes; the stored metadata is not trusted. */
function sniffMime(b: Uint8Array): Mime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png'
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) {
    return 'application/pdf'
  }
  return null
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

/**
 * "Juan P. Dela Cruz" -> first "Juan Dela", last "Cruz", middle "p". Lone initials
 * become the middle initial; every other token must appear on the ID (namesMatch
 * requires all first and last tokens), so the split point does not matter.
 */
function splitRepresentativeName(full: string): { firstName: string; middleName?: string; lastName: string } {
  const tokens = normalizePersonName(full).split(' ').filter(Boolean)
  const initials = tokens.filter((t) => t.length === 1)
  const rest = tokens.filter((t) => t.length > 1)
  if (rest.length < 2) return { firstName: rest.join(' '), lastName: '' }
  return {
    firstName: rest.slice(0, -1).join(' '),
    lastName: rest[rest.length - 1],
    middleName: initials.length === 1 ? initials[0] : undefined,
  }
}

/** POST JSON under one abort timer that also covers reading the body. */
async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => {})
      return { status: res.status, body: null }
    }
    return { status: 200, body: await res.json() }
  } finally {
    clearTimeout(timer)
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleCorsPreflightRequest()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, { status: 405 })

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

  // verify_jwt alone accepts the public anon key, so resolve a real user.
  let user
  try {
    user = await getAuthenticatedUser(supabase, req)
  } catch {
    return jsonResponse({ error: 'Sign in to verify your identity.' }, { status: 401 })
  }

  let submissionId = ''
  try {
    const body = await req.json()
    submissionId = String(body?.submission_id ?? '').trim()
  } catch {
    return jsonResponse({ error: 'Invalid request body' }, { status: 400 })
  }
  if (!UUID_RE.test(submissionId)) return jsonResponse({ error: 'Invalid submission_id' }, { status: 400 })

  const SUB_COLUMNS =
    'id, user_id, role, id_type, business_doc_type, pose_challenge, challenge_expires_at, status, reason_code, user_message'
  const { data: subData, error: loadError } = await supabase
    .from('kyc_submissions')
    .select(SUB_COLUMNS)
    .eq('id', submissionId)
    .maybeSingle()
  if (loadError) return jsonResponse({ error: 'Could not load submission' }, { status: 500 })
  if (!subData) return jsonResponse({ error: 'Submission not found' }, { status: 404 })
  const sub = subData as SubmissionRow
  if (sub.user_id !== user.id) return jsonResponse({ error: 'Forbidden' }, { status: 403 })

  // The current user-facing state of the row, read with the service role (R2).
  const currentState = async () => {
    const { data, error } = await supabase
      .from('kyc_submissions')
      .select('status, reason_code, user_message')
      .eq('id', submissionId)
      .maybeSingle()
    if (error || !data) return jsonResponse({ error: 'Could not load submission' }, { status: 500 })
    return jsonResponse({ status: data.status, reason_code: data.reason_code, user_message: data.user_message })
  }

  // Claim: only one request ever checks a submission. Anything else gets the stored state.
  const { data: claimed, error: claimError } = await supabase.rpc('kyc_claim_submission', {
    p_submission_id: submissionId,
  })
  if (claimError) {
    console.error('kyc-verify: claim failed', claimError.code ?? '')
    return jsonResponse({ error: 'Could not start the check' }, { status: 500 })
  }
  if (claimed !== true) return await currentState()

  // ---- claimed: from here every path ends in one kyc_apply_decision ----
  let applied = false
  const finish = async (d: KycDecision, extraction: KycExtraction | null): Promise<Response> => {
    if (applied) throw new Error('kyc-verify: decision already applied')
    applied = true
    const params = {
      p_submission_id: submissionId,
      p_outcome: d.outcome,
      p_reason_code: d.reasonCode,
      p_user_message: d.userMessage,
      p_extracted: extraction,
      p_checks: d.checks,
      p_id_expires_on: d.outcome === 'approved' ? extraction?.expiry_date ?? null : null,
      p_decided_by: null,
    }
    let applyError: { code?: string; message?: string } | null = null
    for (let attempt = 1; attempt <= 2; attempt++) {
      const { error } = await supabase.rpc('kyc_apply_decision', params)
      applyError = error
      if (!error) break
      // already decided (not processing any more): a retry cannot help
      if (String(error.message ?? '').includes('kyc_not_processing')) break
    }
    if (applyError) {
      console.error('kyc-verify: apply failed', submissionId, applyError.code ?? '')
      return await currentState()
    }
    console.log('kyc-verify: decided', submissionId, d.outcome, d.reasonCode)
    await sendEmail(d)
    return jsonResponse({ status: d.outcome, reason_code: d.reasonCode, user_message: d.userMessage })
  }

  // Name for the email greeting, filled in once the profile is read.
  let greetingName = ''
  const sendEmail = async (d: KycDecision) => {
    const templateType = d.outcome === 'approved'
      ? 'KYC_APPROVED'
      : d.outcome === 'rejected'
      ? 'KYC_REJECTED'
      : d.outcome === 'needs_review'
      ? 'KYC_UNDER_REVIEW'
      : null
    if (!templateType) return
    try {
      const { data: u } = await supabase
        .from('users')
        .select('email, name, notification_preferences')
        .eq('id', user.id)
        .maybeSingle()
      const email = String(u?.email ?? user.email ?? '').trim()
      if (!email) return
      if (u?.notification_preferences?.email_notifications === false) return
      const res = await postJson(
        `${SUPABASE_URL}/functions/v1/send-notification-email`,
        { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, apikey: SUPABASE_SERVICE_ROLE_KEY },
        {
          type: 'template',
          templateType,
          data: {
            email,
            full_name: greetingName || String(u?.name ?? '').trim() || undefined,
            user_message: d.userMessage,
          },
        },
        EMAIL_TIMEOUT_MS,
      )
      if (res.status !== 200) console.error('kyc-verify: email not sent', res.status)
    } catch {
      console.error('kyc-verify: email failed')
    }
  }

  let consecutiveErrors = 0
  try {
    // 1. Only server-controlled, validated values reach the prompt.
    const role = sub.role
    const isEmployer = role === 'employer'
    const typesOk = (role === 'jobseeker' || isEmployer) &&
      (ID_TYPES as readonly string[]).includes(sub.id_type) &&
      (isEmployer
        ? (BUSINESS_DOC_TYPES as readonly string[]).includes(sub.business_doc_type ?? '')
        : sub.business_doc_type == null) &&
      typeof sub.pose_challenge === 'string' && sub.pose_challenge.trim().length > 0
    if (!typesOk) {
      return await finish(
        decision('needs_review', 'low_confidence', MSG_REVIEW, {
          submission: { pass: false, detail: 'invalid role, id type, document type or pose' },
        }),
        null,
      )
    }

    // 2. Challenge window and uploads.
    const expiresAt = Date.parse(sub.challenge_expires_at)
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
      return await finish(
        decision('rejected', 'unreadable', MSG_LATE, { challenge: { pass: false, detail: 'expired' } }),
        null,
      )
    }

    const folder = `${user.id}/${submissionId}`
    const { data: objects, error: listError } = await supabase.storage
      .from(BUCKET)
      .list(folder, { limit: 100, sortBy: { column: 'name', order: 'asc' } })
    if (listError || !Array.isArray(objects)) throw new Error('storage list failed')

    const required: Kind[] = isEmployer
      ? ['id_front', 'id_back', 'selfie', 'business_doc']
      : ['id_front', 'id_back', 'selfie']
    const found = new Map<Kind, string[]>()
    let late = false
    for (const o of objects) {
      // folders have no id; every real object must be inside the window
      if (!o || !o.id) continue
      const created = Date.parse(String(o.created_at ?? ''))
      if (!Number.isFinite(created) || created > expiresAt) late = true
      const m = FILE_RE.exec(String(o.name ?? ''))
      if (!m) continue
      const kind = m[1].toLowerCase() as Kind
      if (!required.includes(kind)) continue
      found.set(kind, [...(found.get(kind) ?? []), `${folder}/${o.name}`])
    }
    const missing = required.filter((k) => (found.get(k)?.length ?? 0) !== 1)
    if (late || missing.length > 0) {
      return await finish(
        decision('rejected', 'unreadable', MSG_LATE, {
          uploads: { pass: false, detail: late ? 'uploaded after the challenge expired' : `missing: ${missing.join(',')}` },
        }),
        null,
      )
    }

    const uploads: Upload[] = []
    for (const kind of required) {
      const path = found.get(kind)![0]
      const { data: blob, error: dlError } = await supabase.storage.from(BUCKET).download(path)
      if (dlError || !blob) throw new Error('storage download failed')
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const mime = sniffMime(bytes)
      const typeOk = mime !== null && (kind === 'business_doc' || mime !== 'application/pdf')
      if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES || !typeOk) {
        return await finish(
          decision('rejected', 'unreadable', MSG_BAD_FILE, { uploads: { pass: false, detail: `${kind}: unsupported file` } }),
          null,
        )
      }
      uploads.push({ kind, path, mime: mime!, bytes })
    }

    // 3. Profile names.
    let profile: KycProfile
    if (isEmployer) {
      const { data: ep, error } = await supabase
        .from('employer_profiles')
        .select('representative_name, company_name, business_reg_number')
        .eq('id', user.id)
        .maybeSingle()
      if (error) throw new Error('profile read failed')
      const rep = String(ep?.representative_name ?? '').trim()
      profile = {
        ...splitRepresentativeName(rep),
        companyName: String(ep?.company_name ?? '').trim(),
        businessRegNumber: String(ep?.business_reg_number ?? '').trim() || undefined,
      }
      greetingName = rep
    } else {
      const { data: jp, error } = await supabase
        .from('jobseeker_profiles')
        .select('first_name, middle_name, surname')
        .eq('id', user.id)
        .maybeSingle()
      if (error) throw new Error('profile read failed')
      profile = {
        firstName: String(jp?.first_name ?? '').trim(),
        middleName: String(jp?.middle_name ?? '').trim() || undefined,
        lastName: String(jp?.surname ?? '').trim(),
      }
      greetingName = [profile.firstName, profile.lastName].filter(Boolean).join(' ')
    }
    if (!profile.firstName || !profile.lastName || (isEmployer && !profile.companyName)) {
      return await finish(
        decision('needs_review', 'low_confidence', MSG_REVIEW, { profile: { pass: false, detail: 'profile name incomplete' } }),
        null,
      )
    }

    // 4. History (this submission excluded).
    const { data: history, error: historyError } = await supabase
      .from('kyc_submissions')
      .select('status, reason_code, decided_at, created_at')
      .eq('user_id', user.id)
      .neq('id', submissionId)
      .order('created_at', { ascending: false })
      .limit(50)
    if (historyError || !Array.isArray(history)) throw new Error('history read failed')
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000
    const recentFraudRejections = history.filter((h) =>
      h.status === 'rejected' && h.reason_code === 'identity_unconfirmed' &&
      Date.parse(String(h.decided_at ?? h.created_at)) > dayAgo
    ).length
    for (const h of history) {
      if (h.status === 'error' && h.reason_code !== 'challenge_expired') consecutiveErrors++
      else if (h.status === 'approved' || h.status === 'rejected' || h.status === 'needs_review') break
      // abandoned (challenge_expired), awaiting_upload, processing: neither an error nor a result
    }

    // 5. QR codes on the ID back and the business document.
    const qrPayloads: KycDecisionInput['qrPayloads'] = []
    for (const u of uploads) {
      if (u.kind !== 'id_back' && u.kind !== 'business_doc') continue
      const source = u.kind === 'id_back' ? 'id' : 'business_doc'
      for (const payload of await decodeQrPayloads(u.bytes, u.mime)) qrPayloads.push({ source, payload })
    }

    // 6. Identity check. KYC_IDENTITY_PROVIDER picks the provider; anything not
    // configured goes to staff review without any external call. Only status codes
    // and the classification are logged.
    let extraction: KycExtraction | null = null
    let providerOutcome: ProviderOutcome = 'ok'
    const providers = resolveKycProviders((k) => Deno.env.get(k))
    if (providers.identity === 'manual') {
      providerOutcome = 'not_configured'
      console.log('kyc-verify: manual review,', providers.notConfiguredReason)
    } else {
      const geminiKey = (Deno.env.get('GEMINI_API_KEY') ?? '').trim()
      const prompt = buildKycPrompt({
        role,
        idType: sub.id_type,
        businessDocType: isEmployer ? sub.business_doc_type : null,
        pose: sub.pose_challenge,
      })
      // fixed order: id_front, id_back, selfie[, business_doc] (required[] is in that order)
      const images = uploads.map((u) => ({ mime: u.mime, base64: toBase64(u.bytes) }))
      let status = 0
      try {
        const res = await postJson(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`,
          { 'x-goog-api-key': geminiKey },
          buildGeminiRequest(prompt, images),
          GEMINI_TIMEOUT_MS,
        )
        status = res.status
        if (status === 200) {
          // an unparseable 200 stays 'ok' with a null extraction (decideKyc's error rule)
          extraction = parseKycResponse(res.body)
          if (!extraction) console.error('kyc-verify: gemini response unparseable')
        }
      } catch (e) {
        console.error('kyc-verify: gemini request failed', e instanceof Error ? e.name : 'unknown')
      }
      providerOutcome = classifyGeminiStatus(status)
      if (providerOutcome !== 'ok') console.error('kyc-verify: gemini http', status, providerOutcome)
    }

    // 7. Decide and apply.
    const d = decideKyc({
      role: isEmployer ? 'employer' : 'jobseeker',
      idType: sub.id_type,
      businessDocType: isEmployer ? sub.business_doc_type ?? undefined : undefined,
      profile,
      extraction,
      qrPayloads,
      today: manilaToday(),
      recentFraudRejections,
      consecutiveErrors,
      providerOutcome,
      businessRegistry: verifyBusinessRegistry(),
    })
    // count only; payloads can hold ID numbers and are never stored or logged
    d.checks.qr_decoded = { pass: qrPayloads.length > 0, detail: `${qrPayloads.length} decoded` }
    return await finish(d, extraction)
  } catch (e) {
    console.error('kyc-verify: unexpected', submissionId, e instanceof Error ? e.message : 'unknown')
    if (applied) return await currentState()
    // same rule as a checker failure: error, or needs_review after a previous error
    const d = decideKyc({
      role: 'jobseeker',
      idType: '',
      profile: { firstName: '', lastName: '' },
      extraction: null,
      qrPayloads: [],
      today: manilaToday(),
      recentFraudRejections: 0,
      consecutiveErrors,
    })
    return await finish(d, null)
  }
})
