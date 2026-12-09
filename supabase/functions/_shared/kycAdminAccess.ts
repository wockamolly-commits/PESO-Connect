// Pure helpers for kyc-admin-files (also unit-tested from vitest).

/** Signed URLs for KYC images live for 10 minutes. */
export const SIGNED_URL_TTL_SECONDS = 600

export const KYC_FILE_KINDS = ['id_front', 'id_back', 'selfie', 'business_doc'] as const
export type KycFileKind = typeof KYC_FILE_KINDS[number]

const FILE_RE = /^(id_front|id_back|selfie|business_doc)\.(jpe?g|png|pdf)$/i

export interface AdminAccessRow {
  admin_level?: string | null
  permissions?: unknown
}

/**
 * Matches public.has_admin_permission(uid, 'review_kyc'), slightly stricter: a
 * super-admin (admin_level 'admin') or a 'sub-admin' whose permissions array
 * holds 'review_kyc'. Takes the admin_access row read with the service role,
 * never client input.
 */
export function canReviewKyc(access: AdminAccessRow | null | undefined): boolean {
  if (!access) return false
  if (access.admin_level === 'admin') return true
  if (access.admin_level !== 'sub-admin') return false
  return Array.isArray(access.permissions) && access.permissions.includes('review_kyc')
}

/** The kind of a file in a submission folder, or null for anything unexpected. */
export function kycFileKind(name: string): KycFileKind | null {
  const match = FILE_RE.exec(String(name ?? ''))
  return match ? (match[1].toLowerCase() as KycFileKind) : null
}
