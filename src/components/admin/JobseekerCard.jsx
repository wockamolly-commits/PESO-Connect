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
    unreviewed: 'bg-slate-700/40 text-slate-300',
    verified: 'bg-emerald-500/15 text-emerald-400',
    rejected: 'bg-red-500/15 text-red-400',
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
        <div className="bg-slate-900/80 backdrop-blur-sm border border-slate-800 rounded-2xl overflow-hidden hover:border-slate-700 transition-colors">
            {/* Summary row */}
            <div
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:p-5 cursor-pointer"
                onClick={() => setExpandedId(isExpanded ? null : jobseeker.id)}
            >
                <div className="flex items-center gap-3 sm:gap-4 flex-1 min-w-0 w-full">
                    <div className="w-11 h-11 bg-slate-800 rounded-xl flex items-center justify-center flex-shrink-0 border border-slate-700">
                        <User className="w-5 h-5 text-blue-400" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="font-semibold text-slate-100 truncate">
                            {identityName || 'Unnamed User'}
                        </h3>
                        <p className="text-sm text-slate-500 truncate">
                            {jobseeker.email} &bull; {((jobseeker.predefined_skills?.length || 0) + (jobseeker.skills?.length || 0))} skill(s)
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 sm:flex-shrink-0">
                    {jobseeker.profile_modified_since_verification && status === 'verified' && (
                        <PendingReverificationBadge />
                    )}
                    <span className={`px-3 py-1 rounded-lg text-xs font-semibold ${CREDENTIAL_STYLES[credentialsStatus] || CREDENTIAL_STYLES.unreviewed}`}>
                        Credentials: {credentialsStatus.charAt(0).toUpperCase() + credentialsStatus.slice(1)}
                    </span>
                    <span className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold ${
                        status === 'pending'
                            ? 'bg-amber-500/15 text-amber-400'
                            : status === 'verified'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-red-500/15 text-red-400'
                    }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${
                            status === 'pending'
                                ? 'bg-amber-400' : status === 'verified'
                                    ? 'bg-emerald-400' : 'bg-red-400'
                        }`} />
                        {status.charAt(0).toUpperCase() + status.slice(1)}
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
                        {/* Personal Information */}
                        <div>
                            <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2 text-sm">
                                <User className="w-4 h-4 text-indigo-400" />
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
                                        <span className="text-slate-500 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-slate-200 capitalize text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Employment Preferences */}
                        <div>
                            <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2 text-sm">
                                <Briefcase className="w-4 h-4 text-indigo-400" />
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
                                        <span className="text-slate-500 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-slate-200 capitalize text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Education */}
                        <div>
                            <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2 text-sm">
                                <GraduationCap className="w-4 h-4 text-indigo-400" />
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
                                        <span className="text-slate-500 flex-shrink-0">{label}</span>
                                        <span className="font-medium text-slate-200 text-right min-w-0 break-words">{val || '\u2014'}</span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Skills */}
                        <div>
                            <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2 text-sm">
                                <Award className="w-4 h-4 text-indigo-400" />
                                Skills & Certifications
                            </h4>
                            <div className="space-y-3">
                                {(() => {
                                    const predefined = jobseeker.predefined_skills || []
                                    const custom = jobseeker.skills || []
                                    const allSkills = [...predefined, ...custom]
                                    return allSkills.length > 0 ? (
                                        <div>
                                            <p className="text-xs text-slate-500 mb-2">Skills:</p>
                                            <div className="flex flex-wrap gap-1.5">
                                                {allSkills.map((skill, i) => (
                                                    <span key={i} className="px-2 py-1 bg-blue-500/15 text-blue-400 rounded text-xs">
                                                        {skill}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <p className="text-sm text-slate-500">No skills listed</p>
                                    )
                                })()}
                                {jobseeker.professional_licenses && jobseeker.professional_licenses.length > 0 && (
                                    <div>
                                        <p className="text-xs text-slate-500 mb-2">Professional Licenses:</p>
                                        <div className="space-y-1.5">
                                            {jobseeker.professional_licenses.map((lic, i) => (
                                                <div key={i} className="px-2.5 py-1.5 bg-violet-500/10 border border-violet-500/20 rounded text-xs text-violet-300">
                                                    <span className="font-medium">{lic.name}</span>
                                                    {lic.number && <span className="text-violet-400/70 ml-1.5">#{lic.number}</span>}
                                                    {lic.valid_until && <span className="text-slate-500 ml-1.5">· valid until {lic.valid_until}</span>}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {jobseeker.civil_service_eligibility && (
                                    <div>
                                        <p className="text-xs text-slate-500 mb-2">Civil Service Eligibility:</p>
                                        <div className="px-2.5 py-1.5 bg-amber-500/10 border border-amber-500/20 rounded text-xs text-amber-300">
                                            {jobseeker.civil_service_eligibility}
                                            {jobseeker.civil_service_date && (
                                                <span className="text-slate-500 ml-1.5">· {jobseeker.civil_service_date}</span>
                                            )}
                                        </div>
                                    </div>
                                )}
                                {jobseeker.vocational_training && jobseeker.vocational_training.length > 0 && (
                                    <div>
                                        <p className="text-xs text-slate-500 mb-2">Vocational / TESDA Training:</p>
                                        <div className="space-y-1.5">
                                            {jobseeker.vocational_training.map((t, i) => (
                                                <div key={i} className="px-2.5 py-1.5 bg-green-500/10 border border-green-500/20 rounded text-xs text-green-300">
                                                    <span className="font-medium">{t.course}</span>
                                                    {t.institution && <span className="text-slate-400 ml-1.5">· {t.institution}</span>}
                                                    {t.certificate_level && <span className="text-green-400/70 ml-1.5">({t.certificate_level})</span>}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {jobseeker.portfolio_url && (
                                    <div>
                                        <p className="text-xs text-slate-500 mb-2">Portfolio:</p>
                                        <a
                                            href={/^https?:\/\//i.test(jobseeker.portfolio_url) ? jobseeker.portfolio_url : '#'}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-500/15 text-purple-400 rounded-lg text-xs hover:bg-purple-500/25 transition-colors"
                                        >
                                            <FileText className="w-3 h-3" />
                                            View Portfolio
                                            <ChevronRight className="w-3 h-3" />
                                        </a>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Work Experience */}
                    {jobseeker.work_experiences && jobseeker.work_experiences.length > 0 && (
                        <div className="mt-6">
                            <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2 text-sm">
                                <Briefcase className="w-4 h-4 text-indigo-400" />
                                Work Experience
                            </h4>
                            <div className="space-y-3">
                                {jobseeker.work_experiences.map((exp, i) => (
                                    <div key={i} className="p-3 bg-slate-800/60 border border-slate-700/50 rounded-lg">
                                        <p className="font-medium text-slate-200 text-sm">{exp.position}</p>
                                        <p className="text-sm text-slate-400">{exp.company}</p>
                                        <p className="text-xs text-slate-500 mt-1">{exp.duration}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Documents */}
                    <div className="mt-6">
                        <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2 text-sm">
                            <FileText className="w-4 h-4 text-indigo-400" />
                            Uploaded Documents
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {/* Resume */}
                            {jobseeker.resume_url ? (
                                <button
                                    onClick={handleResumeClick}
                                    className="group p-3 bg-slate-800/60 border border-slate-700/50 rounded-xl hover:border-indigo-500/30 hover:bg-slate-800 transition-all text-left"
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2">
                                            <FileText className="w-4 h-4 text-indigo-400" />
                                            <span className="text-sm text-slate-300 font-medium">Resume/CV</span>
                                        </div>
                                        <Maximize2 className="w-4 h-4 text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                                    </div>
                                    <p className="text-xs text-slate-500">Click to view</p>
                                </button>
                            ) : (
                                <div className="flex items-center gap-3 p-3 bg-slate-800/30 border border-slate-800 rounded-xl">
                                    <FileText className="w-5 h-5 text-slate-600" />
                                    <span className="text-sm text-slate-500">Resume &mdash; not uploaded</span>
                                </div>
                            )}

                            {/* Vocational / TESDA training certificates */}
                            {(jobseeker.vocational_training || []).filter(t => t.certificate_path).length > 0 && (
                                <div className="p-3 bg-slate-800/60 border border-slate-700/50 rounded-xl">
                                    <div className="flex items-center gap-2 mb-2">
                                        <FileText className="w-4 h-4 text-green-400" />
                                        <span className="text-sm text-slate-300 font-medium">
                                            Training Certificates ({(jobseeker.vocational_training || []).filter(t => t.certificate_path).length})
                                        </span>
                                    </div>
                                    <div className="space-y-1">
                                        {(jobseeker.vocational_training || []).filter(t => t.certificate_path).map((t, i) => (
                                            <button
                                                key={i}
                                                onClick={(e) => handleCertPathClick(e, t.certificate_path, t.course || `Training Certificate ${i + 1}`)}
                                                className="text-xs text-indigo-400 hover:text-indigo-300 hover:underline block text-left py-1.5 sm:py-0"
                                            >
                                                {t.course || `Training Certificate ${i + 1}`}
                                                {t.certificate_level && <span className="text-slate-500 ml-1">({t.certificate_level})</span>}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Legacy certification uploads */}
                            {(jobseeker.certificate_urls || []).length > 0 && (
                                <div className="p-3 bg-slate-800/60 border border-slate-700/50 rounded-xl">
                                    <div className="flex items-center gap-2 mb-2">
                                        <FileText className="w-4 h-4 text-green-400" />
                                        <span className="text-sm text-slate-300 font-medium">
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
                                                className="text-xs text-indigo-400 hover:text-indigo-300 hover:underline block text-left py-1.5 sm:py-0"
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
                                    className="group p-3 bg-slate-800/60 border border-slate-700/50 rounded-xl hover:border-amber-500/30 hover:bg-slate-800 transition-all text-left w-full"
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2">
                                            <FileText className="w-4 h-4 text-amber-400" />
                                            <span className="text-sm text-slate-300 font-medium">Civil Service Certificate</span>
                                        </div>
                                        <Maximize2 className="w-4 h-4 text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                                    </div>
                                    <p className="text-xs text-slate-500">Click to view</p>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Credentials rejection reason */}
                    {credentialsStatus === 'rejected' && jobseeker.credentials_rejection_reason && (
                        <div className="mt-4 p-4 bg-red-500/10 border border-red-500/20 rounded-xl">
                            <p className="text-sm text-red-300">
                                <strong className="text-red-400">Credentials rejected:</strong> {jobseeker.credentials_rejection_reason}
                            </p>
                        </div>
                    )}

                    {/* Rejection reason */}
                    {status === 'rejected' && jobseeker.rejection_reason && (
                        <div className="mt-4 p-4 bg-red-500/10 border border-red-500/20 rounded-xl">
                            <p className="text-sm text-red-300">
                                <strong className="text-red-400">Rejection Reason:</strong> {jobseeker.rejection_reason}
                            </p>
                        </div>
                    )}

                    {/* Timestamps */}
                    <div className="mt-4 text-xs text-slate-600">
                        Registered: {jobseeker.created_at ? new Date(jobseeker.created_at).toLocaleString() : '\u2014'}
                        {jobseeker.updated_at && ` \u2022 Updated: ${new Date(jobseeker.updated_at).toLocaleString()}`}
                    </div>

                    {/* Actions: credentials review (identity is reviewed in Identity Verification) */}
                    <div className="mt-5 pt-4 border-t border-slate-800 flex flex-wrap items-center gap-3">
                        {credentialsStatus !== 'verified' && canApprove && (
                            <button
                                onClick={() => review('approve')}
                                disabled={reviewing}
                                className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 transition-colors font-medium text-sm disabled:opacity-50"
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
                                className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-red-600/80 text-white rounded-xl hover:bg-red-500 transition-colors font-medium text-sm disabled:opacity-50"
                            >
                                <XCircle className="w-4 h-4" />
                                Reject credentials
                            </button>
                        )}
                        {credentialsStatus === 'verified' && (
                            <span className="text-emerald-400 font-medium flex items-center gap-1.5 text-sm">
                                <CheckCircle className="w-4 h-4" /> Credentials verified
                            </span>
                        )}
                        {!canApprove && !canReject && credentialsStatus !== 'verified' && !canDelete && (
                            <span className="text-slate-500 text-xs">View only</span>
                        )}
                        {canDelete && (
                            <button
                                onClick={() => onDelete(jobseeker)}
                                disabled={reviewing}
                                className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] ml-auto text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-colors text-sm font-medium disabled:opacity-50"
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
