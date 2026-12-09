// send-notification-email: who may call it, who receives the email, and what
// it says. Pure: env, database reads and the mail sender are injected, so
// Vitest can drive it without Deno, network or a database.
//
// Callers (anything else gets 401/403):
//  1. The notifications webhook (trigger notifications_email_webhook, migration
//     202612100005): header x-webhook-secret must equal NOTIFICATION_WEBHOOK_SECRET
//     (constant time; unset or short env = nobody passes). The body only names
//     the notification row; the row is re-read by id and the recipient is the
//     row's user_id, so a payload can never pick the recipient or the text.
//  2. Other Edge Functions with the service role key (kyc-verify):
//     Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>, compared in constant
//     time. Body { type: 'template', templateType, userId, data }; the recipient
//     is users.email of userId, never an address from the body.
// End-user JWTs, the anon key and calls without credentials are refused.

import { kycEmailTemplateFor } from './kycNotificationEmail.ts'

export type EnvGetter = (key: string) => string | undefined
export type HeaderGetter = (name: string) => string | null

/** Shorter configured secrets are treated as not configured (fail closed). */
export const MIN_WEBHOOK_SECRET_LENGTH = 32

export type Caller = 'webhook' | 'service'

export type AuthResult =
  | { ok: true; caller: Caller }
  | { ok: false; status: 401 | 403; error: string }

export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const x = enc.encode(a)
  const y = enc.encode(b)
  let diff = x.length ^ y.length
  const len = Math.max(x.length, y.length)
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

export function authorizeCaller(header: HeaderGetter, env: EnvGetter): AuthResult {
  const webhookSecret = header('x-webhook-secret')
  if (webhookSecret !== null) {
    const expected = env('NOTIFICATION_WEBHOOK_SECRET') ?? ''
    if (expected.length < MIN_WEBHOOK_SECRET_LENGTH) {
      return { ok: false, status: 401, error: 'Webhook not configured' }
    }
    if (!timingSafeEqual(webhookSecret, expected)) {
      return { ok: false, status: 401, error: 'Unauthorized' }
    }
    return { ok: true, caller: 'webhook' }
  }

  const auth = header('authorization') ?? ''
  const token = /^Bearer\s+/i.test(auth) ? auth.replace(/^Bearer\s+/i, '').trim() : ''
  if (!token) return { ok: false, status: 401, error: 'Unauthorized' }
  const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (serviceKey && timingSafeEqual(token, serviceKey)) {
    return { ok: true, caller: 'service' }
  }
  // An end-user JWT, the anon key or anything else that is not the service key
  return { ok: false, status: 403, error: 'Forbidden' }
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export const escapeHtml = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

type Data = Record<string, unknown>
export interface RenderedEmail { subject: string; html: string }

const text = (data: Data, key: string, fallback = '') => escapeHtml(data[key] ?? fallback)

const wrap = (content: string) => `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="text-align: center; margin-bottom: 30px;">
    <h1 style="color: #4F46E5; margin: 0;">PESO Connect</h1>
    <p style="color: #6B7280; margin: 5px 0 0 0;">San Carlos City</p>
  </div>
  <div style="background: #F9FAFB; border-radius: 12px; padding: 24px; border: 1px solid #E5E7EB;">
    ${content}
  </div>
  <p style="color: #9CA3AF; font-size: 12px; text-align: center; margin-top: 30px;">
    PESO Connect - San Carlos City Public Employment Service Office
  </p>
</div>`

const rejectionBlock = (reason: unknown) => {
  const escaped = escapeHtml(reason)
  if (!escaped) return ''
  return `
    <h3>Reason:</h3>
    <p style="background-color: #FEF3C7; padding: 10px; border-left: 4px solid #F59E0B; border-radius: 5px;">
      ${escaped}
    </p>`
}

const template = (subject: string, content: string): RenderedEmail => ({ subject, html: wrap(content) })

type TemplateFn = (data: Data, appUrl: string) => RenderedEmail | null

export const DIRECT_TEMPLATES: Record<string, TemplateFn> = {
  JOBSEEKER_REGISTRATION: (data) => template('Welcome to PESO Connect - Registration Received', `
      <h2 style="color: #111827; margin-top: 0;">Welcome to PESO Connect!</h2>
      <p>Dear ${text(data, 'full_name', 'Jobseeker')},</p>
      <p>Thank you for registering with PESO Connect San Carlos City.</p>
      <p>Your jobseeker account has been created and is currently <strong>pending verification</strong> by our PESO personnel.</p>
      <p>This process typically takes 1-3 business days.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  JOBSEEKER_VERIFIED: (data) => template('Your PESO Connect Account Has Been Verified!', `
      <h2 style="color: #111827; margin-top: 0;">Congratulations! Your Account is Verified</h2>
      <p>Dear ${text(data, 'full_name', 'Jobseeker')},</p>
      <p>Your PESO Connect account has been <strong>verified and activated</strong>.</p>
      <p>You can now browse job listings, apply, and track your applications.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  JOBSEEKER_REJECTED: (data) => template('PESO Connect Registration Update', `
      <h2 style="color: #111827; margin-top: 0;">Registration Status Update</h2>
      <p>Dear ${text(data, 'full_name', 'Jobseeker')},</p>
      <p>Unfortunately, we were unable to approve your account at this time.</p>
      ${rejectionBlock(data.rejection_reason)}
      <p>Please contact PESO San Carlos City for more information.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  EMPLOYER_REGISTRATION: (data) => template('PESO Connect - Employer Registration Received', `
      <h2 style="color: #111827; margin-top: 0;">Welcome to PESO Connect</h2>
      <p>Dear ${text(data, 'representative_name', 'Employer')},</p>
      <p>Thank you for registering <strong>${text(data, 'company_name', 'your company')}</strong> with PESO Connect.</p>
      <p>Your employer account is currently <strong>pending verification</strong>.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  EMPLOYER_APPROVED: (data) => template('Your PESO Connect Employer Account is Approved!', `
      <h2 style="color: #111827; margin-top: 0;">Employer Account Approved!</h2>
      <p>Dear ${text(data, 'representative_name', 'Employer')},</p>
      <p>Your employer account for <strong>${text(data, 'company_name', 'your company')}</strong> has been approved.</p>
      <p>You can now post job openings and review applications.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  EMPLOYER_REJECTED: (data) => template('PESO Connect Employer Registration Update', `
      <h2 style="color: #111827; margin-top: 0;">Registration Status Update</h2>
      <p>Dear ${text(data, 'representative_name', 'Employer')},</p>
      <p>We were unable to approve the registration for <strong>${text(data, 'company_name', 'your company')}</strong>.</p>
      ${rejectionBlock(data.rejection_reason)}
      <p>Please contact PESO San Carlos City for clarification.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  KYC_APPROVED: (data, appUrl) => template('Your PESO Connect Identity is Verified', `
      <h2 style="color: #111827; margin-top: 0;">Identity Verified</h2>
      <p>Dear ${text(data, 'full_name', 'User')},</p>
      <p>Your identity has been <strong>verified</strong>. Your PESO Connect account now has full access.</p>
      <p><a href="${appUrl}/">Go to PESO Connect</a></p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  KYC_REJECTED: (data, appUrl) => template('PESO Connect Identity Verification Update', `
      <h2 style="color: #111827; margin-top: 0;">Identity Verification Unsuccessful</h2>
      <p>Dear ${text(data, 'full_name', 'User')},</p>
      <p>We could not verify your identity from the photos you submitted.</p>
      ${rejectionBlock(data.user_message)}
      <p>You can try again from the <a href="${appUrl}/verify-identity">identity verification page</a>.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  KYC_UNDER_REVIEW: (data) => template('PESO Connect Identity Verification Under Review', `
      <h2 style="color: #111827; margin-top: 0;">Identity Verification Under Review</h2>
      <p>Dear ${text(data, 'full_name', 'User')},</p>
      <p>Your documents need a quick manual review by PESO staff. We will notify you once it is done.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  APPLICATION_RECEIVED: (data) => template(`Application Submitted - ${escapeHtml(data.job_title)}`, `
      <h2 style="color: #111827; margin-top: 0;">Application Submitted!</h2>
      <p>Dear ${text(data, 'applicant_name', 'Applicant')},</p>
      <p>Your application for <strong>${text(data, 'job_title', 'this job')}</strong> has been submitted successfully.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  NEW_APPLICANT: (data) => template(`New Application - ${escapeHtml(data.job_title)}`, `
      <h2 style="color: #111827; margin-top: 0;">New Application Received</h2>
      <p>Dear ${text(data, 'employer_name', 'Employer')},</p>
      <p><strong>${text(data, 'applicant_name', 'A jobseeker')}</strong> has applied for <strong>${text(data, 'job_title', 'your job posting')}</strong>.</p>
      <p>Log in to PESO Connect to review the application.</p>
      <p>Best regards,<br>PESO Connect Team</p>`),
  APPLICATION_STATUS: (data) => {
    const status = String(data.status || '')
    const jobTitle = escapeHtml(data.job_title)
    const subjects: Record<string, string> = {
      shortlisted: `You've been shortlisted - ${jobTitle}`,
      hired: `Congratulations! You've been hired - ${jobTitle}`,
      rejected: `Application Update - ${jobTitle}`,
    }
    if (!subjects[status]) return null
    const statusCopy: Record<string, string> = {
      shortlisted: `${text(data, 'employer_name', 'The employer')} has shortlisted your application for <strong>${text(data, 'job_title', 'this job')}</strong>.`,
      hired: `${text(data, 'employer_name', 'The employer')} has accepted your application for <strong>${text(data, 'job_title', 'this job')}</strong>.`,
      rejected: `Unfortunately, your application for <strong>${text(data, 'job_title', 'this job')}</strong> was not selected at this time.`,
    }
    return template(subjects[status], `
        <h2 style="color: #111827; margin-top: 0;">Application Status Update</h2>
        <p>Dear ${text(data, 'applicant_name', 'Applicant')},</p>
        <p>${statusCopy[status]}</p>
        <p>Best regards,<br>PESO Connect Team</p>`)
  },
}

// ---------------------------------------------------------------------------
// Request handling
// ---------------------------------------------------------------------------

/** The recipient as read from the database (users + role profile). */
export interface Recipient {
  email: string | null
  name?: string | null
  role?: string | null
  subtype?: string | null
  notification_preferences?: Record<string, unknown> | null
  company_name?: string | null
  representative_name?: string | null
}

/** A notifications row as read from the database. */
export interface StoredNotification {
  id: string
  user_id: string
  type: string
  title: string | null
  message: string | null
  data: Data | null
}

export interface SendResult { ok: boolean; status: number; id?: string; error?: unknown }

export interface NotificationEmailDeps {
  env: EnvGetter
  getNotification: (id: string) => Promise<StoredNotification | null>
  getRecipient: (userId: string) => Promise<Recipient | null>
  sendEmail: (to: string, subject: string, html: string) => Promise<SendResult>
}

export interface HandlerResult { status: number; body: Record<string, unknown> }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isObject = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v)

/** Notification types that count as "application updates" in the user's preferences. */
const APPLICATION_TYPES = new Set(['application_status_change', 'application_submitted', 'new_application'])

const displayName = (r: Recipient) => String(r.name ?? '').trim() || undefined

/** What the webhook emails for a stored notification row; null = nothing. */
export function renderNotificationEmail(
  row: StoredNotification,
  recipient: Recipient,
  appUrl: string,
): RenderedEmail | null {
  const data = isObject(row.data) ? row.data : {}
  switch (row.type) {
    case 'application_status_change':
      return template(escapeHtml(row.title), `
    <h2 style="color: #111827; margin-top: 0;">${escapeHtml(row.title)}</h2>
    <p style="color: #374151; line-height: 1.6;">${escapeHtml(row.message)}</p>
    ${data.job_title ? `<p style="color: #6B7280; font-size: 14px;"><strong>Position:</strong> ${escapeHtml(data.job_title)}</p>` : ''}
    ${data.employer_name ? `<p style="color: #6B7280; font-size: 14px;"><strong>Company:</strong> ${escapeHtml(data.employer_name)}</p>` : ''}
    <p><a href="${appUrl}/my-applications">View My Applications</a></p>`)
    case 'application_submitted':
      return DIRECT_TEMPLATES.APPLICATION_RECEIVED({
        applicant_name: displayName(recipient),
        job_title: data.job_title,
      }, appUrl)
    case 'new_application':
      return DIRECT_TEMPLATES.NEW_APPLICANT({
        employer_name: String(recipient.representative_name ?? '').trim() || displayName(recipient),
        applicant_name: data.applicant_name,
        job_title: data.job_title,
      }, appUrl)
    case 'registration_received':
      if (recipient.role === 'employer') {
        return DIRECT_TEMPLATES.EMPLOYER_REGISTRATION({
          representative_name: String(recipient.representative_name ?? '').trim() || displayName(recipient),
          company_name: String(recipient.company_name ?? '').trim() || undefined,
        }, appUrl)
      }
      if (recipient.role === 'user' && recipient.subtype === 'jobseeker') {
        return DIRECT_TEMPLATES.JOBSEEKER_REGISTRATION({ full_name: displayName(recipient) }, appUrl)
      }
      return null
    case 'kyc_status': {
      const kycTemplate = kycEmailTemplateFor(row)
      if (!kycTemplate) return null
      return DIRECT_TEMPLATES[kycTemplate]({
        full_name: displayName(recipient),
        user_message: row.message,
      }, appUrl)
    }
    default:
      return null
  }
}

const emailAllowed = (recipient: Recipient, notificationType: string | null) => {
  const prefs = isObject(recipient.notification_preferences) ? recipient.notification_preferences : {}
  if (prefs.email_notifications === false) return false
  if (notificationType && APPLICATION_TYPES.has(notificationType) && prefs.application_updates === false) return false
  return true
}

const deliver = async (deps: NotificationEmailDeps, to: string, email: RenderedEmail): Promise<HandlerResult> => {
  const res = await deps.sendEmail(to, email.subject, email.html)
  if (!res.ok) return { status: res.status || 502, body: { error: 'Email provider error' } }
  return { status: 200, body: { success: true, id: res.id } }
}

export async function handleNotificationEmail(
  header: HeaderGetter,
  body: unknown,
  deps: NotificationEmailDeps,
): Promise<HandlerResult> {
  const auth = authorizeCaller(header, deps.env)
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } }
  const appUrl = deps.env('APP_URL') || 'https://pesoconnect.com'
  const payload = isObject(body) ? body : {}

  if (auth.caller === 'webhook') {
    // Only the row id is taken from the payload; everything else is re-read.
    const record = isObject(payload.record) ? payload.record : {}
    const id = String(record.id ?? '')
    if (!UUID_RE.test(id)) return { status: 400, body: { error: 'Invalid payload' } }
    const row = await deps.getNotification(id)
    if (!row) return { status: 200, body: { skipped: true, reason: 'not_found' } }
    const recipient = await deps.getRecipient(row.user_id)
    const to = String(recipient?.email ?? '').trim()
    if (!recipient || !to) return { status: 200, body: { skipped: true, reason: 'no_recipient' } }
    if (!emailAllowed(recipient, row.type)) {
      return { status: 200, body: { skipped: true, reason: 'notifications_disabled' } }
    }
    const email = renderNotificationEmail(row, recipient, appUrl)
    if (!email) return { status: 200, body: { skipped: true, reason: 'no_template' } }
    return deliver(deps, to, email)
  }

  // Service role: a named template for a user id. Never a raw address.
  if (payload.type !== 'template') return { status: 400, body: { error: 'Unsupported request' } }
  const templateFn = DIRECT_TEMPLATES[String(payload.templateType ?? '')]
  const userId = String(payload.userId ?? '')
  if (!templateFn || !UUID_RE.test(userId)) return { status: 400, body: { error: 'Invalid email template' } }
  const recipient = await deps.getRecipient(userId)
  const to = String(recipient?.email ?? '').trim()
  if (!recipient || !to) return { status: 200, body: { skipped: true, reason: 'no_recipient' } }
  if (!emailAllowed(recipient, null)) {
    return { status: 200, body: { skipped: true, reason: 'notifications_disabled' } }
  }
  const data: Data = { ...(isObject(payload.data) ? payload.data : {}) }
  delete data.email
  delete data.to
  if (data.full_name === undefined || data.full_name === '') data.full_name = displayName(recipient)
  const email = templateFn(data, appUrl)
  if (!email) return { status: 400, body: { error: 'Invalid email template' } }
  return deliver(deps, to, email)
}
