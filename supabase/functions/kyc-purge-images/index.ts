// kyc-purge-images: deletes the stored images of KYC submissions 90 days after
// a final decision (approved / rejected), then stamps images_purged_at.
// Service-role only (cron). Schedule daily, e.g. `15 16 * * *` (UTC).
//
//   200 { purged: n }   n = submissions whose folder was emptied this run
//   401 caller's bearer token is not the service role key
//
// Never touches awaiting_upload / processing / needs_review / error rows, or
// anything decided less than 90 days ago. Never logs paths or file names.
// The legacy employer folder {uid}/legacy/ is never touched (only
// {uid}/{submission_id}/ is removed). A submission whose files could not be
// listed or removed is left unstamped and retried on the next run.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { handleCorsPreflightRequest, jsonResponse } from '../_shared/cors.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const BUCKET = 'kyc-documents'
const RETENTION_DAYS = 90
const BATCH_LIMIT = 200

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const x = enc.encode(a)
  const y = enc.encode(b)
  let diff = x.length ^ y.length
  const len = Math.max(x.length, y.length)
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleCorsPreflightRequest()
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, { status: 405 })

  const header = req.headers.get('Authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token || !SUPABASE_SERVICE_ROLE_KEY || !timingSafeEqual(token, SUPABASE_SERVICE_ROLE_KEY)) {
    return jsonResponse({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const { data: rows, error } = await supabase
    .from('kyc_submissions')
    .select('id, user_id')
    .in('status', ['approved', 'rejected'])
    .lt('decided_at', cutoff)
    .is('images_purged_at', null)
    .order('decided_at', { ascending: true })
    .limit(BATCH_LIMIT)
  if (error) {
    console.error('kyc-purge-images: query failed', error.code ?? '')
    return jsonResponse({ error: 'Query failed' }, { status: 500 })
  }

  let purged = 0
  let failed = 0
  for (const row of rows ?? []) {
    const folder = `${row.user_id}/${row.id}`
    const { data: objects, error: listError } = await supabase.storage
      .from(BUCKET)
      .list(folder, { limit: 1000 })
    if (listError) {
      failed++
      continue
    }
    const paths = (objects ?? []).filter((o) => o.name).map((o) => `${folder}/${o.name}`)
    if (paths.length > 0) {
      const { error: removeError } = await supabase.storage.from(BUCKET).remove(paths)
      if (removeError) {
        failed++
        continue
      }
    }
    const { error: stampError } = await supabase
      .from('kyc_submissions')
      .update({ images_purged_at: new Date().toISOString() })
      .eq('id', row.id)
      .is('images_purged_at', null)
    if (stampError) {
      failed++
      continue
    }
    purged++
  }

  if (failed > 0) console.error(`kyc-purge-images: ${failed} submission(s) failed, will retry`)
  return jsonResponse({ purged })
})
