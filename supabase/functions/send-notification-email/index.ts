// Sends PESO Connect emails through Resend. Not callable from the browser.
//
// Accepted callers (see _shared/notificationEmail.ts):
//  - the notifications webhook trigger (migration 202612100005), header
//    x-webhook-secret = NOTIFICATION_WEBHOOK_SECRET;
//  - other Edge Functions with the service role key (kyc-verify).
// verify_jwt is false in supabase/config.toml because the webhook sends no JWT;
// the function authenticates every call itself and fails closed.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

import {
  handleNotificationEmail,
  type Recipient,
  type SendResult,
  type StoredNotification,
} from '../_shared/notificationEmail.ts'
import { serverKey } from '../_shared/serverKey.ts'

const env = (key: string) => Deno.env.get(key)
const RESEND_API_KEY = env('RESEND_API_KEY') ?? ''
const SUPABASE_URL = env('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = serverKey(env)
const FROM_EMAIL = env('FROM_EMAIL') || 'onboarding@resend.dev'

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const supabase = () =>
  createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

async function getNotification(id: string): Promise<StoredNotification | null> {
  const { data, error } = await supabase()
    .from('notifications')
    .select('id, user_id, type, title, message, data')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`notification lookup failed (${error.code ?? 'unknown'})`)
  return data as StoredNotification | null
}

// The address comes from auth.users (GoTrue admin API), never from
// public.users.email: that column is a mirror, and only auth.users holds the
// address the user proved they own.
async function getRecipient(userId: string): Promise<Recipient | null> {
  const db = supabase()
  const { data: authData, error: authError } = await db.auth.admin.getUserById(userId)
  if (authError && authError.status !== 404) {
    throw new Error(`auth user lookup failed (${authError.status ?? 'unknown'})`)
  }
  const authUser = authData?.user
  if (!authUser) return null
  const { data: user, error } = await db
    .from('users')
    .select('name, first_name, surname, role, subtype, notification_preferences')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new Error(`user lookup failed (${error.code ?? 'unknown'})`)
  if (!user) return null
  const personal = [user.first_name, user.surname].map((p) => String(p ?? '').trim()).filter(Boolean).join(' ')
  const recipient: Recipient = {
    email: authUser.email ?? null,
    email_confirmed: Boolean(authUser.email_confirmed_at),
    name: String(user.name ?? '').trim() || personal || null,
    role: user.role,
    subtype: user.subtype,
    notification_preferences: user.notification_preferences,
  }
  if (user.role === 'employer') {
    const { data: profile } = await db
      .from('employer_profiles')
      .select('company_name, representative_name')
      .eq('id', userId)
      .maybeSingle()
    recipient.company_name = profile?.company_name ?? null
    recipient.representative_name = profile?.representative_name ?? null
  }
  return recipient
}

async function sendEmail(to: string, subject: string, html: string): Promise<SendResult> {
  if (!RESEND_API_KEY) {
    console.error('send-notification-email: RESEND_API_KEY is not set')
    return { ok: false, status: 500 }
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: FROM_EMAIL, to: [to], subject, html }),
  })
  const result = await res.json().catch(() => ({}))
  if (!res.ok) {
    console.error('send-notification-email: Resend error', res.status, result?.name ?? '')
    return { ok: false, status: res.status }
  }
  return { ok: true, status: 200, id: result?.id }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const body = await req.json().catch(() => null)
    const result = await handleNotificationEmail(
      (name) => req.headers.get(name),
      body,
      { env, getNotification, getRecipient, sendEmail },
    )
    return json(result.body, result.status)
  } catch (err) {
    console.error('send-notification-email: failed', err instanceof Error ? err.message : 'unknown error')
    return json({ error: 'Email function failed' }, 500)
  }
})
