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
        <div className="bg-slate-900/80 backdrop-blur-sm border border-slate-800 rounded-2xl overflow-hidden hover:border-slate-700 transition-colors">
            {/* Summary row */}
            <div
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:p-5 cursor-pointer"
                onClick={() => setExpandedId(isExpanded ? null : employer.id)}
            >
                <div className="flex items-center gap-3 sm:gap-4 flex-1 min-w-0 w-full">
                    <div className="w-11 h-11 bg-slate-800 rounded-xl flex items-center justify-center flex-shrink-0 border border-slate-700">
                        <Building2 className="w-5 h-5 text-indigo-400" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="font-semibold text-slate-100 truncate">
                            {employer.company_name || employer.name || 'Unnamed Business'}
                        </h3>
                        <p className="text-sm text-slate-500 truncate">
                            {employer.representative_name || employer.name} &bull; {employer.email}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 sm:flex-shrink-0">
                    {employer.profile_modified_since_verification && employer.is_verified && (
                        <PendingReverificationBadge />
                    )}
                    <span className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold ${
                        status === 'pending'
                            ? 'bg-amber-500/15 text-amber-400'
                            : status === 'approved'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : status === 'expired'
                                    ? 'bg-orange-500/15 text-orange-400'
                                    : 'bg-red-500/15 text-red-400'
                    }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${
                            status === 'pending'
                                ? 'bg-amber-400' : status === 'approved'
                                    ? 'bg-emerald-400' : status === 'expired'
                                        ? 'bg-orange-400' : 'bg-red-400'
                        }`} />
                        {status === 'expired' ? 'Expired' : status.charAt(0).toUpperCase() + status.slice(1)}
                    </span>
                    {isExpanded
                        ? <ChevronUp className="w-5 h-5 text-slate-600 ml-auto sm:ml-0" />
                        : <ChevronDown className="w-5 h-5 text-slate-600 ml-auto sm:ml-0" />
                    }
                </div>
            </div>

            {/* Expanded details */}
            {isExpanded && (
                <div className="px-4 sm:px-5 pb-5 border-t border-slate-800 pt-5 animate-fade-in">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Business Info */}
                        <div>
                            <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2 text-sm">
                                <Building2 className="w-4 h-4 text-indigo-400" />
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
                                        <span className="text-slate-500 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-slate-200 capitalize text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                                <div>
                                    <span className="text-slate-500">Address</span>
                                    <p className="font-medium text-slate-200 mt-1 break-words">{addressDisplay || '\u2014'}</p>
                                </div>
                            </div>
                        </div>

                        {/* Representative & Contact */}
                        <div>
                            <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2 text-sm">
                                <User className="w-4 h-4 text-indigo-400" />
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
                                        <span className="text-slate-500 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-slate-200 capitalize text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Identity documents are reviewed in Identity Verification (KYC). */}
                    <div className="mt-6 flex items-start sm:items-center gap-2 text-sm text-slate-500">
                        <FileText className="w-4 h-4 text-slate-600 flex-shrink-0 mt-0.5 sm:mt-0" />
                        Identity and business documents are reviewed in Identity Verification.
                    </div>

                    {/* Agreements */}
                    <div className="mt-6">
                        <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2 text-sm">
                            <Shield className="w-4 h-4 text-indigo-400" />
                            Agreements
                        </h4>
                        <div className="flex flex-wrap gap-2">
                            {[
                                ['Terms & Conditions', employer.terms_accepted],
                                ['PESO Consent', employer.peso_consent],
                                ['Labor Compliance', employer.labor_compliance],
                            ].map(([label, accepted], i) => (
                                <span key={i} className={`px-3 py-1 rounded-lg text-xs font-medium ${accepted ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'
                                    }`}>
                                    {accepted ? '\u2713' : '\u2717'} {label}
                                </span>
                            ))}
                        </div>
                    </div>

                    {/* Rejection reason */}
                    {status === 'rejected' && employer.rejection_reason && (
                        <div className="mt-4 p-4 bg-red-500/10 border border-red-500/20 rounded-xl">
                            <p className="text-sm text-red-300">
                                <strong className="text-red-400">Rejection Reason:</strong> {employer.rejection_reason}
                            </p>
                        </div>
                    )}

                    {/* Timestamps */}
                    <div className="mt-4 text-xs text-slate-600">
                        Registered: {employer.created_at ? new Date(employer.created_at).toLocaleString() : '\u2014'}
                        {employer.updated_at && ` \u2022 Updated: ${new Date(employer.updated_at).toLocaleString()}`}
                    </div>

                    {/* Expiry info */}
                    {status === 'expired' && employer.verification_expired_at && (
                        <div className="mt-4 p-4 bg-orange-500/10 border border-orange-500/20 rounded-xl">
                            <p className="text-sm text-orange-300">
                                <strong className="text-orange-400">Verification Expired:</strong>{' '}
                                {employer.verified_for_year ? `Previously verified for ${employer.verified_for_year}.` : 'Verification expired.'}{' '}
                                Expired on {new Date(employer.verification_expired_at).toLocaleDateString()}.
                            </p>
                        </div>
                    )}

                    {/* Actions */}
                    <div className="mt-5 pt-4 border-t border-slate-800 flex flex-wrap items-center gap-3">
                        {status !== 'approved' && canApprove && (
                            <button
                                onClick={() => onApprove(employer.id, 'employer')}
                                disabled={actionLoading === employer.id}
                                className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 transition-colors font-medium text-sm disabled:opacity-50"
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
                                className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-red-600/80 text-white rounded-xl hover:bg-red-500 transition-colors font-medium text-sm disabled:opacity-50"
                            >
                                <XCircle className="w-4 h-4" />
                                Reject
                            </button>
                        )}
                        {status === 'approved' && (
                            <span className="text-emerald-400 font-medium flex items-center gap-1.5 text-sm">
                                <CheckCircle className="w-4 h-4" /> Employer is active{employer.verified_for_year ? ` (${employer.verified_for_year})` : ''}
                            </span>
                        )}
                        {!canApprove && !canReject && status !== 'approved' && !canDelete && (
                            <span className="text-slate-500 text-xs">View only</span>
                        )}
                        {canDelete && (
                            <button
                                onClick={() => onDelete(employer)}
                                disabled={actionLoading === employer.id}
                                className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] ml-auto text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-colors text-sm font-medium disabled:opacity-50"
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
