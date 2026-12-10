import { useState, useEffect, useMemo } from 'react'
import { useParams, Link } from 'react-router-dom'
import { supabase } from '../../config/supabase'
import {
    User,
    Users,
    Mail,
    Phone,
    FileText,
    CheckCircle,
    XCircle,
    Clock,
    Briefcase,
    ChevronLeft,
    Loader2,
    MessageSquare,
    AlertTriangle,
    Download,
    StickyNote,
    Save
} from 'lucide-react'
import { ApplicationsSkeleton } from '../../components/LoadingSkeletons'
import { useAuth } from '../../contexts/AuthContext'
import { insertNotification } from '../../services/notificationService'
import ResumeLink from '../../components/common/ResumeLink'

const JobApplicants = () => {
    const { jobId } = useParams()
    const { currentUser } = useAuth()
    const [job, setJob] = useState(null)
    const [applicants, setApplicants] = useState([])
    const [loading, setLoading] = useState(true)
    const [actionLoading, setActionLoading] = useState(null)
    const [filterStatus, setFilterStatus] = useState('all')
    const [editingNotes, setEditingNotes] = useState({})
    const [savingNotes, setSavingNotes] = useState(null)
    const [selectedIds, setSelectedIds] = useState(new Set())
    const [bulkLoading, setBulkLoading] = useState(false)

    useEffect(() => {
        fetchJobAndApplicants()
    }, [jobId])

    const fetchJobAndApplicants = async () => {
        try {
            const [{ data: jobData, error: jobError }, { data: appsData, error: appsError }] = await Promise.all([
                supabase.from('job_postings').select('*').eq('id', jobId).maybeSingle(),
                supabase.from('applications').select('*').eq('job_id', jobId).order('created_at', { ascending: false })
            ])
            if (jobError) throw jobError
            if (appsError) throw appsError
            if (jobData) setJob(jobData)
            setApplicants(appsData || [])
        } catch (error) {
            console.error('Error fetching data:', error)
        } finally {
            setLoading(false)
        }
    }

    const NOTIFICATION_CONFIG = {
        shortlisted: {
            title: (jobTitle) => `You've been shortlisted for ${jobTitle}`,
            message: (employerName, jobTitle) =>
                `${employerName} has shortlisted your application for ${jobTitle}. Log in to view details.`,
        },
        hired: {
            title: (jobTitle) => `Congratulations! You've been hired for ${jobTitle}`,
            message: (employerName, jobTitle) =>
                `${employerName} has accepted your application for ${jobTitle}!`,
        },
        rejected: {
            title: (jobTitle) => `Update on your application for ${jobTitle}`,
            message: (employerName, jobTitle) =>
                `Unfortunately, your application for ${jobTitle} was not selected at this time. Keep applying!`,
        },
    }

    const sendStatusNotification = async (applicant, newStatus) => {
        const config = NOTIFICATION_CONFIG[newStatus]
        if (!config || !job) return

        const employerName = job.company_name || 'An employer'

        try {
            await insertNotification(
                applicant.user_id,
                'application_status_change',
                config.title(job.title),
                config.message(employerName, job.title),
                {
                    application_id: applicant.id,
                    job_id: jobId,
                    job_title: job.title,
                    status: newStatus,
                    employer_name: employerName,
                }
            )
        } catch (err) {
            console.error('Failed to send notification:', err)
        }
        // The application_status_change notification is emailed by the
        // notifications webhook (recipient resolved server-side).
    }

    const updateStatus = async (appId, newStatus) => {
        setActionLoading(appId)
        try {
            const applicant = applicants.find(app => app.id === appId)
            const wasAlreadyHired = applicant?.status === 'hired'

            const { error } = await supabase
                .from('applications')
                .update({ status: newStatus, updated_at: new Date().toISOString() })
                .eq('id', appId)
            if (error) throw error
            setApplicants(applicants.map(app =>
                app.id === appId ? { ...app, status: newStatus } : app
            ))

            // Decrement vacancy count when hiring — guard against double-decrement.
            if (newStatus === 'hired' && !wasAlreadyHired) {
                const { data: updatedJob, error: vacancyError } = await supabase
                    .from('job_postings')
                    .update({ vacancies: Math.max(0, (job?.vacancies ?? 1) - 1) })
                    .eq('id', jobId)
                    .select('vacancies, status')
                    .maybeSingle()
                if (vacancyError) {
                    console.error('Failed to decrement vacancies:', vacancyError)
                } else if (updatedJob) {
                    setJob(prev => prev ? { ...prev, vacancies: updatedJob.vacancies, status: updatedJob.status } : prev)
                }
            }

            // Insert status history row
            try {
                await supabase.from('application_status_history').insert({
                    application_id: appId,
                    status: newStatus,
                    changed_by: currentUser?.uid || null
                })
            } catch (err) {
                console.error('Failed to insert status history:', err)
            }

            // Send notification for key status changes
            if (['shortlisted', 'hired', 'rejected'].includes(newStatus)) {
                if (applicant) sendStatusNotification(applicant, newStatus)
            }
        } catch (error) {
            console.error('Error updating status:', error)
        } finally {
            setActionLoading(null)
        }
    }

    const toggleSelect = (appId) => {
        setSelectedIds(prev => {
            const next = new Set(prev)
            if (next.has(appId)) next.delete(appId)
            else next.add(appId)
            return next
        })
    }

    // Declared ABOVE toggleSelectAll / bulkUpdateStatus so the handlers
    // close over a value that's guaranteed to be initialized before any
    // click handler fires. Wrapped in useMemo so the reference is stable
    // across renders where the inputs haven't changed.
    const filteredApplicants = useMemo(
        () => filterStatus === 'all'
            ? applicants
            : applicants.filter(app => app.status === filterStatus),
        [applicants, filterStatus]
    )

    const toggleSelectAll = () => {
        if (selectedIds.size === filteredApplicants.length) {
            setSelectedIds(new Set())
        } else {
            setSelectedIds(new Set(filteredApplicants.map(a => a.id)))
        }
    }

    const bulkUpdateStatus = async (newStatus) => {
        if (selectedIds.size === 0) return
        setBulkLoading(true)
        try {
            const ids = [...selectedIds]

            // Snapshot the pre-update applicants list once, up-front. The
            // rest of this function derives everything (newly-hired count,
            // notification payloads) from this snapshot rather than the
            // `applicants` state variable, so any ordering of setApplicants
            // vs. subsequent reads cannot produce a stale-closure bug.
            const applicantsSnapshot = applicants
            const snapshotById = new Map(applicantsSnapshot.map(a => [a.id, a]))

            const { error } = await supabase
                .from('applications')
                .update({ status: newStatus, updated_at: new Date().toISOString() })
                .in('id', ids)
            if (error) throw error

            setApplicants(prev => prev.map(app =>
                ids.includes(app.id) ? { ...app, status: newStatus } : app
            ))

            // Decrement vacancy count for each newly hired applicant (skip already-hired ones).
            if (newStatus === 'hired') {
                const newlyHiredCount = ids.filter(appId => {
                    const app = snapshotById.get(appId)
                    return app && app.status !== 'hired'
                }).length

                if (newlyHiredCount > 0) {
                    const newVacancies = Math.max(0, (job?.vacancies ?? newlyHiredCount) - newlyHiredCount)
                    const { data: updatedJob, error: vacancyError } = await supabase
                        .from('job_postings')
                        .update({ vacancies: newVacancies })
                        .eq('id', jobId)
                        .select('vacancies, status')
                        .maybeSingle()
                    if (vacancyError) {
                        console.error('Failed to decrement vacancies (bulk):', vacancyError)
                    } else if (updatedJob) {
                        setJob(prev => prev ? { ...prev, vacancies: updatedJob.vacancies, status: updatedJob.status } : prev)
                    }
                }
            }

            // Insert history rows and send notifications for each
            for (const appId of ids) {
                try {
                    await supabase.from('application_status_history').insert({
                        application_id: appId,
                        status: newStatus,
                        changed_by: currentUser?.uid || null
                    })
                } catch (err) {
                    console.error('Failed to insert bulk history:', err)
                }

                if (['shortlisted', 'hired', 'rejected'].includes(newStatus)) {
                    const applicant = snapshotById.get(appId)
                    if (applicant) sendStatusNotification(applicant, newStatus)
                }
            }

            setSelectedIds(new Set())
        } catch (error) {
            console.error('Error bulk updating status:', error)
        } finally {
            setBulkLoading(false)
        }
    }

    const saveNotes = async (appId) => {
        const notes = editingNotes[appId]
        if (notes === undefined) return
        setSavingNotes(appId)
        try {
            const { error } = await supabase
                .from('applications')
                .update({ employer_notes: notes || null })
                .eq('id', appId)
            if (error) throw error
            setApplicants(prev => prev.map(app =>
                app.id === appId ? { ...app, employer_notes: notes || null } : app
            ))
            setEditingNotes(prev => { const next = { ...prev }; delete next[appId]; return next })
        } catch (error) {
            console.error('Error saving notes:', error)
        } finally {
            setSavingNotes(null)
        }
    }

    const formatDate = (dateString) => {
        if (!dateString) return 'N/A'
        return new Date(dateString).toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        })
    }

    const getStatusColor = (status) => {
        switch (status) {
            case 'pending': return 'badge-warning'
            case 'shortlisted': return 'badge-info'
            case 'hired': return 'badge-success'
            case 'rejected': return 'badge-error'
            default: return 'badge-neutral'
        }
    }

    if (loading) {
        return (
            <div className="min-h-screen py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
                <div className="max-w-6xl mx-auto">
                    <div className="mb-8">
                        <div className="h-4 w-24 bg-gray-200 rounded animate-pulse mb-4" />
                        <div className="h-8 w-64 max-w-full bg-gray-200 rounded animate-pulse mb-2" />
                        <div className="h-4 w-48 bg-gray-200 rounded animate-pulse" />
                    </div>
                    <ApplicationsSkeleton count={3} />
                </div>
            </div>
        )
    }

    const allFilteredSelected = selectedIds.size === filteredApplicants.length && filteredApplicants.length > 0

    return (
        <div className="min-h-screen py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
            <div className="max-w-6xl mx-auto">
                {/* Header */}
                <div className="mb-6 sm:mb-8">
                    <Link to="/my-listings" className="btn-ghost btn-sm -ml-3 mb-2 sm:mb-4">
                        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                        Back to My Listings
                    </Link>

                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="min-w-0">
                            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-1 break-words">
                                Applicants for {job?.title}
                            </h1>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
                                <span className={`badge ${job?.filter_mode === 'strict'
                                    ? 'badge-warning'
                                    : 'badge-neutral'
                                    }`}>
                                    {job?.filter_mode === 'strict' ? 'Strict Match' : 'Flexible Match'}
                                </span>
                                <span aria-hidden="true">•</span>
                                <span>{applicants.length} Total Applications</span>
                            </div>
                        </div>

                        {/* Filter Tabs */}
                        <div className="tab-list flex md:inline-flex md:shrink-0" role="tablist" aria-label="Filter applicants by status">
                            {['all', 'pending', 'shortlisted', 'hired', 'rejected'].map(status => (
                                <button
                                    key={status}
                                    type="button"
                                    role="tab"
                                    aria-selected={filterStatus === status}
                                    onClick={() => setFilterStatus(status)}
                                    className="tab shrink-0 capitalize"
                                >
                                    {status}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Bulk Action Bar */}
                {filteredApplicants.length > 0 && (
                    <div className="card flex flex-wrap items-center gap-x-3 gap-y-2 mb-4 px-3 py-2 sm:px-4 sm:py-2" aria-busy={bulkLoading}>
                        <label className="choice py-0 items-center text-sm font-medium text-gray-700">
                            <input
                                type="checkbox"
                                className="checkbox mt-0"
                                checked={allFilteredSelected}
                                ref={(el) => {
                                    if (el) el.indeterminate = selectedIds.size > 0 && !allFilteredSelected
                                }}
                                onChange={toggleSelectAll}
                            />
                            {selectedIds.size > 0 ? `${selectedIds.size} selected` : 'Select all'}
                        </label>
                        {selectedIds.size > 0 && (
                            <>
                                <div className="w-px h-5 bg-gray-200" aria-hidden="true" />
                                <button
                                    type="button"
                                    onClick={() => bulkUpdateStatus('shortlisted')}
                                    disabled={bulkLoading}
                                    className="btn-secondary btn-sm"
                                >
                                    Shortlist
                                </button>
                                <button
                                    type="button"
                                    onClick={() => bulkUpdateStatus('rejected')}
                                    disabled={bulkLoading}
                                    className="btn-danger-soft btn-sm"
                                >
                                    Reject
                                </button>
                                <button
                                    type="button"
                                    onClick={() => bulkUpdateStatus('hired')}
                                    disabled={bulkLoading}
                                    className="btn-success btn-sm"
                                >
                                    Hire
                                </button>
                                {bulkLoading && <Loader2 className="w-4 h-4 animate-spin text-gray-500" aria-hidden="true" />}
                            </>
                        )}
                    </div>
                )}

                {/* Applicants List */}
                {filteredApplicants.length === 0 ? (
                    <div className="card text-center py-12">
                        <Users className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                        <h3 className="text-lg font-medium text-gray-900">
                            {filterStatus === 'all' ? 'No applicants yet' : 'No applicants found'}
                        </h3>
                        <p className="text-gray-600">
                            {filterStatus === 'all'
                                ? "You haven't received any applications for this job yet."
                                : `No applicants with status "${filterStatus}".`
                            }
                        </p>
                    </div>
                ) : (
                    <div className="grid gap-6">
                        {filteredApplicants.map((app) => (
                            <div key={app.id} className="card p-0 sm:p-0 overflow-hidden">
                                <div className="p-4 sm:p-6">
                                    <div className="flex flex-col md:flex-row gap-4 sm:gap-6">
                                        {/* Checkbox + Avatar */}
                                        <div className="flex-shrink-0 flex items-start gap-3">
                                            <label className="flex items-center justify-center w-11 h-11 -ml-3 sm:mt-1 shrink-0 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    className="checkbox mt-0"
                                                    checked={selectedIds.has(app.id)}
                                                    onChange={() => toggleSelect(app.id)}
                                                    aria-label={`Select ${app.applicant_name || 'applicant'}`}
                                                />
                                            </label>
                                            <div className="w-12 h-12 sm:w-16 sm:h-16 bg-primary-50 ring-1 ring-inset ring-primary-100 rounded-2xl flex items-center justify-center text-primary-700 text-xl sm:text-2xl font-bold">
                                                {app.applicant_name?.charAt(0).toUpperCase()}
                                            </div>
                                        </div>

                                        {/* Details */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-x-4 mb-4">
                                                <div className="min-w-0">
                                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                        <Link to={`/profile/${app.user_id}`} className="text-lg sm:text-xl font-bold break-words text-gray-900 hover:text-primary-700 transition-colors">
                                                            {app.applicant_name}
                                                        </Link>
                                                        <span className={`badge capitalize ${getStatusColor(app.status)}`}>{app.status}</span>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600 mt-1">
                                                        <span className="flex items-center gap-1 min-w-0 break-all">
                                                            <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                            {app.applicant_email}
                                                        </span>
                                                        <span className="flex items-center gap-1">
                                                            <Clock className="w-4 h-4" aria-hidden="true" />
                                                            Applied {formatDate(app.created_at)}
                                                        </span>
                                                    </div>
                                                </div>

                                                {/* Action Buttons */}
                                                <div className="flex flex-wrap items-center gap-2 mt-4 md:mt-0 shrink-0" aria-busy={actionLoading === app.id}>
                                                    <button
                                                        type="button"
                                                        onClick={() => updateStatus(app.id, 'shortlisted')}
                                                        disabled={actionLoading === app.id || app.status === 'shortlisted'}
                                                        className="btn-secondary btn-sm"
                                                        title="Shortlist"
                                                    >
                                                        <CheckCircle className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                                        Shortlist
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => updateStatus(app.id, 'rejected')}
                                                        disabled={actionLoading === app.id || app.status === 'rejected'}
                                                        className="btn-danger-soft btn-sm"
                                                        title="Reject"
                                                    >
                                                        <XCircle className="w-4 h-4" aria-hidden="true" />
                                                        Reject
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => updateStatus(app.id, 'hired')}
                                                        disabled={actionLoading === app.id || app.status === 'hired'}
                                                        className="btn-success btn-sm"
                                                        title="Hire"
                                                    >
                                                        <Briefcase className="w-4 h-4" aria-hidden="true" />
                                                        Hire
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Justification Text (if flexible mode) */}
                                            {app.justification_text && (
                                                <div className="mb-4 p-4 bg-amber-50 border border-amber-200 rounded-xl">
                                                    <div className="flex items-center gap-2 text-amber-900 font-semibold mb-2">
                                                        <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                                                        Skill Gap Justification
                                                    </div>
                                                    <p className="text-gray-700 text-sm whitespace-pre-wrap">{app.justification_text}</p>
                                                </div>
                                            )}

                                            {/* Cover Letter */}
                                            {app.cover_letter && (
                                                <div className="mb-4 p-4 bg-primary-50 border border-primary-100 rounded-xl">
                                                    <div className="flex items-center gap-2 text-primary-800 font-semibold mb-2">
                                                        <FileText className="w-4 h-4" aria-hidden="true" />
                                                        Cover Letter
                                                    </div>
                                                    <p className="text-gray-700 text-sm whitespace-pre-wrap">{app.cover_letter}</p>
                                                </div>
                                            )}

                                            {/* Employer Notes */}
                                            <div className="mb-4">
                                                <label htmlFor={`notes-${app.id}`} className="label flex items-center gap-2 font-semibold text-gray-700">
                                                    <StickyNote className="w-4 h-4" aria-hidden="true" />
                                                    Private Notes
                                                </label>
                                                <div className="flex gap-2">
                                                    <textarea
                                                        id={`notes-${app.id}`}
                                                        value={editingNotes[app.id] !== undefined ? editingNotes[app.id] : (app.employer_notes || '')}
                                                        onChange={(e) => setEditingNotes(prev => ({ ...prev, [app.id]: e.target.value }))}
                                                        onBlur={() => { if (editingNotes[app.id] !== undefined) saveNotes(app.id) }}
                                                        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveNotes(app.id) } }}
                                                        placeholder="Add private notes about this applicant..."
                                                        className="input-field flex-1 min-w-0 resize-none"
                                                        rows={2}
                                                    />
                                                    {editingNotes[app.id] !== undefined && (
                                                        <button
                                                            onClick={() => saveNotes(app.id)}
                                                            type="button"
                                                            disabled={savingNotes === app.id}
                                                            aria-busy={savingNotes === app.id}
                                                            className="btn-icon self-end text-primary-700 bg-primary-50 hover:bg-primary-100 hover:text-primary-800"
                                                            title="Save notes"
                                                            aria-label="Save notes"
                                                        >
                                                            {savingNotes === app.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Resume Link */}
                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-4 border-t border-gray-100">
                                                {app.resume_url ? (
                                                    <ResumeLink resumePath={app.resume_url} />
                                                ) : (
                                                    <span className="text-gray-600 text-sm flex items-center gap-2">
                                                        <FileText className="w-4 h-4" aria-hidden="true" />
                                                        No resume uploaded
                                                    </span>
                                                )}

                                                <Link
                                                    to={`/messages?startWith=${app.user_id}&jobId=${jobId}&jobTitle=${encodeURIComponent(job?.title)}`}
                                                    className="btn-ghost btn-sm ml-auto"
                                                >
                                                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                                                    Message Applicant
                                                </Link>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}

export default JobApplicants
