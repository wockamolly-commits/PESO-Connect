import {
    Building2, User, FileText, Shield,
    ChevronDown, ChevronUp, CheckCircle, XCircle, Loader2, Trash2
} from 'lucide-react'
import PendingReverificationBadge from '../common/PendingReverificationBadge'

const formatLabel = (value = '') => value ? value.replace(/_/g, ' ') : ''

const EmployerCard = ({
    employer,
    expandedId,
    setExpandedId,
    actionLoading,
    onApprove,
    onReject,
    canApprove = true,
    canReject = true,
    canDelete = false,
    onDelete,
}) => {
    const isExpanded = expandedId === employer.id
    const status = employer.employer_status || 'pending'

    // Build business type label from the redesigned wizard fields, falling
    // back to the legacy `employer_type` column for older rows.
    const businessType = (
        [employer.employer_sector, employer.employer_type_specific]
            .filter(Boolean)
            .join(' \u2014 ')
        || employer.employer_type
        || ''
    ).replace(/_/g, ' ')

    // Address: prefer composite street/barangay/city/province from the
    // redesigned form, fall back to the legacy single `business_address`.
    const composedAddress = [
        employer.street,
        employer.barangay,
        employer.city,
        employer.province,
    ].filter(Boolean).join(', ')
    const addressDisplay = composedAddress || employer.business_address || ''

    return (
        <div className="bg-white border border-gray-200 rounded-2xl shadow-card overflow-hidden hover:border-gray-300 transition-colors">
            {/* Summary row */}
            <div
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:p-5 cursor-pointer hover:bg-gray-50 rounded-2xl transition-colors"
                onClick={() => setExpandedId(isExpanded ? null : employer.id)}
                role="button"
                tabIndex={0}
                aria-expanded={isExpanded}
                onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setExpandedId(isExpanded ? null : employer.id)
                    }
                }}
            >
                <div className="flex items-center gap-3 sm:gap-4 flex-1 min-w-0 w-full">
                    <div className="w-11 h-11 bg-primary-50 rounded-xl flex items-center justify-center flex-shrink-0 border border-primary-100">
                        <Building2 className="w-5 h-5 text-primary-700" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="font-semibold text-gray-900 truncate">
                            {employer.company_name || employer.name || 'Unnamed Business'}
                        </h3>
                        <p className="text-sm text-gray-600 truncate">
                            {employer.representative_name || employer.name} &bull; {employer.email}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 sm:flex-shrink-0">
                    {employer.profile_modified_since_verification && employer.is_verified && (
                        <PendingReverificationBadge />
                    )}
                    <span className={`badge ${
                        status === 'pending'
                            ? 'badge-warning'
                            : status === 'approved'
                                ? 'badge-success'
                                : status === 'expired'
                                    ? 'bg-orange-50 text-orange-800 ring-orange-600/25'
                                    : 'badge-error'
                    }`}>
                        <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${
                            status === 'pending'
                                ? 'bg-amber-500' : status === 'approved'
                                    ? 'bg-emerald-500' : status === 'expired'
                                        ? 'bg-orange-500' : 'bg-danger-500'
                        }`} />
                        {status === 'expired' ? 'Expired' : status.charAt(0).toUpperCase() + status.slice(1)}
                    </span>
                    {isExpanded
                        ? <ChevronUp className="w-5 h-5 text-gray-400 ml-auto sm:ml-0" aria-hidden="true" />
                        : <ChevronDown className="w-5 h-5 text-gray-400 ml-auto sm:ml-0" aria-hidden="true" />
                    }
                </div>
            </div>

            {/* Expanded details */}
            {isExpanded && (
                <div className="px-4 sm:px-5 pb-5 border-t border-gray-200 pt-5 animate-fade-in">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Business Info */}
                        <div>
                            <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2 text-sm">
                                <Building2 className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                Business Information
                            </h4>
                            <div className="space-y-2.5 text-sm">
                                {[
                                    ['Company', employer.company_name || employer.name],
                                    ['Trade Name', employer.trade_name],
                                    ['Acronym', employer.acronym],
                                    ['Office Type', formatLabel(employer.office_type)],
                                    ['Type', businessType],
                                    ['Workforce', formatLabel(employer.total_work_force)],
                                    ['Reg. No.', employer.business_reg_number],
                                    ['TIN', employer.tin],
                                    ['Industry', employer.nature_of_business],
                                ].map(([label, val], i) => (
                                    <div key={i} className="flex justify-between items-start gap-3">
                                        <span className="text-gray-600 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-gray-900 capitalize text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                                <div>
                                    <span className="text-gray-600">Address</span>
                                    <p className="font-medium text-gray-900 mt-1 break-words">{addressDisplay || '\u2014'}</p>
                                </div>
                            </div>
                        </div>

                        {/* Representative & Contact */}
                        <div>
                            <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2 text-sm">
                                <User className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                Representative & Contact
                            </h4>
                            <div className="space-y-2.5 text-sm">
                                {[
                                    ['Owner', employer.owner_name],
                                    ['Representative', employer.representative_name || employer.name],
                                    ['Same as Owner', employer.same_as_owner ? 'Yes' : 'No'],
                                    ['Position', employer.representative_position],
                                    ['Email', employer.contact_email || employer.email],
                                    ['Mobile', employer.contact_number],
                                    ['Telephone', employer.telephone_number],
                                    ['Preferred', employer.preferred_contact_method],
                                ].map(([label, val], i) => (
                                    <div key={i} className="flex justify-between items-start gap-3">
                                        <span className="text-gray-600 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-gray-900 capitalize text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Identity documents are reviewed in Identity Verification (KYC). */}
                    <div className="mt-6 flex items-start sm:items-center gap-2 text-sm text-gray-600">
                        <FileText className="w-4 h-4 text-gray-400 flex-shrink-0 mt-0.5 sm:mt-0" />
                        Identity and business documents are reviewed in Identity Verification.
                    </div>

                    {/* Agreements */}
                    <div className="mt-6">
                        <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2 text-sm">
                            <Shield className="w-4 h-4 text-primary-700" aria-hidden="true" />
                            Agreements
                        </h4>
                        <div className="flex flex-wrap gap-2">
                            {[
                                ['Terms & Conditions', employer.terms_accepted],
                                ['PESO Consent', employer.peso_consent],
                                ['Labor Compliance', employer.labor_compliance],
                            ].map(([label, accepted], i) => (
                                <span key={i} className={`badge ${accepted ? 'badge-success' : 'badge-error'}`}>
                                    {accepted ? '\u2713' : '\u2717'} {label}
                                </span>
                            ))}
                        </div>
                    </div>

                    {/* Rejection reason */}
                    {status === 'rejected' && employer.rejection_reason && (
                        <div className="mt-4 alert-error">
                            <p>
                                <strong className="font-semibold">Rejection Reason:</strong> {employer.rejection_reason}
                            </p>
                        </div>
                    )}

                    {/* Timestamps */}
                    <div className="mt-4 text-xs text-gray-600">
                        Registered: {employer.created_at ? new Date(employer.created_at).toLocaleString() : '\u2014'}
                        {employer.updated_at && ` \u2022 Updated: ${new Date(employer.updated_at).toLocaleString()}`}
                    </div>

                    {/* Expiry info */}
                    {status === 'expired' && employer.verification_expired_at && (
                        <div className="mt-4 alert-warning">
                            <p>
                                <strong className="font-semibold">Verification Expired:</strong>{' '}
                                {employer.verified_for_year ? `Previously verified for ${employer.verified_for_year}.` : 'Verification expired.'}{' '}
                                Expired on {new Date(employer.verification_expired_at).toLocaleDateString()}.
                            </p>
                        </div>
                    )}

                    {/* Actions */}
                    <div className="mt-5 pt-4 border-t border-gray-200 flex flex-wrap items-center gap-3">
                        {status !== 'approved' && canApprove && (
                            <button
                                onClick={() => onApprove(employer.id, 'employer')}
                                disabled={actionLoading === employer.id}
                                aria-busy={actionLoading === employer.id}
                                className="btn-success flex-1 sm:flex-none"
                            >
                                {actionLoading === employer.id ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <CheckCircle className="w-4 h-4" />
                                )}
                                {status === 'expired' ? 'Re-Approve' : 'Approve'}
                            </button>
                        )}
                        {status !== 'rejected' && canReject && (
                            <button
                                onClick={() => onReject({ id: employer.id, role: 'employer' })}
                                disabled={actionLoading === employer.id}
                                className="btn-danger-soft flex-1 sm:flex-none"
                            >
                                <XCircle className="w-4 h-4" />
                                Reject
                            </button>
                        )}
                        {status === 'approved' && (
                            <span className="text-emerald-700 font-medium flex items-center gap-1.5 text-sm">
                                <CheckCircle className="w-4 h-4" /> Employer is active{employer.verified_for_year ? ` (${employer.verified_for_year})` : ''}
                            </span>
                        )}
                        {!canApprove && !canReject && status !== 'approved' && !canDelete && (
                            <span className="text-gray-600 text-xs">View only</span>
                        )}
                        {canDelete && (
                            <button
                                onClick={() => onDelete(employer)}
                                disabled={actionLoading === employer.id}
                                className="btn-danger-soft btn-sm ml-auto"
                            >
                                <Trash2 className="w-4 h-4" />
                                Delete
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}

export { EmployerCard }
export default EmployerCard
