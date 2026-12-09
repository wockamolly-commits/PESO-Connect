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
 * Usage:
 *   node scripts/migrate-employer-legacy-docs.js            # dry run
 *   node scripts/migrate-employer-legacy-docs.js --dry-run   # same
 *   node scripts/migrate-employer-legacy-docs.js --apply     # perform the move
 *
 * Requires: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */

import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const BUCKET = 'kyc-documents'
const PAGE_SIZE = 100
const FIELDS = [
  { column: 'gov_id_url', name: 'gov_id' },
  { column: 'business_permit_url', name: 'business_permit' },
]
const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
}

const args = process.argv.slice(2)
const apply = args.includes('--apply') && !args.includes('--dry-run')

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

/** Returns { mime, ext, bytes } or null when the value is not a decodable data URL. */
function parseDataUrl(value) {
  const match = /^data:([a-z0-9.+/-]+)?(;[^,]*)?,/i.exec(value)
  if (!match) return null
  const mime = (match[1] || '').toLowerCase()
  const ext = EXT_BY_MIME[mime]
  if (!ext || !/;base64/i.test(match[2] || '')) return null
  const bytes = Buffer.from(value.slice(match[0].length), 'base64')
  if (bytes.length === 0) return null
  return { mime, ext, bytes }
}

let employers = 0
let files = 0
let skipped = 0
let failed = 0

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
      const parsed = parseDataUrl(value)
      if (!parsed) {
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
if (skipped > 0) console.log(`skipped ${skipped} value(s) that are not a decodable base64 image/PDF data URL`)
if (failed > 0) {
  console.log(`failed ${failed} file(s); re-run to retry`)
  process.exitCode = 1
}
if (!apply) console.log('dry run: nothing changed (pass --apply to perform the move)')
