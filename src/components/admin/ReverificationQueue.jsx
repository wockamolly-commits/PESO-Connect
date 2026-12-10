import { useEffect, useMemo, useState } from 'react'
import { Building2, CheckCircle, FileText, Loader2, RefreshCw, User, XCircle } from 'lucide-react'
import PendingReverificationBadge from '../common/PendingReverificationBadge'
import { getCertificateSignedUrl } from '../../utils/certificateUtils'
import { buildVerifiedSnapshot, getChangedProfileFields } from '../../utils/reverification'

const FIELD_LABELS = {
    first_name: 'First Name',
    surname: 'Surname',
    middle_name: 'Middle Name',
    vocational_training: 'Vocational Training',
    highest_education: 'Highest Education',
    school_name: 'School Name',
    course_or_field: 'Course / Field',
    professional_licenses: 'Professional Licenses',
    civil_service_eligibility: 'Civil Service Eligibility',
    work_experiences: 'Work Experiences',
    company_name: 'Company Name',
    tin: 'TIN',
    business_reg_number: 'Business Registration Number',
    owner_name: 'Owner Name',
    representative_name: 'Representative Name',
}

const TABS = [
    { id: 'jobseeker', label: 'Jobseekers', icon: User },
    { id: 'employer', label: 'Employers', icon: Building2 },
]

const formatScalar = (value) => {
    if (value == null || value === '') return '—'
    if (typeof value === 'boolean') return value ? 'Yes' : 'No'
    return String(value)
}

const renderStructuredValue = (field, value, signedUrls) => {
    if (field === 'vocational_training') {
        const trainings = Array.isArray(value) ? value : []
        if (!trainings.length) return <p className="text-sm text-gray-600">No entries</p>

        return (
            <div className="space-y-2">
                {trainings.map((training, index) => {
                    const certificatePath = training?.certificate_path?.trim()
                    const href = certificatePath ? signedUrls[certificatePath] : ''
                    return (
                        <div key={`${training?.course || 'training'}-${index}`} className="rounded-xl border border-gray-200 bg-white p-3">
                            <p className="text-sm font-medium text-gray-900 break-words">
                                {training?.course || 'Untitled training'} {training?.institution ? `— ${training.institution}` : ''}
                            </p>
                            {training?.certificate_level && (
                                <p className="mt-1 text-xs text-gray-600">Certificate: {training.certificate_level}</p>
                            )}
                            {certificatePath && (
                                <a
                                    href={href || '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`mt-2 inline-flex items-center gap-1.5 text-xs ${href ? 'link' : 'text-gray-600'}`}
                                >
                                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                                    {href ? 'View certificate' : 'Certificate path saved'}
                                </a>
                            )}
                        </div>
                    )
                })}
            </div>
        )
    }

    if (field === 'professional_licenses' || field === 'work_experiences') {
        const items = Array.isArray(value) ? value : []
        if (!items.length) return <p className="text-sm text-gray-600">No entries</p>

        return (
            <div className="space-y-2">
                {items.map((item, index) => (
                    <div key={index} className="rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-800 break-words">
                        {Object.entries(item || {}).map(([key, itemValue]) => (
                            <p key={key}>
                                <span className="text-gray-600">{key.replace(/_/g, ' ')}:</span> {formatScalar(itemValue)}
                            </p>
                        ))}
                    </div>
                ))}
            </div>
        )
    }

    return <p className="text-sm text-gray-800 whitespace-pre-wrap break-words">{formatScalar(value)}</p>
}

const ReverificationQueue = ({
    queueItems,
    actionLoading,
    onApprove,
    onReject,
    onRevoke,
}) => {
    const [activeTab, setActiveTab] = useState('jobseeker')
    const [expandedId, setExpandedId] = useState(null)
    const [signedUrls, setSignedUrls] = useState({})

    const filteredItems = useMemo(
        () => queueItems.filter((item) => item.roleLabel === activeTab),
        [activeTab, queueItems]
    )

    useEffect(() => {
        let cancelled = false
        const certificatePaths = queueItems
            .flatMap((item) => {
                const trainings = item?.vocational_training || []
                return Array.isArray(trainings)
                    ? trainings.map((training) => training?.certificate_path?.trim()).filter(Boolean)
                    : []
            })
            .filter((path, index, arr) => arr.indexOf(path) === index)

        const missingPaths = certificatePaths.filter((path) => !signedUrls[path])
        if (!missingPaths.length) return undefined

        ;(async () => {
            const nextSignedUrls = {}
            for (const path of missingPaths) {
                try {
                    nextSignedUrls[path] = await getCertificateSignedUrl(path)
                } catch {
                    nextSignedUrls[path] = ''
                }
            }

            if (!cancelled) {
                setSignedUrls((prev) => ({ ...prev, ...nextSignedUrls }))
            }
        })()

        return () => {
            cancelled = true
        }
    }, [queueItems, signedUrls])

    return (
        <div className="animate-fade-in">
            <div className="mb-6">
                <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1">Re-verification Queue</h2>
                <p className="text-gray-600 text-sm">Review verified profiles that changed watched identity or credential fields.</p>
            </div>

            <div role="tablist" aria-label="Profile type" className="tab-list mb-6">
                {TABS.map((tab) => {
                    const count = queueItems.filter((item) => item.roleLabel === tab.id).length
                    const isActive = activeTab === tab.id
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            onClick={() => setActiveTab(tab.id)}
                            className="tab"
                        >
                            <tab.icon className={`h-4 w-4 ${isActive ? 'text-primary-700' : 'text-gray-500'}`} aria-hidden="true" />
                            {tab.label}
                            <span className={`rounded-md px-1.5 py-0.5 text-xs tabular ${isActive ? 'bg-primary-50 text-primary-800' : 'bg-white/70 text-gray-600'}`}>{count}</span>
                        </button>
                    )
                })}
            </div>

            <div className="space-y-4">
                {filteredItems.length === 0 ? (
                    <div className="rounded-2xl border border-gray-200 bg-white px-4 sm:px-6 py-14 text-center">
                        <RefreshCw className="mx-auto mb-3 h-10 w-10 text-gray-400" aria-hidden="true" />
                        <p className="text-gray-600 font-medium">No pending re-verification items.</p>
                    </div>
                ) : (
                    filteredItems.map((item) => {
                        const isExpanded = expandedId === item.id
                        const snapshot = item.verified_snapshot && Object.keys(item.verified_snapshot).length > 0
                            ? item.verified_snapshot
                            : buildVerifiedSnapshot(item.roleLabel, {})
                        const changedFields = getChangedProfileFields(item.roleLabel, snapshot, item)
                        const title = item.roleLabel === 'employer'
                            ? item.company_name || item.display_name || item.email
                            : item.display_name || item.name || item.email

                        return (
                            <div key={item.id} className="rounded-2xl border border-gray-200 bg-white shadow-card overflow-hidden">
                                <button
                                    type="button"
                                    onClick={() => setExpandedId(isExpanded ? null : item.id)}
                                    aria-expanded={isExpanded}
                                    className="flex w-full flex-col items-start gap-3 p-4 text-left transition-colors hover:bg-gray-50 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-5"
                                >
                                    <div className="min-w-0 max-w-full">
                                        <p className="truncate font-semibold text-gray-900">{title}</p>
                                        <p className="text-sm text-gray-600">
                                            Flagged {item.updated_at ? new Date(item.updated_at).toLocaleString() : 'recently'}
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                                        <PendingReverificationBadge />
                                        {item.is_verified && (
                                            <span className="badge badge-success">
                                                <CheckCircle className="h-3 w-3" aria-hidden="true" />
                                                Verified
                                            </span>
                                        )}
                                    </div>
                                </button>

                                {isExpanded && (
                                    <div className="border-t border-gray-200 px-4 pb-5 pt-5 sm:px-5">
                                        <div className="mb-5 flex flex-wrap gap-3">
                                            <button
                                                type="button"
                                                onClick={() => onApprove(item)}
                                                disabled={actionLoading === item.id}
                                                aria-busy={actionLoading === item.id}
                                                className="btn-success btn-sm flex-1 sm:flex-none"
                                            >
                                                {actionLoading === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                                                Approve
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onReject(item)}
                                                disabled={actionLoading === item.id}
                                                className="btn-danger-soft btn-sm flex-1 sm:flex-none"
                                            >
                                                <XCircle className="h-4 w-4" />
                                                Reject
                                            </button>
                                            {item.is_verified && (
                                                <button
                                                    type="button"
                                                    onClick={() => onRevoke(item)}
                                                    disabled={actionLoading === item.id}
                                                    className="btn-secondary btn-sm flex-1 sm:flex-none"
                                                >
                                                    <RefreshCw className="h-4 w-4" />
                                                    Revoke
                                                </button>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                            <div className="min-w-0 rounded-2xl border border-gray-200 bg-gray-50 p-3 sm:p-4">
                                                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-600">Before (verified snapshot)</p>
                                                <div className="space-y-4">
                                                    {changedFields.map(({ field, before }) => (
                                                        <div key={`before-${field}`}>
                                                            <p className="mb-2 text-sm font-medium text-gray-900">{FIELD_LABELS[field] || field}</p>
                                                            {renderStructuredValue(field, before, signedUrls)}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="min-w-0 rounded-2xl border border-amber-200 bg-amber-50 p-3 sm:p-4">
                                                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-amber-800">After (current profile)</p>
                                                <div className="space-y-4">
                                                    {changedFields.length === 0 ? (
                                                        <p className="text-sm text-gray-600">No changed watched fields were detected.</p>
                                                    ) : changedFields.map(({ field, after }) => (
                                                        <div key={`after-${field}`}>
                                                            <p className="mb-2 text-sm font-medium text-gray-900">{FIELD_LABELS[field] || field}</p>
                                                            {renderStructuredValue(field, after, signedUrls)}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )
                    })
                )}
            </div>
        </div>
    )
}

export { ReverificationQueue }
export default ReverificationQueue
