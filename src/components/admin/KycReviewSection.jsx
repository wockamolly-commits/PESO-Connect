import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, Building2, Clock, Loader2, RefreshCw, ScanFace, Users, Zap } from 'lucide-react'
import { StatusTabs } from './StatusTabs'
import { RejectModal } from './RejectModal'
import { DocumentViewer } from './DocumentViewer'
import { KycSubmissionCard } from './KycSubmissionCard'
import { decideKyc, listKycQueue } from '../../services/adminKycService'

const PAGE_SIZE = 25
// The queue RPC filters one status at a time; recent auto-decisions merge the
// newest approved and rejected rows and keep those with no deciding admin.
const AUTO_DECISION_FETCH = 50

const TABS = [
    { id: 'needs_review', label: 'Needs review', icon: Clock },
    { id: 'jobseekers', label: 'Jobseekers', icon: Users },
    { id: 'employers', label: 'Employers', icon: Building2 },
    { id: 'auto', label: 'Recent auto-decisions', icon: Zap },
]

const TAB_QUERY = {
    needs_review: { status: 'needs_review', role: null },
    jobseekers: { status: 'all', role: 'jobseeker' },
    employers: { status: 'all', role: 'employer' },
}

const loadTab = async (tab, offset) => {
    if (tab === 'auto') {
        const [approved, rejected] = await Promise.all([
            listKycQueue({ status: 'approved', role: null, limit: AUTO_DECISION_FETCH, offset: 0 }),
            listKycQueue({ status: 'rejected', role: null, limit: AUTO_DECISION_FETCH, offset: 0 }),
        ])
        const rows = [...approved, ...rejected]
            .filter(row => !row.decided_by)
            .sort((a, b) => new Date(b.decided_at || b.created_at).getTime() - new Date(a.decided_at || a.created_at).getTime())
        return { rows, total: rows.length }
    }
    const query = TAB_QUERY[tab]
    const rows = await listKycQueue({ ...query, limit: PAGE_SIZE, offset })
    return { rows, total: Number(rows[0]?.total_count ?? 0) }
}

/**
 * Identity verification (KYC) review queue. Shown only to admins with
 * review_kyc; every RPC behind it checks the same permission server-side.
 */
const KycReviewSection = ({ highlightSubmissionId = null, onChanged }) => {
    const [activeTab, setActiveTab] = useState('needs_review')
    const [rows, setRows] = useState([])
    const [totals, setTotals] = useState({})
    const [loading, setLoading] = useState(true)
    const [loadingMore, setLoadingMore] = useState(false)
    const [error, setError] = useState('')
    const [actionLoading, setActionLoading] = useState('')
    const [rejectTarget, setRejectTarget] = useState(null)
    const [rejectReason, setRejectReason] = useState('')
    const [documentViewer, setDocumentViewer] = useState(null)
    const requestSeq = useRef(0)

    const load = useCallback(async (tab, { append = false, offset = 0 } = {}) => {
        const seq = ++requestSeq.current
        if (append) setLoadingMore(true)
        else setLoading(true)
        try {
            const { rows: page, total } = await loadTab(tab, offset)
            if (seq !== requestSeq.current) return
            setError('')
            setRows(prev => (append ? [...prev, ...page] : page))
            setTotals(prev => ({ ...prev, [tab]: total }))
        } catch (err) {
            if (seq !== requestSeq.current) return
            setError(err?.message || 'Failed to load the verification queue')
            if (!append) setRows([])
        } finally {
            if (seq === requestSeq.current) {
                setLoading(false)
                setLoadingMore(false)
            }
        }
    }, [])

    useEffect(() => {
        load(activeTab)
    }, [activeTab, load])

    // Bring a deep-linked submission into view once it is on screen.
    useEffect(() => {
        if (!highlightSubmissionId || loading) return
        const el = Array.from(document.querySelectorAll('[data-submission-id]'))
            .find(node => node.getAttribute('data-submission-id') === highlightSubmissionId)
        el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    }, [highlightSubmissionId, loading, rows])

    const decide = async (sub, action, reason = null, idExpiresOn = null) => {
        setActionLoading(sub.id)
        try {
            await decideKyc(sub.id, action, reason, idExpiresOn)
            toast.success(action === 'approve' ? 'Identity approved.' : 'Identity rejected.')
            setRejectTarget(null)
            setRejectReason('')
            onChanged?.()
            await load(activeTab)
        } catch (err) {
            toast.error(`Failed to ${action} the submission`, {
                description: err?.message || 'Please try again.',
            })
        } finally {
            setActionLoading('')
        }
    }

    const handleConfirmReject = () => {
        if (!rejectTarget) return
        if (!rejectReason.trim()) {
            toast.error('Please give a reason for the rejection.')
            return
        }
        decide(rejectTarget, 'reject', rejectReason)
    }

    const tabs = TABS.map(tab => ({
        ...tab,
        count: totals[tab.id] ?? '–',
    }))
    const total = totals[activeTab] ?? 0
    const hasMore = activeTab !== 'auto' && rows.length < total

    return (
        <div className="animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                <div className="min-w-0">
                    <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1 flex items-center gap-2">
                        <ScanFace className="w-6 h-6 text-primary-700 flex-shrink-0" aria-hidden="true" /> Identity Verification
                    </h2>
                    <p className="text-gray-600 text-sm">
                        Review ID checks the automated system could not decide on its own.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => { load(activeTab); onChanged?.() }}
                    className="btn-secondary btn-sm self-start sm:self-auto flex-shrink-0"
                >
                    <RefreshCw className="w-4 h-4" aria-hidden="true" /> Refresh
                </button>
            </div>

            <StatusTabs tabs={tabs} activeTab={activeTab} setActiveTab={setActiveTab} />

            {error && (
                <div className="mb-4 alert-error" role="alert">
                    <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" /> {error}
                </div>
            )}

            <div className="space-y-3">
                {loading && rows.length === 0 ? (
                    <div className="text-center py-16 text-gray-600" role="status">Loading submissions...</div>
                ) : rows.length === 0 && !error ? (
                    <div className="text-center py-16">
                        <ScanFace className="w-12 h-12 text-gray-400 mx-auto mb-3" aria-hidden="true" />
                        <p className="text-gray-600 font-medium">
                            {activeTab === 'needs_review' ? 'Nothing waiting for review.' : 'No submissions found.'}
                        </p>
                    </div>
                ) : (
                    rows.map(sub => (
                        <KycSubmissionCard
                            key={sub.id}
                            submission={sub}
                            busy={actionLoading === sub.id}
                            highlighted={sub.id === highlightSubmissionId}
                            onApprove={(s, opts) => decide(s, 'approve', null, opts?.idExpiresOn ?? null)}
                            onReject={(s) => { setRejectReason(''); setRejectTarget(s) }}
                            onViewDocument={(src, title) => setDocumentViewer({ src, title })}
                        />
                    ))
                )}
            </div>

            {hasMore && (
                <div className="mt-6 flex justify-center">
                    <button
                        type="button"
                        onClick={() => load(activeTab, { append: true, offset: rows.length })}
                        disabled={loadingMore}
                        aria-busy={loadingMore}
                        className="btn-secondary w-full sm:w-auto"
                    >
                        {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                        {loadingMore ? 'Loading more...' : 'Load more'}
                    </button>
                </div>
            )}

            <DocumentViewer documentViewer={documentViewer} onClose={() => setDocumentViewer(null)} />

            <RejectModal
                showRejectModal={rejectTarget}
                title="Reject identity verification"
                requireReason
                rejectReason={rejectReason}
                setRejectReason={setRejectReason}
                onReject={handleConfirmReject}
                onClose={() => { setRejectTarget(null); setRejectReason('') }}
                actionLoading={actionLoading}
            />
        </div>
    )
}

export { KycReviewSection }
export default KycReviewSection
