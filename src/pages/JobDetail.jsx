import { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { supabase } from '../config/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useJobDetailMatch } from '../hooks/useJobMatching'
import {
    MapPin,
    Clock,
    ArrowLeft,
    CheckCircle,
    AlertCircle,
    Loader2,
    Send,
    Info,
    User,
    MessageSquare,
    Sparkles,
    Bookmark
} from 'lucide-react'
import ResumeUpload from '../components/common/ResumeUpload'
import ResumeLink from '../components/common/ResumeLink'
import EmployerAvatar from '../components/EmployerAvatar'
import { insertNotification } from '../services/notificationService'
import { XCircle } from 'lucide-react'
import { getEmployerDisplayName } from '../utils/employerBranding'
import KycStatusNotice from '../components/kyc/KycStatusNotice'
import { isKycBlocking, KYC_APPLY_BLOCKED_COPY } from '../utils/kycStatusCopy'

const getAllSkills = (userData) => [...(userData?.predefined_skills || []), ...(userData?.skills || [])]

const normalizeTextKey = (value) => String(value || '').trim().toLowerCase()

const uniqueStrings = (values = []) => {
    const seen = new Set()
    return values.filter((value) => {
        const key = normalizeTextKey(value)
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
    })
}

const uniqueBy = (values = [], getKey) => {
    const seen = new Set()
    return values.filter((value) => {
        const key = getKey(value)
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
    })
}

const formatMatchedSkillSource = (label, matchedSkill) => {
    const normalizedLabel = normalizeTextKey(label)
    const normalizedMatchedSkill = normalizeTextKey(matchedSkill)
    if (!normalizedMatchedSkill || normalizedMatchedSkill === normalizedLabel) return label
    return `${label} (from ${matchedSkill})`
}

const JobDetail = () => {
    const { id } = useParams()
    const navigate = useNavigate()
    const { currentUser, userData, isVerified, isEmailVerified, isJobseeker } = useAuth()

    const [job, setJob] = useState(null)
    const [loading, setLoading] = useState(true)
    const [applying, setApplying] = useState(false)
    const [hasApplied, setHasApplied] = useState(false)
    const [showApplyForm, setShowApplyForm] = useState(false)
    const [justification, setJustification] = useState('')
    const [coverLetter, setCoverLetter] = useState('')
    const [applicationResumeUrl, setApplicationResumeUrl] = useState('')
    const [useProfileResume, setUseProfileResume] = useState(true)
    const [error, setError] = useState('')
    const [success, setSuccess] = useState(false)
    const [showConfirmModal, setShowConfirmModal] = useState(false)
    const [isSaved, setIsSaved] = useState(false)

    const {
        matchData,
        loading: loadingMatchScore,
        error: matchError,
        refetch,
        loadingExplanation,
        loadExplanation,
    } = useJobDetailMatch({ job, currentUser, userData, isJobseeker })

    const matchingSkills = uniqueStrings(matchData?.matchingSkills || [])
    const relatedSkills = uniqueStrings(matchData?.relatedSkills || [])
    const missingSkills = uniqueStrings(matchData?.missingSkills || [])
    const strongMatches = uniqueBy(
        (matchData?.skillBreakdown?.filter(sb =>
            sb.tier === 'required' && sb.kind === 'skill' && sb.status === 'match',
        ) || []).map(sb => ({
            ...sb,
            supportingSkills: uniqueStrings([...(Array.isArray(sb.supportingSkills) ? sb.supportingSkills : []), sb.matchedSkill].filter(Boolean)),
            displayLabel: formatMatchedSkillSource(sb.label, sb.matchedSkill),
        })),
        (sb) => `${normalizeTextKey(sb?.label)}|${normalizeTextKey(sb?.matchedSkill)}|${normalizeTextKey(sb?.reason)}`,
    )
    const relatedPartials = uniqueBy(
        (matchData?.skillBreakdown?.filter(sb =>
            sb.tier === 'required' && sb.kind === 'skill' && sb.matchType === 'related',
        ) || []).map(sb => ({
            ...sb,
            supportingSkills: uniqueStrings([...(Array.isArray(sb.supportingSkills) ? sb.supportingSkills : []), sb.matchedSkill].filter(Boolean)),
        })),
        (sb) => `${normalizeTextKey(sb?.label)}|${normalizeTextKey(sb?.reason)}|${(sb?.supportingSkills || []).map(normalizeTextKey).join('|')}`,
    )
    const preferredMatches = matchData?.skillBreakdown?.filter(sb =>
        sb.tier === 'preferred' && (sb.status === 'match' || sb.status === 'partial'),
    ) || []
    useEffect(() => {
        fetchJob()
        if (currentUser) {
            checkExistingApplication()
            checkSavedStatus()
        }
    }, [id, currentUser])

    const fetchJob = async () => {
        try {
            const { data, error } = await supabase
                .from('job_postings')
                .select(`
                    *,
                    employer:users!job_postings_employer_id_fkey (
                        id,
                        name,
                        profile_photo,
                        employer_profiles (
                            company_name,
                            company_logo
                        )
                    )
                `)
                .eq('id', id)
                .maybeSingle()
            if (error) throw error
            if (data) setJob(data)
        } catch (error) {
            console.error('Error fetching job:', error)
        } finally {
            setLoading(false)
        }
    }

    const checkExistingApplication = async () => {
        try {
            const { data, error } = await supabase
                .from('applications')
                .select('id')
                .eq('job_id', id)
                .eq('user_id', currentUser.uid)
                .neq('status', 'withdrawn')
                .maybeSingle()
            if (error) throw error
            setHasApplied(!!data)
        } catch (error) {
            console.error('Error checking application:', error)
        }
    }

    const checkSavedStatus = async () => {
        try {
            const { data } = await supabase
                .from('saved_jobs')
                .select('id')
                .eq('job_id', id)
                .eq('user_id', currentUser.uid)
                .maybeSingle()
            setIsSaved(!!data)
        } catch (error) {
            console.error('Error checking saved status:', error)
        }
    }

    const toggleSaveJob = async () => {
        if (!currentUser) return
        if (isSaved) {
            setIsSaved(false)
            await supabase.from('saved_jobs').delete().eq('user_id', currentUser.uid).eq('job_id', id)
        } else {
            setIsSaved(true)
            await supabase.from('saved_jobs').insert({ user_id: currentUser.uid, job_id: id })
        }
    }

    const checkSkillMatch = () => {
        if (!job?.requirements) return false
        const userSkills = getAllSkills(userData).map(s => (typeof s === 'string' ? s : s.name).toLowerCase())
        return job.requirements.some(req =>
            userSkills.some(skill => skill.includes(req.toLowerCase()) || req.toLowerCase().includes(skill))
        )
    }

    const needsJustification = () => {
        return job?.filter_mode === 'flexible' && !checkSkillMatch()
    }

    const handleApply = async () => {
        setError('')

        if (!isEmailVerified()) {
            setError('Please verify your email address before applying for jobs.')
            return
        }

        if (!isVerified()) {
            setError(isKycBlocking(userData?.kyc_status)
                ? KYC_APPLY_BLOCKED_COPY
                : 'Your account must be verified by PESO to apply for jobs.')
            return
        }

        if (job?.filter_mode === 'strict' && !checkSkillMatch()) {
            setError('Your skills do not match the requirements for this position.')
            return
        }

        if (needsJustification() && !justification.trim()) {
            setError('Please provide a justification for applying without matching skills.')
            return
        }

        setApplying(true)

        try {
            // Re-check job status and vacancies to prevent race condition
            // (job could be closed or filled between page load and submit)
            const { data: freshJob, error: freshError } = await supabase
                .from('job_postings')
                .select('status, deadline, vacancies')
                .eq('id', id)
                .maybeSingle()
            if (freshError) throw freshError
            if (!freshJob || freshJob.status !== 'open') {
                setError('This job is no longer accepting applications.')
                setApplying(false)
                return
            }
            if ((freshJob.vacancies ?? 0) <= 0) {
                setError('This job has no remaining vacancies.')
                setApplying(false)
                return
            }
            if (freshJob.deadline && new Date(freshJob.deadline) < new Date(new Date().toDateString())) {
                setError('The application deadline for this job has passed.')
                setApplying(false)
                return
            }

            // Remove any previously withdrawn application so re-apply doesn't violate UNIQUE(job_id, user_id)
            await supabase
                .from('applications')
                .delete()
                .eq('job_id', id)
                .eq('user_id', currentUser.uid)
                .eq('status', 'withdrawn')

            // Intentional denormalization: job_title, applicant_name, applicant_email,
            // and applicant_skills are snapshots at application time for historical accuracy.
            const { data: insertedApp, error: insertError } = await supabase
                .from('applications')
                .insert({
                    job_id: id,
                    job_title: job.title,
                    user_id: currentUser.uid,
                    applicant_name: userData?.display_name || userData?.full_name || userData?.name || 'Unknown',
                    applicant_email: userData?.email || '',
                    applicant_skills: getAllSkills(userData),
                    justification_text: justification || null,
                    cover_letter: coverLetter.trim() || null,
                    resume_url: useProfileResume
                        ? (userData?.resume_url || null)
                        : (applicationResumeUrl || null),
                    status: 'pending',
                    created_at: new Date().toISOString()
                })
                .select('id')
                .single()
            if (insertError) throw insertError

            // Insert initial status history row
            try {
                await supabase.from('application_status_history').insert({
                    application_id: insertedApp.id,
                    status: 'pending',
                    changed_by: currentUser.uid
                })
            } catch (err) {
                console.error('Failed to insert status history:', err)
            }

            setSuccess(true)
            setHasApplied(true)
            setShowApplyForm(false)
            setShowConfirmModal(false)
            setApplicationResumeUrl('')
            setUseProfileResume(true)
            setCoverLetter('')

            // Send application confirmation notification to jobseeker
            try {
                await insertNotification(
                    currentUser.uid,
                    'application_submitted',
                    `Application submitted for ${job.title}`,
                    `Your application for ${job.title} has been submitted successfully. You'll be notified when the employer reviews it.`,
                    { application_id: insertedApp.id, job_id: id, job_title: job.title }
                )
            } catch (err) {
                console.error('Failed to send confirmation notification:', err)
            }

            // Notify employer about the new application
            try {
                if (job.employer_id) {
                    await insertNotification(
                        job.employer_id,
                        'new_application',
                        `New application for ${job.title}`,
                        `${userData?.display_name || userData?.full_name || userData?.name || 'A jobseeker'} applied for ${job.title}.`,
                        { application_id: insertedApp.id, job_id: id, job_title: job.title, applicant_name: userData?.display_name || userData?.full_name || userData?.name || 'Unknown' }
                    )
                }
            } catch (err) {
                console.error('Failed to send employer notification:', err)
            }

            // The two notifications above are emailed by the notifications
            // webhook (send-notification-email resolves each recipient itself).
        } catch (err) {
            console.error('Error applying:', err)
            // The DB trigger applications_guard_vacancies raises job_full /
            // job_closed with SQLSTATE 23514 when the race is lost between
            // the client-side re-check and the INSERT. Map those to a
            // specific message so the user knows what happened.
            const msg = String(err?.message || '')
            if (msg.includes('job_full')) {
                setError('This job has no remaining vacancies.')
            } else if (msg.includes('job_closed')) {
                setError('This job is no longer accepting applications.')
            } else {
                setError('Failed to submit application. Please try again.')
            }
        } finally {
            setApplying(false)
        }
    }

    const formatDate = (dateString) => {
        if (!dateString) return 'Recently'
        return new Date(dateString).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        })
    }

    if (loading) {
        return (
            <div className="min-h-screen bg-gradient-to-br from-primary-50 to-white py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
                <div className="max-w-4xl mx-auto">
                    <div className="h-4 w-24 bg-gray-200 rounded animate-pulse mb-6" />
                    <div className="card animate-pulse">
                        <div className="h-8 w-3/4 bg-gray-200 rounded mb-4" />
                        <div className="flex flex-wrap gap-3 sm:gap-4 mb-6">
                            <div className="h-5 w-32 bg-gray-200 rounded" />
                            <div className="h-5 w-24 bg-gray-200 rounded" />
                            <div className="h-5 w-28 bg-gray-200 rounded" />
                        </div>
                        <div className="space-y-3">
                            <div className="h-4 w-full bg-gray-200 rounded" />
                            <div className="h-4 w-5/6 bg-gray-200 rounded" />
                            <div className="h-4 w-4/6 bg-gray-200 rounded" />
                        </div>
                    </div>
                </div>
            </div>
        )
    }

    if (!job) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-primary-50 to-white p-4">
                <div className="card w-full max-w-md text-center">
                    <AlertCircle className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                    <h2 className="text-xl font-semibold text-gray-900 mb-2">Job Not Found</h2>
                    <p className="text-gray-600 mb-4">This job listing may have been removed or does not exist.</p>
                    <Link to="/jobs" className="btn-primary inline-block">Browse Jobs</Link>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-gradient-to-br from-primary-50 to-white pt-6 sm:pt-8 pb-28 md:pb-8 px-4 sm:px-6 lg:px-8">
            <div className="max-w-4xl mx-auto">
                {/* Back Button */}
                <button
                    onClick={() => navigate(-1)}
                    className="flex items-center gap-2 py-2 text-gray-600 hover:text-gray-900 mb-3 sm:mb-4 transition-colors"
                >
                    <ArrowLeft className="w-5 h-5" />
                    Back to listings
                </button>

                {/* Success Message */}
                {success && (
                    <div className="card bg-green-50 border-green-200 mb-4 sm:mb-6 animate-fade-in">
                        <div className="flex items-center gap-3">
                            <CheckCircle className="w-6 h-6 text-green-600 flex-shrink-0" />
                            <div className="min-w-0">
                                <p className="font-semibold text-green-800">Application Submitted!</p>
                                <p className="text-green-700 text-sm">Your application has been sent to the employer.</p>
                            </div>
                        </div>
                    </div>
                )}

                {/* Job Header */}
                <div className="card mb-4 sm:mb-6">
                    <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 md:gap-6">
                        <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                            <EmployerAvatar
                                job={job}
                                className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center shadow-lg flex-shrink-0"
                                fallbackClassName="bg-gradient-to-br from-primary-400 to-primary-600 text-white"
                                textClassName="text-2xl font-bold"
                            />
                            <div className="min-w-0">
                                <h1 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1 break-words">{job.title}</h1>
                                {job.employer_id ? (
                                    <Link to={`/profile/${job.employer_id}`} className="text-gray-600 mb-3 hover:text-primary-600 transition-colors inline-block">
                                        {getEmployerDisplayName(job)}
                                    </Link>
                                ) : (
                                    <p className="text-gray-600 mb-3">{getEmployerDisplayName(job)}</p>
                                )}
                                <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-gray-500">
                                    <span className="flex items-center gap-1">
                                        <MapPin className="w-4 h-4" />
                                        {job.location}
                                    </span>
                                    {job.salary_range && (
                                        <span className="flex items-center gap-1">
                                            <span className="w-4 h-4 flex items-center justify-center text-sm font-bold">₱</span>
                                            {job.salary_range}
                                        </span>
                                    )}
                                    <span className="flex items-center gap-1">
                                        <Clock className="w-4 h-4" />
                                        Posted {formatDate(job.created_at)}
                                    </span>
                                    {job.deadline && (
                                        <span className={`flex items-center gap-1 ${new Date(job.deadline) < new Date(new Date().toDateString()) ? 'text-red-500 font-medium' : ''}`}>
                                            <Clock className="w-4 h-4" />
                                            Deadline: {new Date(job.deadline).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                        <div className="flex flex-row flex-wrap items-center md:flex-col md:items-end gap-2 flex-shrink-0">
                            <div className="flex items-center gap-2">
                                <span className={`badge ${job.filter_mode === 'strict' ? 'badge-info' : 'badge-success'}`}>
                                    {job.filter_mode} matching
                                </span>
                                {currentUser && isJobseeker() && (
                                    <button
                                        onClick={toggleSaveJob}
                                        className={`p-3 md:p-2 rounded-lg transition-colors ${isSaved
                                            ? 'text-primary-600 bg-primary-50'
                                            : 'text-gray-400 hover:text-primary-600 hover:bg-primary-50'
                                            }`}
                                        title={isSaved ? 'Remove from saved' : 'Save job'}
                                    >
                                        <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-current' : ''}`} />
                                    </button>
                                )}
                            </div>
                            <span className={`badge ${job.status === 'open' ? 'badge-success' : 'badge-error'}`}>
                                {job.status}
                            </span>
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
                    {/* Main Content */}
                    <div className="md:col-span-2 space-y-4 sm:space-y-6 min-w-0">
                        {/* Description */}
                        <div className="card">
                            <h2 className="text-lg font-semibold text-gray-900 mb-4">Job Description</h2>
                            <p className="text-gray-700 whitespace-pre-line">{job.description}</p>
                        </div>

                        {/* Requirements */}
                        <div className="card">
                            <h2 className="text-lg font-semibold text-gray-900 mb-4">Requirements</h2>
                            <div className="flex flex-wrap gap-2">
                                {job.requirements?.map((req, i) => {
                                    const breakdown = matchData?.skillBreakdown?.find(sb =>
                                        sb.label.toLowerCase() === req.toLowerCase() && sb.tier === 'required'
                                    )
                                    const pillClass = !breakdown || !matchData
                                        ? 'bg-gray-100 text-gray-700'
                                        : breakdown.status === 'match'
                                            ? 'bg-green-100 text-green-700'
                                            : breakdown.status === 'partial'
                                                ? 'bg-yellow-100 text-yellow-700'
                                                : 'bg-gray-100 text-gray-700'
                                    return (
                                        <span
                                            key={i}
                                            className={`px-3 py-1 rounded-full text-sm font-medium ${pillClass}`}
                                            title={breakdown?.reason}
                                        >
                                            {req}
                                        </span>
                                    )
                                })}
                            </div>
                            {currentUser && getAllSkills(userData).length > 0 && (
                                <p className="text-sm text-gray-500 mt-4">
                                    <span className="inline-block w-3 h-3 bg-green-100 rounded-full mr-2"></span>
                                    Skills highlighted in green match your profile
                                </p>
                            )}

                            {relatedPartials.length > 0 && (
                                <div className="mt-4 pt-4 border-t border-gray-100">
                                    <p className="text-sm font-medium text-gray-700 mb-2">Related Skills That Count</p>
                                    <div className="space-y-1.5">
                                        {relatedPartials.map((sb, i) => (
                                            <div key={i} className="text-xs text-gray-600 leading-relaxed">
                                                <span className="font-medium text-gray-700">{sb.label}:</span>{' '}
                                                <span>{sb.reason}</span>
                                                {sb.supportingSkills?.length > 0 && (
                                                    <span className="text-gray-500"> Supporting evidence: {sb.supportingSkills.join(', ')}.</span>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {job.preferred_skills?.length > 0 && (
                                <div className="mt-4 pt-4 border-t border-gray-100">
                                    <p className="text-sm font-medium text-gray-700 mb-2">Preferred Skills</p>
                                    <div className="flex flex-wrap gap-2">
                                        {job.preferred_skills.map((skill, i) => {
                                            const userSkills = getAllSkills(userData)
                                            const matched = currentUser && userSkills.length > 0 && userSkills.some(us =>
                                                us.toLowerCase().includes(skill.toLowerCase()) || skill.toLowerCase().includes(us.toLowerCase())
                                            )
                                            return (
                                                <span
                                                    key={i}
                                                    className={`px-3 py-1 rounded-full text-sm font-medium ${matched
                                                        ? 'bg-green-100 text-green-700'
                                                        : 'bg-blue-50 text-blue-700'
                                                    }`}
                                                >
                                                    {skill}
                                                </span>
                                            )
                                        })}
                                    </div>
                                    {currentUser && getAllSkills(userData).length > 0 && (
                                        <p className="text-sm text-gray-500 mt-2">
                                            <span className="inline-block w-3 h-3 bg-green-100 rounded-full mr-2"></span>
                                            Preferred skills in green are a bonus match
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Sidebar */}
                    <div className="space-y-4 sm:space-y-6 min-w-0">
                        {/* AI Match Analysis */}
                        {isJobseeker() && (
                            <div className="card overflow-hidden border-indigo-100 bg-gradient-to-br from-indigo-50/30 via-white to-purple-50/20 p-0">
                                {/* Header */}
                                <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <div className="w-8 h-8 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-lg flex items-center justify-center">
                                            <Sparkles className="w-4 h-4 text-white" />
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-gray-900 text-sm">AI Match Analysis</h3>
                                            <p className="text-xs text-gray-400">Powered by AI</p>
                                        </div>
                                    </div>
                                </div>

                                <div className="px-4 sm:px-5 pb-4 sm:pb-5">
                                    {matchError ? (
                                        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-sm">
                                            <p className="text-red-700">We couldn't compute a match right now.</p>
                                            <button
                                                onClick={refetch}
                                                className="text-red-600 font-medium mt-1 py-2 hover:text-red-800"
                                            >
                                                Retry
                                            </button>
                                        </div>
                                    ) : !matchData && !loadingMatchScore ? (
                                        <div className="text-center py-4">
                                            <p className="text-xs text-gray-500">Log in as a jobseeker with skills to see your match score</p>
                                        </div>
                                    ) : loadingMatchScore ? (
                                        <div className="space-y-4 animate-pulse py-2">
                                            <div className="flex justify-center">
                                                <div className="w-20 h-20 bg-gray-200 rounded-full" />
                                            </div>
                                            <div className="h-3 bg-gray-200 rounded w-full" />
                                            <div className="h-3 bg-gray-200 rounded w-5/6" />
                                        </div>
                                    ) : matchData ? (
                                        <div className="space-y-4">
                                            {/* Score Ring */}
                                            <div className="flex flex-col items-center py-2">
                                                <div className="relative w-24 h-24">
                                                    <svg className="w-24 h-24 -rotate-90" viewBox="0 0 100 100">
                                                        <circle cx="50" cy="50" r="42" fill="none" stroke="#e5e7eb" strokeWidth="8" />
                                                        <circle
                                                            cx="50" cy="50" r="42" fill="none"
                                                            strokeWidth="8"
                                                            strokeLinecap="round"
                                                            strokeDasharray={`${matchData.matchScore * 2.64} 264`}
                                                            className={
                                                                matchData.matchScore >= 80 ? 'stroke-green-500' :
                                                                    matchData.matchScore >= 60 ? 'stroke-blue-500' :
                                                                        matchData.matchScore >= 40 ? 'stroke-yellow-500' :
                                                                            'stroke-gray-400'
                                                            }
                                                        />
                                                    </svg>
                                                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                                                        <span className="text-2xl font-black text-gray-900">{matchData.matchScore}</span>
                                                        <span className="text-xs text-gray-400 font-medium -mt-0.5">/ 100</span>
                                                    </div>
                                                </div>
                                                <span className={`mt-2 text-xs font-bold uppercase tracking-wide px-2.5 py-0.5 rounded-full ${
                                                    matchData.matchScore >= 80 ? 'bg-green-100 text-green-700' :
                                                        matchData.matchScore >= 60 ? 'bg-blue-100 text-blue-700' :
                                                            matchData.matchScore >= 40 ? 'bg-yellow-100 text-yellow-700' :
                                                                'bg-gray-100 text-gray-600'
                                                }`}>
                                                    {matchData.matchLevel} Match
                                                </span>
                                            </div>

                                            {/* Explanation */}
                                            {matchData.explanation && (
                                                <p className="text-xs text-gray-600 leading-relaxed text-center">
                                                    {matchData.explanation}
                                                </p>
                                            )}

                                            {/* Load Explanation */}
                                            {!matchData.explanation && !loadingExplanation && (
                                                <div className="text-center pt-2">
                                                    <button
                                                        onClick={loadExplanation}
                                                        className="inline-flex items-center gap-2 px-4 py-2.5 sm:py-2 bg-gradient-to-r from-indigo-500 to-purple-600 text-white text-sm font-medium rounded-lg hover:shadow-lg transition-all"
                                                    >
                                                        <Sparkles className="w-4 h-4" />
                                                        Explain My Match
                                                    </button>
                                                </div>
                                            )}
                                            {loadingExplanation && (
                                                <div className="flex justify-center py-2">
                                                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                                                </div>
                                            )}

                                            <div className="pt-3 border-t border-gray-100 space-y-2">
                                                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Score Attribution</p>
                                                {matchData.scoreAttribution ? (
                                                    <div className="space-y-2">
                                                        {[
                                                            { key: 'exact', label: 'Exact Matches', barClass: 'bg-green-500', textClass: 'text-green-700', data: matchData.scoreAttribution.exact },
                                                            { key: 'related', label: 'Related / Transferable', barClass: 'bg-yellow-500', textClass: 'text-yellow-700', data: matchData.scoreAttribution.related },
                                                            { key: 'support', label: 'Education & Experience', barClass: 'bg-blue-500', textClass: 'text-blue-700', data: matchData.scoreAttribution.support },
                                                            { key: 'missing', label: 'Missing / Gaps', barClass: 'bg-red-400', textClass: 'text-red-700', data: matchData.scoreAttribution.missing },
                                                        ].map((row) => (
                                                            <div key={row.key}>
                                                                <div className="flex items-center justify-between text-xs mb-0.5">
                                                                    <span className="font-medium text-gray-700 min-w-0">{row.label}</span>
                                                                    <span className={`font-semibold ${row.textClass}`}>{row.data?.percent ?? 0}%</span>
                                                                </div>
                                                                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                                                    <div className={`h-full ${row.barClass} rounded-full`} style={{ width: `${Math.max(0, Math.min(100, row.data?.percent ?? 0))}%` }} />
                                                                </div>
                                                            </div>
                                                        ))}
                                                        <p className="text-xs text-gray-500 leading-relaxed pt-1">
                                                            {matchData.scoreAttribution.exact?.count || 0} exact, {matchData.scoreAttribution.related?.count || 0} related, {matchData.scoreAttribution.missing?.count || 0} missing requirement(s).
                                                        </p>
                                                    </div>
                                                ) : (
                                                    <p className="text-xs text-gray-500 leading-relaxed">
                                                        Click <span className="font-medium text-gray-700">Explain My Match</span> for a tier-by-tier attribution of your score.
                                                    </p>
                                                )}
                                            </div>

                                            {/* Preferred Skills Bonus */}
                                            {matchData.preferredSkillBonus > 0 && (
                                                <div className="pt-3 border-t border-gray-100">
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Preferred Skills Bonus</p>
                                                    <div className="space-y-1.5">
                                                        {preferredMatches.map((sb, i) => (
                                                            <div key={i} className="flex items-center gap-2 p-2 rounded-lg bg-green-50 border border-green-100">
                                                                <CheckCircle className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />
                                                                <p className="text-xs text-green-800 font-medium">Matched: {sb.label}</p>
                                                            </div>
                                                        ))}
                                                        <div className="flex justify-end">
                                                            <span className="text-xs font-bold text-green-700">+{matchData.preferredSkillBonus} pts</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Exact Matches */}
                                            {matchingSkills.length > 0 && (
                                                <div className="pt-3 border-t border-gray-100">
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Exact Matches</p>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {(strongMatches.length > 0 ? strongMatches : matchingSkills.map((skill) => ({ label: skill, displayLabel: skill })) ).map((skill, i) => {
                                                            const isAlias = skill.matchType === 'partial' && skill.matchedSkill && normalizeTextKey(skill.matchedSkill) !== normalizeTextKey(skill.label)
                                                            return (
                                                                <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 bg-green-50 text-green-700 rounded-full text-xs font-medium border border-green-200">
                                                                    <CheckCircle className="w-2.5 h-2.5" />
                                                                    {skill.label || skill.displayLabel}
                                                                    {isAlias && (
                                                                        <span className="text-green-600/70 font-normal">via {skill.matchedSkill}</span>
                                                                    )}
                                                                </span>
                                                            )
                                                        })}
                                                    </div>
                                                    {strongMatches.some((skill) => skill.reason) && (
                                                        <div className="mt-2 space-y-1.5">
                                                            {strongMatches
                                                                .filter((skill) => skill.reason)
                                                                .map((skill, i) => (
                                                                    <p key={`strength-reason-${i}`} className="text-xs text-gray-600 leading-relaxed">
                                                                        <span className="font-medium text-gray-700">{skill.displayLabel}:</span> {skill.reason}
                                                                    </p>
                                                                ))}
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            {relatedSkills.length > 0 && (
                                                <div className="pt-3 border-t border-gray-100">
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Related / Transferable</p>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {relatedSkills.map((skill, i) => (
                                                            <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 bg-yellow-50 text-yellow-700 rounded-full text-xs font-medium border border-yellow-200">
                                                                <Info className="w-2.5 h-2.5" />
                                                                {skill}
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Missing / Gaps */}
                                            {missingSkills.length > 0 && (
                                                <div className="pt-3 border-t border-gray-100">
                                                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Missing / Gaps</p>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {missingSkills.map((skill, i) => (
                                                            <span key={i} className="px-2 py-0.5 bg-red-50 text-red-600 rounded-full text-xs font-medium border border-red-200">
                                                                {skill}
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ) : null}
                                </div>
                            </div>
                        )}

                        {/* Skill Gap Analysis */}
                        {currentUser && isJobseeker() && matchData && !matchError && (matchingSkills.length > 0 || relatedSkills.length > 0 || missingSkills.length > 0) && !hasApplied && (
                            <div className="card">
                                <h3 className="font-semibold text-gray-900 mb-3 text-sm">Skill Match</h3>
                                <div className="space-y-2">
                                    {(strongMatches.length > 0 ? strongMatches : matchingSkills.map((skill) => ({ label: skill, displayLabel: skill })) ).map((skill, i) => (
                                        <div key={`m-${i}`} className="flex items-center gap-2 text-sm">
                                            <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
                                            <span className="text-gray-700">{skill.displayLabel}</span>
                                        </div>
                                    ))}
                                    {relatedSkills.map((skill, i) => (
                                        <div key={`r-${i}`} className="flex items-center gap-2 text-sm">
                                            <Info className="w-4 h-4 text-yellow-500 flex-shrink-0" />
                                            <span className="text-yellow-700">{skill}</span>
                                        </div>
                                    ))}
                                    {missingSkills.map((skill, i) => (
                                        <div key={`x-${i}`} className="flex items-center gap-2 text-sm">
                                            <XCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
                                            <span className="text-gray-500">{skill}</span>
                                        </div>
                                    ))}
                                </div>
                                <p className="text-xs text-gray-400 mt-3">
                                    {matchingSkills.length} strong matches, {relatedSkills.length} transferable, {missingSkills.length} missing
                                </p>
                            </div>
                        )}

                        {/* Apply Card */}
                        <div className="card">
                            {!currentUser ? (
                                <div className="text-center">
                                    <User className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                                    <p className="text-gray-600 mb-4">Sign in to apply for this job</p>
                                    <Link to="/login" className="btn-primary w-full block text-center">Sign In</Link>
                                </div>
                            ) : !isJobseeker() ? (
                                <div className="text-center">
                                    <Info className="w-10 h-10 text-blue-300 mx-auto mb-3" />
                                    <p className="text-gray-600">Only jobseekers can apply for jobs</p>
                                </div>
                            ) : hasApplied ? (
                                <div className="text-center">
                                    <CheckCircle className="w-10 h-10 text-green-500 mx-auto mb-3" />
                                    <p className="text-green-700 font-medium">You have already applied</p>
                                    <Link to="/my-applications" className="text-primary-600 text-sm hover:underline mt-1 py-2 inline-block">
                                        View your applications
                                    </Link>
                                </div>
                            ) : job.status !== 'open' ? (
                                <div className="text-center">
                                    <AlertCircle className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                                    <p className="text-gray-600">This position is no longer accepting applications</p>
                                </div>
                            ) : job.deadline && new Date(job.deadline) < new Date(new Date().toDateString()) ? (
                                <div className="text-center">
                                    <Clock className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                                    <p className="text-gray-600">The application deadline has passed</p>
                                    <p className="text-sm text-gray-400 mt-1">Deadline was {new Date(job.deadline).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
                                </div>
                            ) : showApplyForm ? (
                                <div id="apply-form" className="scroll-mt-20">
                                    <h3 className="font-semibold text-gray-900 mb-4">Apply for this position</h3>

                                    {error && (
                                        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm mb-4">
                                            {error}
                                        </div>
                                    )}

                                    {needsJustification() && (
                                        <div className="mb-4">
                                            <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg mb-3">
                                                <p className="text-yellow-800 text-sm">
                                                    Your skills do not match all requirements. Please explain why you are suitable for this position.
                                                </p>
                                            </div>
                                            <label className="label">Justification</label>
                                            <textarea
                                                value={justification}
                                                onChange={(e) => setJustification(e.target.value)}
                                                className="input-field min-h-[100px]"
                                                placeholder="Explain your relevant experience or why you are a good fit..."
                                                required
                                            />
                                        </div>
                                    )}

                                    {/* Cover Letter */}
                                    <div className="mb-4">
                                        <label className="label">
                                            Cover Letter <span className="text-gray-400 font-normal">(optional)</span>
                                        </label>
                                        <textarea
                                            value={coverLetter}
                                            onChange={(e) => setCoverLetter(e.target.value)}
                                            className="input-field min-h-[100px]"
                                            placeholder="Introduce yourself and explain why you're interested in this role..."
                                            maxLength={2000}
                                        />
                                        <p className="text-xs text-gray-400 mt-1">{coverLetter.length}/2000</p>
                                    </div>

                                    {/* Resume Section */}
                                    <div className="mb-4">
                                        {userData?.resume_url && useProfileResume ? (
                                            <div>
                                                <div className="flex items-center gap-2 p-3 bg-green-50 border border-green-200 rounded-xl">
                                                    <CheckCircle className="w-4 h-4 text-green-600 flex-shrink-0" />
                                                    <span className="text-sm text-green-700 flex-1 min-w-0">Using your saved resume</span>
                                                    <ResumeLink
                                                        resumePath={userData.resume_url}
                                                        className="text-sm text-primary-600 hover:underline py-1 px-1"
                                                    >
                                                        View
                                                    </ResumeLink>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setUseProfileResume(false)}
                                                    className="text-sm text-primary-600 hover:text-primary-700 mt-1 py-2"
                                                >
                                                    Upload a different resume
                                                </button>
                                            </div>
                                        ) : (
                                            <div>
                                                {userData?.resume_url && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setUseProfileResume(true)
                                                            setApplicationResumeUrl('')
                                                        }}
                                                        className="text-sm text-primary-600 hover:text-primary-700 mb-1 py-2"
                                                    >
                                                        Use saved resume instead
                                                    </button>
                                                )}
                                                <ResumeUpload
                                                    userId={currentUser.uid}
                                                    storagePath={`${currentUser.uid}/${id}.pdf`}
                                                    currentUrl={applicationResumeUrl}
                                                    onUploaded={(url) => { setApplicationResumeUrl(url); setUseProfileResume(false) }}
                                                    onRemoved={() => setApplicationResumeUrl('')}
                                                    label={userData?.resume_url ? 'Upload different resume' : 'Resume'}
                                                    optional={true}
                                                />
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex flex-col-reverse sm:flex-row md:flex-col-reverse lg:flex-row gap-2">
                                        <button
                                            onClick={() => {
                                                setShowApplyForm(false)
                                                setApplicationResumeUrl('')
                                                setUseProfileResume(true)
                                            }}
                                            className="btn-secondary flex-1"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            onClick={() => {
                                                setError('')
                                                if (!isVerified()) {
                                                    setError(isKycBlocking(userData?.kyc_status)
                                                        ? KYC_APPLY_BLOCKED_COPY
                                                        : 'Your account must be verified to apply for jobs.')
                                                    return
                                                }
                                                if (job?.filter_mode === 'strict' && !checkSkillMatch()) {
                                                    setError('Your skills do not match the requirements for this position.')
                                                    return
                                                }
                                                if (needsJustification() && !justification.trim()) {
                                                    setError('Please provide a justification for applying without matching skills.')
                                                    return
                                                }
                                                setShowConfirmModal(true)
                                            }}
                                            disabled={applying}
                                            className="btn-primary flex-1 flex items-center justify-center gap-2"
                                        >
                                            <Send className="w-4 h-4" />
                                            Review & Submit
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div>
                                    {!isVerified() && (isKycBlocking(userData?.kyc_status) ? (
                                        <KycStatusNotice
                                            status={userData.kyc_status}
                                            className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-yellow-800 text-sm mb-4"
                                        />
                                    ) : (
                                        <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-yellow-800 text-sm mb-4">
                                            Your account must be verified to apply
                                        </div>
                                    ))}
                                    {job.filter_mode === 'strict' && !checkSkillMatch() && (
                                        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm mb-4">
                                            Your profile does not currently match the requirements for this position.
                                        </div>
                                    )}
                                    <button
                                        onClick={() => setShowApplyForm(true)}
                                        disabled={!isVerified() || (job.filter_mode === 'strict' && !checkSkillMatch())}
                                        className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                                        aria-label={`Apply now for ${job.title}`}
                                    >
                                        <Send className="w-5 h-5" />
                                        Apply Now
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Message Employer */}
                        {currentUser && isJobseeker() && isVerified() && job?.employer_id && (
                            <div className="card">
                                <Link
                                    to={`/messages?startWith=${job.employer_id}&jobId=${id}&jobTitle=${encodeURIComponent(job.title)}`}
                                    className="btn-secondary w-full flex items-center justify-center gap-2"
                                >
                                    <MessageSquare className="w-5 h-5" />
                                    Message Employer
                                </Link>
                            </div>
                        )}

                        {/* Your Skills */}
                        {currentUser && getAllSkills(userData).length > 0 && (
                            <div className="card">
                                <h3 className="font-semibold text-gray-900 mb-3">Your Skills</h3>
                                <div className="flex flex-wrap gap-2">
                                    {getAllSkills(userData).map((skill, i) => (
                                        <span key={i} className="px-2 py-1 bg-primary-100 text-primary-700 rounded text-sm">
                                            {skill}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Confirmation Modal */}
                {showConfirmModal && (
                    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Confirm application">
                        <div className="bg-white rounded-2xl max-w-md w-full p-4 sm:p-6 shadow-xl max-h-[90dvh] overflow-y-auto">
                            <h3 className="text-lg font-bold text-gray-900 mb-4">Confirm Application</h3>

                            <div className="space-y-3 mb-6">
                                <div className="p-3 bg-gray-50 rounded-lg">
                                    <p className="text-xs text-gray-500">Position</p>
                                    <p className="font-medium text-gray-900 break-words">{job.title}</p>
                                </div>

                                <div className="p-3 bg-gray-50 rounded-lg">
                                    <p className="text-xs text-gray-500">Applicant</p>
                                    <p className="font-medium text-gray-900">{userData?.display_name || userData?.full_name || userData?.name}</p>
                                    <p className="text-sm text-gray-600 break-all">{userData?.email}</p>
                                </div>

                                <div className="p-3 bg-gray-50 rounded-lg">
                                    <p className="text-xs text-gray-500">Resume</p>
                                    <p className="font-medium text-gray-900">
                                        {useProfileResume && userData?.resume_url
                                            ? 'Profile resume'
                                            : applicationResumeUrl
                                                ? 'Uploaded resume'
                                                : 'No resume attached'}
                                    </p>
                                </div>

                                {getAllSkills(userData).length > 0 && (
                                    <div className="p-3 bg-gray-50 rounded-lg">
                                        <p className="text-xs text-gray-500 mb-1">Skills being shared</p>
                                        <div className="flex flex-wrap gap-1">
                                            {getAllSkills(userData).map((skill, i) => (
                                                <span key={i} className="px-2 py-0.5 bg-primary-100 text-primary-700 rounded text-xs">
                                                    {skill}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {coverLetter.trim() && (
                                    <div className="p-3 bg-gray-50 rounded-lg">
                                        <p className="text-xs text-gray-500">Cover Letter</p>
                                        <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{coverLetter}</p>
                                    </div>
                                )}

                                {justification && (
                                    <div className="p-3 bg-gray-50 rounded-lg">
                                        <p className="text-xs text-gray-500">Justification</p>
                                        <p className="text-sm text-gray-700 break-words">{justification}</p>
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-col-reverse sm:flex-row gap-2">
                                <button
                                    onClick={() => setShowConfirmModal(false)}
                                    className="btn-secondary flex-1"
                                >
                                    Go Back
                                </button>
                                <button
                                    onClick={handleApply}
                                    disabled={applying}
                                    className="btn-primary flex-1 flex items-center justify-center gap-2"
                                >
                                    {applying ? (
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                    ) : (
                                        <>
                                            <Send className="w-4 h-4" />
                                            Confirm & Submit
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Sticky Mobile Apply Button */}
                {currentUser && isJobseeker() && !hasApplied && job?.status === 'open' && !showApplyForm && !showConfirmModal && (
                    <div className="fixed bottom-0 left-0 right-0 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-white border-t border-gray-200 shadow-lg md:hidden z-40">
                        <button
                            onClick={() => {
                                setShowApplyForm(true)
                                // On phones the form sits below the description;
                                // bring it into view once it has rendered.
                                requestAnimationFrame(() => {
                                    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                                    document.getElementById('apply-form')?.scrollIntoView?.({
                                        behavior: reduceMotion ? 'auto' : 'smooth',
                                        block: 'start',
                                    })
                                })
                            }}
                            disabled={!isVerified() || (job.filter_mode === 'strict' && !checkSkillMatch())}
                            className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            aria-label={`Apply now for ${job.title}`}
                        >
                            <Send className="w-5 h-5" />
                            Apply Now
                        </button>
                    </div>
                )}
            </div>
        </div>
    )
}

export default JobDetail
