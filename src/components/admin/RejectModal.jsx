import { Loader2, XCircle } from 'lucide-react'
import Modal from '../common/Modal'

const RejectModal = ({
    showRejectModal,
    rejectReason,
    setRejectReason,
    onReject,
    onClose,
    actionLoading,
    title,
    requireReason = false,
}) => {
    if (!showRejectModal) return null
    const missingReason = requireReason && !String(rejectReason ?? '').trim()
    const isLoading = actionLoading === showRejectModal.id

    return (
        <Modal
            open
            onClose={onClose}
            title={title || `Reject ${showRejectModal.role === 'employer' ? 'Employer' : 'Jobseeker'}`}
            description="Please provide a reason for rejection. This will be visible to the user."
            size="md"
            dismissible={!isLoading}
            footer={
                <>
                    <button
                        type="button"
                        onClick={onClose}
                        className="btn-secondary"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={() => onReject(showRejectModal.id, showRejectModal.role)}
                        disabled={isLoading || missingReason}
                        aria-busy={isLoading}
                        className="btn-danger"
                    >
                        {isLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                            <XCircle className="w-4 h-4" aria-hidden="true" />
                        )}
                        Confirm Reject
                    </button>
                </>
            }
        >
            <label htmlFor="reject-reason" className="sr-only">
                Rejection reason
            </label>
            <textarea
                id="reject-reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Enter rejection reason..."
                className="textarea"
                required={requireReason}
                aria-required={requireReason || undefined}
            />
        </Modal>
    )
}

export { RejectModal }
export default RejectModal
