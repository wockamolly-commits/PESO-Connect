// Email Service for PESO Connect.
//
// The browser never calls send-notification-email (it only accepts the
// notifications webhook and service-role calls). Emails follow notification
// rows instead: the webhook on public.notifications emails
//   - application_submitted      -> "Application Submitted" (applicant)
//   - new_application            -> "New Application" (employer)
//   - application_status_change  -> status update (applicant)
//   - registration_received      -> registration confirmation (this file)
//   - kyc_status (admin decision)
// The recipient is always resolved server-side from the row's user_id.

import { insertNotification } from './notificationService'

const pendingKey = (userId) => `peso-reg-email-pending-${userId}`

const readMarker = (userId) => {
    try { return localStorage.getItem(pendingKey(userId)) != null } catch { return false }
}
const writeMarker = (userId) => {
    try { localStorage.setItem(pendingKey(userId), '1') } catch { /* storage unavailable */ }
}
const clearMarker = (userId) => {
    try { localStorage.removeItem(pendingKey(userId)) } catch { /* storage unavailable */ }
}

// 'sent' (also when the server skipped a duplicate), 'retry' (email not yet
// confirmed), 'network' (no answer: keep any marker) or 'failed' (the server
// refused for good: never retry).
const attempt = async (userId) => {
    try {
        await insertNotification(
            userId,
            'registration_received',
            'Registration received',
            'Thank you for registering with PESO Connect. Your account is pending verification.',
            {}
        )
        return 'sent'
    } catch (error) {
        console.error('Error requesting registration email:', error)
        const response = error?.context
        if (!response || typeof response.status !== 'number') return 'network'
        if (response.status === 409) {
            try {
                const body = await response.clone().json()
                if (body?.retryable) return 'retry'
            } catch { /* unreadable body: not retryable */ }
        }
        return 'failed'
    }
}

/**
 * Confirms a completed registration by email (jobseeker or employer). Creates a
 * registration_received notification for the signed-in user; create-notification
 * accepts it once per account, for oneself, after registration is complete and
 * the auth email is confirmed. When the server answers "not confirmed yet" (409
 * retryable) the user is remembered so retryPendingRegistrationEmail can send it
 * later. Never throws.
 * @param {string} userId - the signed-in user's id
 */
export const sendRegistrationReceivedEmail = async (userId) => {
    if (!userId) return false
    const outcome = await attempt(userId)
    if (outcome === 'sent') { clearMarker(userId); return true }
    if (outcome === 'retry') writeMarker(userId)
    return false
}

/**
 * On a later session: if this user hit the retryable 409, try once more. The
 * marker is cleared on success (the server dedupes, so a skipped duplicate also
 * counts) or a permanent refusal, and kept on network errors / still unconfirmed.
 * No marker, no call. Never throws.
 */
export const retryPendingRegistrationEmail = async (userId) => {
    if (!userId || !readMarker(userId)) return false
    const outcome = await attempt(userId)
    if (outcome === 'sent' || outcome === 'failed') clearMarker(userId)
    return outcome === 'sent'
}

export default {
    sendRegistrationReceivedEmail,
    retryPendingRegistrationEmail,
}
