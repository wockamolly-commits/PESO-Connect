// kyc-purge-images: deletes stored KYC images once they may no longer be kept
// (RA 10173), then stamps images_purged_at. Service-role only (cron). Schedule
// daily, e.g. `15 16 * * *` (UTC).
//
//   200 { purged: n, failed: m, closed: k }
//       n = submissions whose folder was emptied this run
//       m = submissions that failed (stamped purge_failed_at, retried later)
//       k = abandoned attempts closed this run
//   401 caller's bearer token is not the service role key
//
// Each run:
//   1. kyc_close_abandoned_attempts(): attempts still awaiting_upload a day
//      after their challenge expired become error / challenge_expired.
//   2. kyc_purge_candidates(200): approved / rejected / error submissions
//      decided more than 90 days ago, plus every error / challenge_expired
//      attempt at once (never checked, nothing was decided from its images).
//      needs_review / processing / awaiting_upload rows are never returned.
//      Rows whose last purge failed come last, so they cannot starve others.
//   3. Removes {uid}/{submission_id}/* and stamps the row; on failure stamps
//      purge_failed_at / purge_attempts instead.
// The legacy employer folder {uid}/legacy/ is never touched. Never logs paths
// or file names.
//
// verify_jwt is false in supabase/config.toml: the platform JWT check does not
// accept the new sb_secret_ service keys, so this function compares the bearer
// token with SUPABASE_SERVICE_ROLE_KEY itself (constant time).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { handleCorsPreflightRequest, jsonResponse } from '../_shared/cors.ts'
import { purgeKycImages, type PurgeCandidate } from '../_shared/kycPurge.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const BUCKET = 'kyc-documents'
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

  // 1. close abandoned attempts (a failure here must not stop the purge)
  let closed = 0
  const { data: closedCount, error: closeError } = await supabase.rpc('kyc_close_abandoned_attempts')
  if (closeError) console.error('kyc-purge-images: closing abandoned attempts failed', closeError.code ?? '')
  else closed = Number(closedCount ?? 0)

  // 2. what may be purged now
  const { data: rows, error } = await supabase.rpc('kyc_purge_candidates', { p_limit: BATCH_LIMIT })
  if (error) {
    console.error('kyc-purge-images: query failed', error.code ?? '')
    return jsonResponse({ error: 'Query failed' }, { status: 500 })
  }

  // 3. purge
  const { purged, failed } = await purgeKycImages((rows ?? []) as PurgeCandidate[], {
    list: async (folder) => {
      const { data, error: listError } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000 })
      if (listError) throw listError
      return (data ?? []).map((o) => o.name).filter((name): name is string => Boolean(name))
    },
    remove: async (paths) => {
      const { error: removeError } = await supabase.storage.from(BUCKET).remove(paths)
      if (removeError) throw removeError
    },
    markPurged: async (id) => {
      const { error: stampError } = await supabase
        .from('kyc_submissions')
        .update({ images_purged_at: new Date().toISOString() })
        .eq('id', id)
        .is('images_purged_at', null)
      if (stampError) throw stampError
    },
    markFailed: async (row) => {
      const { error: failError } = await supabase
        .from('kyc_submissions')
        .update({ purge_failed_at: new Date().toISOString(), purge_attempts: (row.purge_attempts ?? 0) + 1 })
        .eq('id', row.id)
      if (failError) throw failError
    },
  })

  if (failed > 0) console.error(`kyc-purge-images: ${failed} submission(s) failed, retried on a later run`)
  return jsonResponse({ purged, failed, closed })
})
