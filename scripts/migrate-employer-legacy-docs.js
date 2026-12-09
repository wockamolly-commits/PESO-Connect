/**
 * One-time migration: move legacy Base64 employer documents out of the
 * database into the private `kyc-documents` bucket.
 *
 * For every employer_profiles row whose gov_id_url / business_permit_url starts
 * with "data:", the data URL is decoded and uploaded to
 *   kyc-documents/{uid}/legacy/{gov_id|business_permit}.{ext}
 * and only after a successful upload the column is set to null.
 *
 * DRY-RUN IS THE DEFAULT: nothing is uploaded or changed unless --apply is passed.
 * Re-running is safe (rows already nulled are skipped; uploads use upsert).
 * Only counts are printed, never document contents, names or paths.
 *
 * The bucket accepts JPEG, PNG and PDF only. A data URL of another type (e.g.
 * image/webp or image/gif) is NOT moved: it stays in its column and is counted
 * as "unsupported type" with its MIME type, so it never fails on every re-run.
 * Convert such a document by hand (or ask the employer to verify again) and
 * re-run the script.
 *
 * Usage:
 *   node scripts/migrate-employer-legacy-docs.js            # dry run
 *   node scripts/migrate-employer-legacy-docs.js --dry-run   # same
 *   node scripts/migrate-employer-legacy-docs.js --apply     # perform the move
 *
 * Requires: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */

import { createClient } from '@supabase/supabase-js'
import { parseLegacyDataUrl } from './lib/legacyDocDataUrl.js'

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const BUCKET = 'kyc-documents'
const PAGE_SIZE = 100
const FIELDS = [
  { column: 'gov_id_url', name: 'gov_id' },
  { column: 'business_permit_url', name: 'business_permit' },
]

const args = process.argv.slice(2)
const apply = args.includes('--apply') && !args.includes('--dry-run')

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

let employers = 0
let files = 0
let skipped = 0
let failed = 0
const unsupported = new Map() // mime -> count

// Rows are nulled as we go, so re-query from the start each round when applying;
// in a dry run nothing changes, so page by cursor on id instead.
let cursor = null
for (;;) {
  let query = supabase
    .from('employer_profiles')
    .select('id, gov_id_url, business_permit_url')
    .or('gov_id_url.like.data:%,business_permit_url.like.data:%')
    .order('id', { ascending: true })
    .limit(PAGE_SIZE)
  if (cursor) query = query.gt('id', cursor)

  const { data: rows, error } = await query
  if (error) {
    console.error(`Query failed: ${error.message}`)
    process.exit(1)
  }
  if (!rows || rows.length === 0) break
  cursor = rows[rows.length - 1].id

  for (const row of rows) {
    let moved = 0
    for (const { column, name } of FIELDS) {
      const value = row[column]
      if (typeof value !== 'string' || !value.startsWith('data:')) continue
      const parsed = parseLegacyDataUrl(value)
      if (parsed.kind === 'unsupported') {
        unsupported.set(parsed.mime, (unsupported.get(parsed.mime) || 0) + 1)
        continue
      }
      if (parsed.kind !== 'ok') {
        skipped++
        continue
      }
      if (!apply) {
        moved++
        continue
      }
      const path = `${row.id}/legacy/${name}.${parsed.ext}`
      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(path, parsed.bytes, { contentType: parsed.mime, upsert: true })
      if (uploadError) {
        failed++
        continue
      }
      const { error: updateError } = await supabase
        .from('employer_profiles')
        .update({ [column]: null })
        .eq('id', row.id)
      if (updateError) {
        failed++
        continue
      }
      moved++
    }
    if (moved > 0) {
      employers++
      files += moved
    }
  }
  if (rows.length < PAGE_SIZE) break
}

const verb = apply ? 'moved' : 'would move'
console.log(`${verb} ${files} files for ${employers} employer${employers === 1 ? '' : 's'}`)
if (skipped > 0) console.log(`skipped ${skipped} value(s) that are not a decodable base64 data URL`)
for (const [mime, count] of unsupported) {
  console.log(`skipped ${count} value(s): unsupported type ${mime} (the bucket accepts JPEG, PNG, PDF; left in place)`)
}
if (failed > 0) {
  console.log(`failed ${failed} file(s); re-run to retry`)
  process.exitCode = 1
}
if (!apply) console.log('dry run: nothing changed (pass --apply to perform the move)')
