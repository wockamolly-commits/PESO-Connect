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

/**
 * Confirms a completed registration by email (jobseeker or employer). Creates a
 * registration_received notification for the signed-in user; create-notification
 * accepts it once per account, for oneself, after registration is complete.
 * @param {string} userId - the signed-in user's id
 */
export const sendRegistrationReceivedEmail = async (userId) => {
    if (!userId) return false
    try {
        await insertNotification(
            userId,
            'registration_received',
            'Registration received',
            'Thank you for registering with PESO Connect. Your account is pending verification.',
            {}
        )
        return true
    } catch (error) {
        console.error('Error requesting registration email:', error)
        return false
    }
}

export default {
    sendRegistrationReceivedEmail,
}
