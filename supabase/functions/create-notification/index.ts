import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getAuthenticatedUser, isAdminUser } from '../_shared/auth.ts'
import { handleCorsPreflightRequest, jsonResponse } from '../_shared/cors.ts'
import { serverKey } from '../_shared/serverKey.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = serverKey((k) => Deno.env.get(k))

const MAX_TITLE_LENGTH = 140
const MAX_MESSAGE_LENGTH = 500
const ALLOWED_TYPES = new Set([
  'application_submitted',
  'new_application',
  'application_status_change',
  'account_status',
  'registration_received',
])
const ALLOWED_ACCOUNT_STATUSES = new Set(['approved', 'verified', 'rejected'])
/** Retryable: the caller may try again once the email address is confirmed. */
const EMAIL_UNCONFIRMED = 'Email not confirmed'
const ALLOWED_APPLICATION_STATUSES = new Set(['pending', 'shortlisted', 'hired', 'rejected'])
type SupabaseClient = any

const cleanText = (value: unknown, maxLength: number) =>
  String(value || '').replace(/\s+/g, ' ').trim().slice(0, maxLength)

const cleanData = (data: unknown) => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
  return Object.fromEntries(
    Object.entries(data as Record<string, unknown>).filter(([key]) => /^[a-zA-Z0-9_]+$/.test(key)),
  )
}

const requireUuidish = (value: unknown, field: string) => {
  const text = cleanText(value, 80)
  if (!/^[0-9a-fA-F-]{32,36}$/.test(text)) throw new Error(`Invalid ${field}`)
  return text
}

const getJob = async (supabase: SupabaseClient, jobId: string) => {
  const { data, error } = await supabase
    .from('job_postings')
    .select('id, employer_id, title')
    .eq('id', jobId)
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Job not found')
  return data
}

const getApplication = async (
  supabase: SupabaseClient,
  filters: { applicationId?: string; jobId?: string; userId?: string },
) => {
  let query = supabase
    .from('applications')
    .select('id, job_id, user_id, status, applicant_name')

  if (filters.applicationId) query = query.eq('id', filters.applicationId)
  if (filters.jobId) query = query.eq('job_id', filters.jobId)
  if (filters.userId) query = query.eq('user_id', filters.userId)

  const { data, error } = await query.maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Application not found')
  return data
}

const validateNotification = async (
  supabase: SupabaseClient,
  actorId: string,
  recipientId: string,
  type: string,
  data: Record<string, unknown>,
): Promise<{ dedupeKey?: string; data?: Record<string, unknown> }> => {
  if (!ALLOWED_TYPES.has(type)) throw new Error('Unsupported notification type')

  // The notifications webhook emails application and registration rows, so
  // everything an email shows is set here from the database (never from the
  // client), and each row carries a dedupe_key: the partial unique index of
  // migration 202612100006 lets each one exist only once per recipient.
  if (type === 'application_submitted') {
    if (recipientId !== actorId) throw new Error('Forbidden')
    const jobId = requireUuidish(data.job_id, 'job_id')
    const applicationId = data.application_id ? requireUuidish(data.application_id, 'application_id') : undefined
    const application = await getApplication(supabase, { applicationId, jobId, userId: actorId })
    if (application.job_id !== jobId) throw new Error('Forbidden')
    const job = await getJob(supabase, jobId)
    return {
      dedupeKey: `application:${application.id}`,
      data: { ...data, application_id: application.id, job_title: job.title },
    }
  }

  if (type === 'new_application') {
    const jobId = requireUuidish(data.job_id, 'job_id')
    const job = await getJob(supabase, jobId)
    if (job.employer_id !== recipientId) throw new Error('Forbidden')
    const applicationId = data.application_id ? requireUuidish(data.application_id, 'application_id') : undefined
    const application = await getApplication(supabase, { applicationId, jobId, userId: actorId })
    return {
      dedupeKey: `application:${application.id}`,
      data: {
        ...data,
        application_id: application.id,
        job_title: job.title,
        applicant_name: await applicantName(supabase, application),
      },
    }
  }

  // Registration confirmation: only to oneself, only once the registration
  // is complete, once per account (unique index; a repeat is skipped).
  if (type === 'registration_received') {
    if (recipientId !== actorId) throw new Error('Forbidden')
    const { data: user, error } = await supabase
      .from('users')
      .select('registration_complete')
      .eq('id', actorId)
      .maybeSingle()
    if (error) throw error
    if (!user?.registration_complete) throw new Error('Forbidden')
    // No email to an unproven address, and no row either: the unique index
    // would otherwise block this account's confirmation email for good.
    const { data: authData, error: authError } = await supabase.auth.admin.getUserById(actorId)
    if (authError) throw authError
    if (!authData?.user?.email_confirmed_at) throw new Error(EMAIL_UNCONFIRMED)
    return { dedupeKey: 'registration', data: {} }
  }

  if (type === 'application_status_change') {
    const applicationId = requireUuidish(data.application_id, 'application_id')
    const application = await getApplication(supabase, { applicationId })
    if (application.user_id !== recipientId) throw new Error('Forbidden')
    const job = await getJob(supabase, application.job_id)
    const actorIsAdmin = await isAdminUser(supabase, actorId)
    if (job.employer_id !== actorId && !actorIsAdmin) throw new Error('Forbidden')
    // the status the application really has now, not the client's claim
    const status = cleanText(application.status, 40)
    if (!ALLOWED_APPLICATION_STATUSES.has(status) || cleanText(data.status, 40) !== status) {
      throw new Error('Invalid application status')
    }
    return {
      // one email per application and status
      dedupeKey: `application:${application.id}:${status}`,
      data: {
        ...data,
        application_id: application.id,
        status,
        job_title: job.title,
        employer_name: await employerName(supabase, job.employer_id),
      },
    }
  }

  // Admin only; not emailed (no template), so no dedupe.
  if (type === 'account_status') {
    const actorIsAdmin = await isAdminUser(supabase, actorId)
    const status = cleanText(data.status, 40)
    if (!actorIsAdmin) throw new Error('Forbidden')
    if (!ALLOWED_ACCOUNT_STATUSES.has(status)) throw new Error('Invalid account status')
  }
  return {}
}

// Company name, else the employer's own name, from the database.
const employerName = async (supabase: SupabaseClient, employerId: string) => {
  const { data: profile } = await supabase
    .from('employer_profiles')
    .select('company_name')
    .eq('id', employerId)
    .maybeSingle()
  const company = cleanText(profile?.company_name, 200)
  if (company) return company
  const { data: user } = await supabase.from('users').select('name').eq('id', employerId).maybeSingle()
  return cleanText(user?.name, 200) || 'The employer'
}

// applications.applicant_name is set by a trigger from the jobseeker's profile;
// fall back to the profile / users name, never to client text.
const applicantName = async (
  supabase: SupabaseClient,
  application: { user_id: string; applicant_name?: string | null },
) => {
  const stored = cleanText(application.applicant_name, 200)
  if (stored) return stored
  const { data: user } = await supabase
    .from('users')
    .select('name, first_name, surname')
    .eq('id', application.user_id)
    .maybeSingle()
  const personal = [user?.first_name, user?.surname].map((p) => cleanText(p, 100)).filter(Boolean).join(' ')
  return cleanText(user?.name, 200) || personal || 'A jobseeker'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleCorsPreflightRequest()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, { status: 405 })

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    const actor = await getAuthenticatedUser(supabase, req)
    const body = await req.json()
    const recipientId = requireUuidish(body.userId, 'userId')
    const type = cleanText(body.type, 80)
    const title = cleanText(body.title, MAX_TITLE_LENGTH)
    const message = cleanText(body.message, MAX_MESSAGE_LENGTH)
    const data = cleanData(body.data)

    if (!title || !message) {
      return jsonResponse({ error: 'Missing title or message' }, { status: 400 })
    }

    const checked = await validateNotification(supabase, actor.id, recipientId, type, data)

    const { data: inserted, error } = await supabase
      .from('notifications')
      .insert({
        user_id: recipientId,
        type,
        title,
        message,
        data: checked.data ?? data,
        dedupe_key: checked.dedupeKey ?? null,
      })
      .select('id')
      .single()

    // Already sent once (unique dedupe index): not an error for the caller.
    if (error?.code === '23505' && checked.dedupeKey) {
      return jsonResponse({ success: true, skipped: true })
    }
    if (error) throw error
    return jsonResponse({ success: true, id: inserted.id })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to create notification'
    if (message === EMAIL_UNCONFIRMED) {
      return jsonResponse({ error: message, retryable: true }, { status: 409 })
    }
    const status = message === 'Forbidden' ? 403 : message.includes('Invalid') || message.includes('Missing') ? 400 : 401
    return jsonResponse({ error: message }, { status })
  }
})
