// Admin side of identity verification (KYC) and jobseeker credentials review.
// Every call is permission-checked server-side: admin_kyc_queue / admin_kyc_decide
// and the kyc-admin-files function need review_kyc; admin_review_credentials needs
// approve_jobseekers or reject_jobseekers.
import { supabase } from '../config/supabase'

const toReason = (reason) => {
    const trimmed = String(reason ?? '').trim()
    return trimmed || null
}

const rpcError = (error, fallback) => new Error(error?.message || fallback)

/** One page of KYC submissions. status / role: null or 'all' = every value. */
export async function listKycQueue({ status = 'needs_review', role = null, limit = 25, offset = 0 } = {}) {
    const { data, error } = await supabase.rpc('admin_kyc_queue', {
        p_status: status,
        p_role: role,
        p_limit: limit,
        p_offset: offset,
    })
    if (error) throw rpcError(error, 'Failed to load the verification queue')
    return data || []
}

/** How many submissions wait for a reviewer (for the sidebar badge). */
export async function countKycNeedsReview() {
    const rows = await listKycQueue({ status: 'needs_review', role: null, limit: 1, offset: 0 })
    return Number(rows[0]?.total_count ?? 0)
}

/**
 * Approve or reject a needs_review submission. Reject needs a reason. Approve
 * takes the ID's expiry date (YYYY-MM-DD) when the checker did not read one;
 * the server refuses to approve an ID type that expires without one.
 */
export async function decideKyc(submissionId, action, reason = null, idExpiresOn = null) {
    const { error } = await supabase.rpc('admin_kyc_decide', {
        p_submission_id: submissionId,
        p_action: action,
        p_reason: toReason(reason),
        p_id_expires_on: action === 'approve' && idExpiresOn ? idExpiresOn : null,
    })
    if (error) throw rpcError(error, `Failed to ${action} the submission`)
}

/**
 * Short-lived signed URLs for a submission's files. Each call is written to the
 * admin audit log by the edge function. Throws an error with code
 * 'kyc_images_purged' when the images were already deleted.
 */
export async function getKycFiles(submissionId) {
    const { data, error } = await supabase.functions.invoke('kyc-admin-files', {
        body: { submission_id: submissionId },
    })
    if (error) {
        const status = error.context?.status
        const err = new Error(status === 410
            ? 'The images for this submission were deleted after the decision.'
            : status === 403
                ? 'You do not have permission to view identity documents.'
                : 'Could not load the documents. Please try again.')
        err.code = status === 410 ? 'kyc_images_purged' : status === 403 ? 'kyc_forbidden' : 'kyc_files_failed'
        throw err
    }
    return Array.isArray(data?.files) ? data.files : []
}

/** Approve or reject a jobseeker's credentials. Reject needs a reason. */
export async function reviewCredentials(userId, action, reason = null) {
    const { error } = await supabase.rpc('admin_review_credentials', {
        p_user_id: userId,
        p_action: action,
        p_reason: toReason(reason),
    })
    if (error) throw rpcError(error, `Failed to ${action} credentials`)
}
