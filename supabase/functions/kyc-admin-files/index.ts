// kyc-admin-files: short-lived signed URLs for one KYC submission's files, for an
// admin allowed to review KYC. The kyc-documents bucket has no client SELECT
// policy, so this function is the only way an admin can see the images.
//
// POST { submission_id } with the admin's JWT
//   200 { files: [{ kind, url }] }   signed for SIGNED_URL_TTL_SECONDS (600 s)
//   401 not signed in · 403 no review_kyc · 404 unknown submission
//   410 images already purged (images_purged_at set)
//
// Permission is read here with the service role from admin_access (super-admin
// or 'review_kyc' in permissions); nothing the client sends is trusted.
// Every successful access is written to admin_audit_log (kyc_files_viewed)
// BEFORE any URL is signed; if the audit row cannot be written, no URLs are
// returned. Only the submission folder {user_id}/{submission_id}/ is served,
// never {user_id}/legacy/. URLs and paths are never logged.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getAuthenticatedUser } from '../_shared/auth.ts'
import { handleCorsPreflightRequest, jsonResponse } from '../_shared/cors.ts'
import { canReviewKyc, kycFileKind, SIGNED_URL_TTL_SECONDS } from '../_shared/kycAdminAccess.ts'
import { serverKey } from '../_shared/serverKey.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = serverKey((k) => Deno.env.get(k))
const BUCKET = 'kyc-documents'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KIND_ORDER = ['id_front', 'id_back', 'selfie', 'business_doc']

interface SubmissionRow {
  id: string
  user_id: string
  images_purged_at: string | null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleCorsPreflightRequest()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, { status: 405 })

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // verify_jwt alone accepts the public anon key, so resolve a real user.
  let user
  try {
    user = await getAuthenticatedUser(supabase, req)
  } catch {
    return jsonResponse({ error: 'Sign in as an admin.' }, { status: 401 })
  }

  const { data: access, error: accessError } = await supabase
    .from('admin_access')
    .select('admin_level, permissions')
    .eq('user_id', user.id)
    .maybeSingle()
  if (accessError) {
    console.error('kyc-admin-files: admin_access lookup failed', accessError.code ?? '')
    return jsonResponse({ error: 'Permission check failed.' }, { status: 500 })
  }
  if (!canReviewKyc(access)) {
    return jsonResponse({ error: 'You do not have permission to view identity documents.' }, { status: 403 })
  }

  let submissionId = ''
  try {
    const body = await req.json()
    submissionId = String(body?.submission_id ?? '').trim()
  } catch {
    return jsonResponse({ error: 'Invalid request body' }, { status: 400 })
  }
  if (!UUID_RE.test(submissionId)) return jsonResponse({ error: 'Invalid submission_id' }, { status: 400 })

  const { data: subData, error: loadError } = await supabase
    .from('kyc_submissions')
    .select('id, user_id, images_purged_at')
    .eq('id', submissionId)
    .maybeSingle()
  if (loadError) return jsonResponse({ error: 'Could not load submission' }, { status: 500 })
  if (!subData) return jsonResponse({ error: 'Submission not found' }, { status: 404 })
  const sub = subData as SubmissionRow
  if (sub.images_purged_at) {
    return jsonResponse({ error: 'The images for this submission were deleted.' }, { status: 410 })
  }

  const folder = `${sub.user_id}/${sub.id}`
  const { data: objects, error: listError } = await supabase.storage
    .from(BUCKET)
    .list(folder, { limit: 100 })
  if (listError) {
    console.error('kyc-admin-files: list failed', listError.name ?? '')
    return jsonResponse({ error: 'Could not list the documents' }, { status: 500 })
  }

  // One file per kind (the upload path is fixed per kind; keep the first if several).
  const byKind = new Map<string, string>()
  for (const obj of objects ?? []) {
    const kind = kycFileKind(obj?.name ?? '')
    if (kind && !byKind.has(kind)) byKind.set(kind, `${folder}/${obj.name}`)
  }
  const wanted = KIND_ORDER.filter((k) => byKind.has(k))

  // Audit first: no URL leaves this function unless the access is recorded.
  const { error: auditError } = await supabase.from('admin_audit_log').insert({
    action: 'kyc_files_viewed',
    actor_id: user.id,
    actor_email: user.email ?? 'unknown',
    target_id: sub.user_id,
    snapshot: { submission_id: sub.id },
  })
  if (auditError) {
    console.error('kyc-admin-files: audit insert failed', auditError.code ?? '')
    return jsonResponse({ error: 'Could not record the access; no documents were returned.' }, { status: 500 })
  }

  const files: { kind: string; url: string }[] = []
  for (const kind of wanted) {
    const { data: signed, error: signError } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(byKind.get(kind)!, SIGNED_URL_TTL_SECONDS)
    if (signError || !signed?.signedUrl) {
      console.error('kyc-admin-files: sign failed', kind)
      return jsonResponse({ error: 'Could not prepare the documents' }, { status: 500 })
    }
    files.push({ kind, url: signed.signedUrl })
  }

  return jsonResponse({ files, expires_in: SIGNED_URL_TTL_SECONDS })
})
