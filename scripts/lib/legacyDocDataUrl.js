// Parsing of the legacy Base64 employer documents (employer_profiles.gov_id_url /
// business_permit_url) for scripts/migrate-employer-legacy-docs.js.

// The kyc-documents bucket accepts only these types (202612100001_kyc_schema.sql).
export const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
}

// What the bucket stores for each accepted type ('image/jpg' is not a real
// MIME type and would be refused by the bucket).
const CONTENT_TYPE = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/png': 'image/png',
  'application/pdf': 'application/pdf',
}

/**
 * @returns {{ kind: 'ok', mime: string, ext: string, bytes: Buffer }
 *         | { kind: 'unsupported', mime: string }
 *         | { kind: 'invalid' }}
 *   unsupported = a decodable data URL of a type the bucket refuses (e.g.
 *   image/webp, image/gif); it is left in the column and counted.
 */
export function parseLegacyDataUrl(value) {
  if (typeof value !== 'string') return { kind: 'invalid' }
  const match = /^data:([a-z0-9.+/-]+)?(;[^,]*)?,/i.exec(value)
  if (!match) return { kind: 'invalid' }
  const mime = (match[1] || '').toLowerCase()
  if (!/;base64/i.test(match[2] || '')) return { kind: 'invalid' }
  const ext = EXT_BY_MIME[mime]
  if (!ext) return mime ? { kind: 'unsupported', mime } : { kind: 'invalid' }
  const bytes = Buffer.from(value.slice(match[0].length), 'base64')
  if (bytes.length === 0) return { kind: 'invalid' }
  return { kind: 'ok', mime: CONTENT_TYPE[mime], ext, bytes }
}
