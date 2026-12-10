import { CheckCircle, Clock, XCircle, AlertCircle, Loader2 } from 'lucide-react'

/** Renders the outcome of a KYC check. */
const KycStatusPanel = ({ status, userMessage, onRetry }) => {
    if (status === 'processing') {
        return (
            <div className="flex flex-col items-center gap-3 py-8 text-center" role="status">
                <Loader2 className="h-10 w-10 animate-spin text-primary-700" aria-label="Checking" />
                <p className="text-gray-700">Checking your documents. This can take a moment.</p>
            </div>
        )
    }

    const retryButton = onRetry && (
        <button type="button" onClick={onRetry} className="btn-primary mt-4 w-full sm:w-auto">Retry</button>
    )

    if (status === 'approved') {
        return (
            <div className="py-8 text-center">
                <CheckCircle className="mx-auto mb-3 h-12 w-12 text-emerald-600" aria-hidden="true" />
                <h2 className="text-xl font-semibold text-gray-900">You&apos;re verified</h2>
                <p className="mt-1 text-gray-600">Your identity has been confirmed.</p>
            </div>
        )
    }

    if (status === 'needs_review') {
        return (
            <div className="py-8 text-center">
                <Clock className="mx-auto mb-3 h-12 w-12 text-amber-600" aria-hidden="true" />
                <h2 className="text-xl font-semibold text-gray-900">Under review by PESO staff</h2>
                <p className="mt-1 text-gray-600">We&apos;ll notify you once a decision has been made. No further action is needed.</p>
            </div>
        )
    }

    if (status === 'rejected') {
        return (
            <div className="py-8 text-center">
                <XCircle className="mx-auto mb-3 h-12 w-12 text-danger-600" aria-hidden="true" />
                <h2 className="text-xl font-semibold text-gray-900">Verification not approved</h2>
                {userMessage && <p className="mt-1 text-gray-700">{userMessage}</p>}
                {retryButton}
            </div>
        )
    }

    // error, or anything unexpected
    return (
        <div className="py-8 text-center">
            <AlertCircle className="mx-auto mb-3 h-12 w-12 text-amber-600" aria-hidden="true" />
            <p className="text-gray-800">We couldn&apos;t finish checking. Try again.</p>
            {retryButton}
        </div>
    )
}

export default KycStatusPanel
