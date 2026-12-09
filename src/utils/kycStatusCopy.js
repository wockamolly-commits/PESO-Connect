// Single source of truth for how each kyc_status is worded on every surface
// (route guard, dashboard, profile, job apply, post job).

export const VERIFY_IDENTITY_PATH = '/verify-identity'
export const LEGACY_DEADLINE_COPY = 'Verify your identity by Jan 31 to keep access'
export const NAME_CHANGED_COPY = 'You changed your name, so we need to check your ID again.'

export const EXPIRED_HEADING = 'Annual Verification Expired'
export const EXPIRED_COPY = 'Your PESO Connect verification has expired. Verify your identity again to restore full access.'

const PROMPT_STATUSES = ['none', 'required', 'processing', 'under_review', 'rejected']

/** True when this status should block access and show a KYC panel. */
export function isKycBlocking(status) {
  return PROMPT_STATUSES.includes(status)
}

/** A submission is being checked or reviewed: show its status, not another "verify" button. */
export function isKycInFlight(status) {
  return status === 'processing' || status === 'under_review'
}

/**
 * Verified without ever passing KYC (the server's legacy rule, see
 * reset_expired_verifications): access lasts until the Jan 31 deadline, also
 * after a failed KYC attempt (kyc_status 'rejected', still verified).
 */
export function hasLegacyAccess(userData) {
  if (!userData) return false
  const kycRole = userData.role === 'employer' || (userData.role === 'user' && userData.subtype === 'jobseeker')
  return kycRole
    && userData.is_verified === true
    && !userData.kyc_verified_at
    && userData.kyc_status !== 'exempt'
}

/** Statuses whose latest submission is worth loading (reason / message). */
export function needsLatestKyc(status) {
  return status === 'rejected' || status === 'required'
}

/**
 * @param {string} status  userData.kyc_status
 * @param {{reasonCode?: string|null, userMessage?: string|null}|null} latest  getMyLatestKyc() result
 * @returns {{state: string, heading: string, body: string|null, extra: string|null,
 *            action: {label: string, to: string}|null}|null}
 */
export function getKycCopy(status, latest = null) {
  const to = VERIFY_IDENTITY_PATH
  switch (status) {
    case 'none':
      return { state: 'verify', heading: 'Verify your identity', body: null, extra: null, action: { label: 'Verify your identity', to } }
    case 'required':
      return {
        state: 'verify',
        heading: 'Verify your identity',
        body: null,
        extra: latest?.reasonCode === 'name_changed' ? NAME_CHANGED_COPY : null,
        action: { label: 'Verify your identity', to },
      }
    case 'processing':
      return { state: 'processing', heading: 'Checking your documents…', body: null, extra: null, action: null }
    case 'under_review':
      return { state: 'under_review', heading: 'Under review by PESO staff', body: null, extra: null, action: null }
    case 'rejected':
      return {
        state: 'rejected',
        heading: `Verification failed: ${latest?.userMessage || 'We could not verify your identity.'}`,
        body: null,
        extra: null,
        action: { label: 'Retry', to },
      }
    default:
      return null
  }
}

export const KYC_APPLY_BLOCKED_COPY = 'Verify your identity before applying for jobs.'
