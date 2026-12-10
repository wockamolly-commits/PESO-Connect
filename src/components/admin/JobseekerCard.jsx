import { useState } from 'react'
import { toast } from 'sonner'
import {
    User, FileText, Maximize2,
    ChevronDown, ChevronUp, CheckCircle, XCircle, Loader2,
    Briefcase, GraduationCap, Award, ChevronRight, Trash2
} from 'lucide-react'
import PendingReverificationBadge from '../common/PendingReverificationBadge'
import { getCertificateSignedUrl } from '../../utils/certificateUtils'
import { getResumeSignedUrl } from '../../utils/resumeUtils'
import { reviewCredentials } from '../../services/adminKycService'
import { RejectModal } from './RejectModal'

const CREDENTIAL_STYLES = {
    unreviewed: 'badge-neutral',
    verified: 'badge-success',
    rejected: 'badge-error',
}

const firstPresentValue = (...values) =>
    values
        .map(value => String(value ?? '').trim())
        .find(Boolean) || ''

const JobseekerCard = ({
    jobseeker,
    expandedId,
    setExpandedId,
    onViewDocument,
    onReviewed,
    canApprove = true,
    canReject = true,
    canDelete = false,
    onDelete,
}) => {
    const isExpanded = expandedId === jobseeker.id
    const status = jobseeker.jobseeker_status || 'pending'
    const credentialsStatus = jobseeker.credentials_status || 'unreviewed'
    const [reviewing, setReviewing] = useState(false)
    const [rejectTarget, setRejectTarget] = useState(null)
    const [rejectReason, setRejectReason] = useState('')

    // Credentials review goes through admin_review_credentials, which checks
    // approve_jobseekers / reject_jobseekers server-side and writes the audit log.
    const review = async (action, reason = null) => {
        setReviewing(true)
        try {
            await reviewCredentials(jobseeker.id, action, reason)
            toast.success(action === 'approve' ? 'Credentials approved.' : 'Credentials rejected.')
            setRejectTarget(null)
            setRejectReason('')
            onReviewed?.(jobseeker.id, action)
        } catch (err) {
            toast.error(`Failed to ${action} credentials`, {
                description: err?.message || 'Please try again or contact a super-admin.',
            })
        } finally {
            setReviewing(false)
        }
    }
    const identityName = firstPresentValue(jobseeker.display_name, jobseeker.full_name, jobseeker.name)

    const handleCertPathClick = async (e, path, title) => {
        e.stopPropagation()
        try {
            const url = await getCertificateSignedUrl(path)
            if (url) onViewDocument(url, title)
        } catch {
            // path may be stale or bucket policy missing — silently ignore
        }
    }

    const handleResumeClick = async (e) => {
        e.stopPropagation()
        try {
            const url = await getResumeSignedUrl(jobseeker.resume_url)
            if (url) onViewDocument(url, `Resume - ${identityName || 'Jobseeker'}`)
        } catch {
            // Ignore stale paths; the admin can request a fresh upload.
        }
    }

    return (
        <div className="bg-white border border-gray-200 rounded-2xl shadow-card overflow-hidden hover:border-gray-300 transition-colors">
            {/* Summary row */}
            <div
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:p-5 cursor-pointer hover:bg-gray-50 rounded-2xl transition-colors"
                onClick={() => setExpandedId(isExpanded ? null : jobseeker.id)}
                role="button"
                tabIndex={0}
                aria-expanded={isExpanded}
                onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setExpandedId(isExpanded ? null : jobseeker.id)
                    }
                }}
            >
                <div className="flex items-center gap-3 sm:gap-4 flex-1 min-w-0 w-full">
                    <div className="w-11 h-11 bg-primary-50 rounded-xl flex items-center justify-center flex-shrink-0 border border-primary-100">
                        <User className="w-5 h-5 text-primary-700" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="font-semibold text-gray-900 truncate">
                            {identityName || 'Unnamed User'}
                        </h3>
                        <p className="text-sm text-gray-600 truncate">
                            {jobseeker.email} &bull; {((jobseeker.predefined_skills?.length || 0) + (jobseeker.skills?.length || 0))} skill(s)
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 sm:flex-shrink-0">
                    {jobseeker.profile_modified_since_verification && status === 'verified' && (
                        <PendingReverificationBadge />
                    )}
                    <span className={`badge ${CREDENTIAL_STYLES[credentialsStatus] || CREDENTIAL_STYLES.unreviewed}`}>
                        Credentials: {credentialsStatus.charAt(0).toUpperCase() + credentialsStatus.slice(1)}
                    </span>
                    <span className={`badge ${
                        status === 'pending'
                            ? 'badge-warning'
                            : status === 'verified'
                                ? 'badge-success'
                                : 'badge-error'
                    }`}>
                        <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${
                            status === 'pending'
                                ? 'bg-amber-500' : status === 'verified'
                                    ? 'bg-emerald-500' : 'bg-danger-500'
                        }`} />
                        {status.charAt(0).toUpperCase() + status.slice(1)}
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
                        {/* Personal Information */}
                        <div>
                            <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2 text-sm">
                                <User className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                Personal Information
                            </h4>
                            <div className="space-y-2.5 text-sm">
                                {[
                                    ['Full Name', identityName],
                                    ['Date of Birth', jobseeker.date_of_birth],
                                    ['Address', `${jobseeker.barangay || ''}, ${jobseeker.city || ''}, ${jobseeker.province || ''}`.trim().replace(/^,\s*|,\s*$/g, '') || '\u2014'],
                                    ['Mobile', jobseeker.mobile_number],
                                    ['Contact Method', jobseeker.preferred_contact_method],
                                ].map(([label, val], i) => (
                                    <div key={i} className="flex justify-between items-start gap-3">
                                        <span className="text-gray-600 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-gray-900 capitalize text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Employment Preferences */}
                        <div>
                            <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2 text-sm">
                                <Briefcase className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                Employment Preferences
                            </h4>
                            <div className="space-y-2.5 text-sm">
                                {[
                                    ['Job Type', jobseeker.preferred_job_type?.join(', ') || '\u2014'],
                                    ['Location', (jobseeker.preferred_local_locations || []).filter(Boolean).join(', ') || '\u2014'],
                                    ['Salary Range', jobseeker.expected_salary_min && jobseeker.expected_salary_max ? `\u20B1${jobseeker.expected_salary_min} - \u20B1${jobseeker.expected_salary_max}` : '\u2014'],
                                    ['Willing to Relocate', jobseeker.willing_to_relocate === 'yes' ? 'Yes' : 'No'],
                                ].map(([label, val], i) => (
                                    <div key={i} className="flex justify-between items-start gap-3">
                                        <span className="text-gray-600 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-gray-900 capitalize text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Education */}
                        <div>
                            <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2 text-sm">
                                <GraduationCap className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                Educational Background
                            </h4>
                            <div className="space-y-2.5 text-sm">
                                {[
                                    ['Highest Education', jobseeker.highest_education],
                                    ['School', jobseeker.school_name],
                                    ['Course/Field', jobseeker.course_or_field],
                                    ['Year Graduated', jobseeker.year_graduated],
                                ].map(([label, val], i) => (
                                    <div key={i} className="flex justify-between items-start gap-3">
                                        <span className="text-gray-600 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-gray-900 text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Skills */}
                        <div>
                            <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2 text-sm">
                                <Award className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                Skills & Certifications
                            </h4>
                            <div className="space-y-3">
                                {(() => {
                                    const predefined = jobseeker.predefined_skills || []
                                    const custom = jobseeker.skills || []
                                    const allSkills = [...predefined, ...custom]
                                    return allSkills.length > 0 ? (
                                        <div>
                                            <p className="text-xs text-gray-600 mb-2">Skills:</p>
                                            <div className="flex flex-wrap gap-1.5">
                                                {allSkills.map((skill, i) => (
                                                    <span key={i} className="badge badge-info">
                                                        {skill}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <p className="text-sm text-gray-600">No skills listed</p>
                                    )
                                })()}
                                {jobseeker.professional_licenses && jobseeker.professional_licenses.length > 0 && (
                                    <div>
                                        <p className="text-xs text-gray-600 mb-2">Professional Licenses:</p>
                                        <div className="space-y-1.5">
                                            {jobseeker.professional_licenses.map((lic, i) => (
                                                <div key={i} className="px-2.5 py-1.5 bg-accent-50 border border-accent-200 rounded-lg text-xs text-accent-900">
                                                    <span className="font-medium">{lic.name}</span>
                                                    {lic.number && <span className="text-accent-800 ml-1.5">#{lic.number}</span>}
                                                    {lic.valid_until && <span className="text-gray-600 ml-1.5">· valid until {lic.valid_until}</span>}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {jobseeker.civil_service_eligibility && (
                                    <div>
                                        <p className="text-xs text-gray-600 mb-2">Civil Service Eligibility:</p>
                                        <div className="px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                                            {jobseeker.civil_service_eligibility}
                                            {jobseeker.civil_service_date && (
                                                <span className="text-gray-600 ml-1.5">· {jobseeker.civil_service_date}</span>
                                            )}
                                        </div>
                                    </div>
                                )}
                                {jobseeker.vocational_training && jobseeker.vocational_training.length > 0 && (
                                    <div>
                                        <p className="text-xs text-gray-600 mb-2">Vocational / TESDA Training:</p>
                                        <div className="space-y-1.5">
                                            {jobseeker.vocational_training.map((t, i) => (
                                                <div key={i} className="px-2.5 py-1.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                                                    <span className="font-medium">{t.course}</span>
                                                    {t.institution && <span className="text-gray-600 ml-1.5">· {t.institution}</span>}
                                                    {t.certificate_level && <span className="text-emerald-700 ml-1.5">({t.certificate_level})</span>}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {jobseeker.portfolio_url && (
                                    <div>
                                        <p className="text-xs text-gray-600 mb-2">Portfolio:</p>
                                        <a
                                            href={/^https?:\/\//i.test(jobseeker.portfolio_url) ? jobseeker.portfolio_url : '#'}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="btn-secondary btn-sm"
                                        >
                                            <FileText className="w-4 h-4" aria-hidden="true" />
                                            View Portfolio
                                            <ChevronRight className="w-4 h-4" aria-hidden="true" />
                                        </a>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Work Experience */}
                    {jobseeker.work_experiences && jobseeker.work_experiences.length > 0 && (
                        <div className="mt-6">
                            <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2 text-sm">
                                <Briefcase className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                Work Experience
                            </h4>
                            <div className="space-y-3">
                                {jobseeker.work_experiences.map((exp, i) => (
                                    <div key={i} className="p-3 bg-gray-50 border border-gray-200 rounded-lg">
                                        <p className="font-medium text-gray-900 text-sm">{exp.position}</p>
                                        <p className="text-sm text-gray-700">{exp.company}</p>
                                        <p className="text-xs text-gray-600 mt-1">{exp.duration}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Documents */}
                    <div className="mt-6">
                        <h4 className="font-semibold text-gray-900 mb-3 flex items-center gap-2 text-sm">
                            <FileText className="w-4 h-4 text-primary-700" aria-hidden="true" />
                            Uploaded Documents
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {/* Resume */}
                            {jobseeker.resume_url ? (
                                <button
                                    onClick={handleResumeClick}
                                    className="group p-3 bg-white border border-gray-200 rounded-xl shadow-xs hover:border-primary-300 hover:bg-primary-50/40 transition-colors text-left"
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2">
                                            <FileText className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                            <span className="text-sm text-gray-800 font-medium">Resume/CV</span>
                                        </div>
                                        <Maximize2 className="w-4 h-4 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                                    </div>
                                    <p className="text-xs text-gray-600">Click to view</p>
                                </button>
                            ) : (
                                <div className="flex items-center gap-3 p-3 bg-gray-50 border border-dashed border-gray-300 rounded-xl">
                                    <FileText className="w-5 h-5 text-gray-400" aria-hidden="true" />
                                    <span className="text-sm text-gray-600">Resume &mdash; not uploaded</span>
                                </div>
                            )}

                            {/* Vocational / TESDA training certificates */}
                            {(jobseeker.vocational_training || []).filter(t => t.certificate_path).length > 0 && (
                                <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl">
                                    <div className="flex items-center gap-2 mb-2">
                                        <FileText className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                                        <span className="text-sm text-gray-800 font-medium">
                                            Training Certificates ({(jobseeker.vocational_training || []).filter(t => t.certificate_path).length})
                                        </span>
                                    </div>
                                    <div className="space-y-1">
                                        {(jobseeker.vocational_training || []).filter(t => t.certificate_path).map((t, i) => (
                                            <button
                                                key={i}
                                                onClick={(e) => handleCertPathClick(e, t.certificate_path, t.course || `Training Certificate ${i + 1}`)}
                                                className="link text-xs block text-left py-1.5 sm:py-0.5"
                                            >
                                                {t.course || `Training Certificate ${i + 1}`}
                                                {t.certificate_level && <span className="text-gray-600 ml-1">({t.certificate_level})</span>}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Legacy certification uploads */}
                            {(jobseeker.certificate_urls || []).length > 0 && (
                                <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl">
                                    <div className="flex items-center gap-2 mb-2">
                                        <FileText className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                                        <span className="text-sm text-gray-800 font-medium">
                                            Certificates ({jobseeker.certificate_urls.length})
                                        </span>
                                    </div>
                                    <div className="space-y-1">
                                        {(jobseeker.certificate_urls || []).map((cert, i) => (
                                            <button
                                                key={i}
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    onViewDocument(cert.data, cert.name || `Certificate ${i + 1}`)
                                                }}
                                                className="link text-xs block text-left py-1.5 sm:py-0.5"
                                            >
                                                {cert.name || `Certificate ${i + 1}`}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Civil service eligibility certificate */}
                            {jobseeker.civil_service_cert_path && (
                                <button
                                    onClick={(e) => handleCertPathClick(e, jobseeker.civil_service_cert_path, `Civil Service Certificate — ${jobseeker.civil_service_eligibility || ''}`)}
                                    className="group p-3 bg-white border border-gray-200 rounded-xl shadow-xs hover:border-amber-300 hover:bg-amber-50/50 transition-colors text-left w-full"
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2">
                                            <FileText className="w-4 h-4 text-amber-700" aria-hidden="true" />
                                            <span className="text-sm text-gray-800 font-medium">Civil Service Certificate</span>
                                        </div>
                                        <Maximize2 className="w-4 h-4 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true" />
                                    </div>
                                    <p className="text-xs text-gray-600">Click to view</p>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Credentials rejection reason */}
                    {credentialsStatus === 'rejected' && jobseeker.credentials_rejection_reason && (
                        <div className="mt-4 alert-error">
                            <p>
                                <strong className="font-semibold">Credentials rejected:</strong> {jobseeker.credentials_rejection_reason}
                            </p>
                        </div>
                    )}

                    {/* Rejection reason */}
                    {status === 'rejected' && jobseeker.rejection_reason && (
                        <div className="mt-4 alert-error">
                            <p>
                                <strong className="font-semibold">Rejection Reason:</strong> {jobseeker.rejection_reason}
                            </p>
                        </div>
                    )}

                    {/* Timestamps */}
                    <div className="mt-4 text-xs text-gray-600">
                        Registered: {jobseeker.created_at ? new Date(jobseeker.created_at).toLocaleString() : '\u2014'}
                        {jobseeker.updated_at && ` \u2022 Updated: ${new Date(jobseeker.updated_at).toLocaleString()}`}
                    </div>

                    {/* Actions: credentials review (identity is reviewed in Identity Verification) */}
                    <div className="mt-5 pt-4 border-t border-gray-200 flex flex-wrap items-center gap-3">
                        {credentialsStatus !== 'verified' && canApprove && (
                            <button
                                onClick={() => review('approve')}
                                disabled={reviewing}
                                aria-busy={reviewing}
                                className="btn-success flex-1 sm:flex-none"
                            >
                                {reviewing ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <CheckCircle className="w-4 h-4" />
                                )}
                                Approve credentials
                            </button>
                        )}
                        {credentialsStatus !== 'rejected' && canReject && (
                            <button
                                onClick={() => { setRejectReason(''); setRejectTarget({ id: jobseeker.id, role: 'jobseeker' }) }}
                                disabled={reviewing}
                                className="btn-danger-soft flex-1 sm:flex-none"
                            >
                                <XCircle className="w-4 h-4" />
                                Reject credentials
                            </button>
                        )}
                        {credentialsStatus === 'verified' && (
                            <span className="text-emerald-700 font-medium flex items-center gap-1.5 text-sm">
                                <CheckCircle className="w-4 h-4" /> Credentials verified
                            </span>
                        )}
                        {!canApprove && !canReject && credentialsStatus !== 'verified' && !canDelete && (
                            <span className="text-gray-600 text-xs">View only</span>
                        )}
                        {canDelete && (
                            <button
                                onClick={() => onDelete(jobseeker)}
                                disabled={reviewing}
                                className="btn-danger-soft btn-sm ml-auto"
                            >
                                <Trash2 className="w-4 h-4" />
                                Delete
                            </button>
                        )}
                    </div>
                </div>
            )}

            <RejectModal
                showRejectModal={rejectTarget}
                title="Reject credentials"
                requireReason
                rejectReason={rejectReason}
                setRejectReason={setRejectReason}
                onReject={() => {
                    if (!rejectReason.trim()) return
                    review('reject', rejectReason)
                }}
                onClose={() => { setRejectTarget(null); setRejectReason('') }}
                actionLoading={reviewing ? jobseeker.id : ''}
            />
        </div>
    )
}

export { JobseekerCard }
export default JobseekerCard
