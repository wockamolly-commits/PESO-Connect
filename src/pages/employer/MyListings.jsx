import { createPortal } from 'react-dom'
import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../config/supabase'
import { useAuth } from '../../contexts/AuthContext'
import {
    Briefcase,
    Plus,
    Edit,
    Trash2,
    Eye,
    Users,
    Clock,
    Loader2,
    CheckCircle,
    XCircle,
    AlertCircle,
    Calendar,
    Save,
    X,
    MessageSquare,
    ChevronDown,
    Check
} from 'lucide-react'
import EmployerAvatar from '../../components/EmployerAvatar'
import Modal from '../../components/common/Modal'
import { JobListingSkeleton } from '../../components/LoadingSkeletons'

const STATUS_OPTIONS = [
    { value: 'open', label: 'Open', description: 'Accepting new applicants' },
    { value: 'filled', label: 'Filled', description: 'Position has been filled' },
    { value: 'closed', label: 'Closed', description: 'Listing is no longer active' },
]

const JobStatusDropdown = ({ jobId, value, disabled, onChange, getStatusColor, zeroVacancies }) => {
    const [isOpen, setIsOpen] = useState(false)
    const [dropdownStyle, setDropdownStyle] = useState(null)
    const containerRef = useRef(null)
    const triggerRef = useRef(null)
    const dropdownRef = useRef(null)
    const selectedOption = STATUS_OPTIONS.find((option) => option.value === value) || STATUS_OPTIONS[0]

    useEffect(() => {
        // Only attach the document listener while the dropdown is open —
        // otherwise every card on the page wastes a mousedown handler
        // closing dropdowns that aren't showing.
        if (!isOpen) return
        const handleClickOutside = (event) => {
            const clickedTrigger = containerRef.current?.contains(event.target)
            const clickedDropdown = dropdownRef.current?.contains(event.target)
            if (!clickedTrigger && !clickedDropdown) {
                setIsOpen(false)
            }
        }

        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                setIsOpen(false)
                triggerRef.current?.focus()
            }
        }

        document.addEventListener('mousedown', handleClickOutside)
        document.addEventListener('keydown', handleKeyDown)
        return () => {
            document.removeEventListener('mousedown', handleClickOutside)
            document.removeEventListener('keydown', handleKeyDown)
        }
    }, [isOpen])

    useEffect(() => {
        if (!isOpen) {
            setDropdownStyle(null)
            return
        }

        const updateDropdownPosition = () => {
            const triggerRect = triggerRef.current?.getBoundingClientRect()
            const dropdownHeight = dropdownRef.current?.offsetHeight || 220
            if (!triggerRect) return

            const spaceBelow = window.innerHeight - triggerRect.bottom
            const spaceAbove = triggerRect.top
            const shouldOpenUpward = spaceBelow < dropdownHeight && spaceAbove > spaceBelow
            const top = shouldOpenUpward
                ? Math.max(12, triggerRect.top - dropdownHeight - 8)
                : Math.min(window.innerHeight - dropdownHeight - 12, triggerRect.bottom + 8)

            // Keep the panel inside the viewport on narrow screens.
            const width = Math.min(Math.max(triggerRect.width + 92, 220), window.innerWidth - 24)
            setDropdownStyle({
                top,
                left: Math.max(12, Math.min(triggerRect.left, window.innerWidth - width - 12)),
                width,
            })
        }

        updateDropdownPosition()
        window.addEventListener('resize', updateDropdownPosition)
        window.addEventListener('scroll', updateDropdownPosition, true)

        return () => {
            window.removeEventListener('resize', updateDropdownPosition)
            window.removeEventListener('scroll', updateDropdownPosition, true)
        }
    }, [isOpen])

    return (
        <div ref={containerRef} className="relative inline-block">
            <button
                ref={triggerRef}
                type="button"
                onClick={() => !disabled && setIsOpen(prev => !prev)}
                disabled={disabled}
                className={`inline-flex items-center gap-1.5 min-h-[2.25rem] rounded-full border px-3 py-1 text-sm font-semibold shadow-xs transition-colors duration-150 hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60 ${getStatusColor(value)}`}
                aria-expanded={isOpen}
                aria-haspopup="menu"
                aria-label={`Job status for ${jobId}`}
            >
                <span>{selectedOption.label}</span>
                <ChevronDown className={`w-4 h-4 transition-transform duration-200 ease-out-quart ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>

            {isOpen && dropdownStyle && createPortal(
                <div
                    ref={dropdownRef}
                    className="menu-panel fixed z-dropdown"
                    style={dropdownStyle}
                    role="menu"
                    aria-label="Update Status"
                >
                    <p className="px-3 pt-2 pb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500" aria-hidden="true">Update Status</p>
                    <div className="space-y-0.5">
                        {STATUS_OPTIONS.map((option) => {
                            const isSelected = option.value === value
                            const isOpenBlockedByVacancy = option.value === 'open' && zeroVacancies
                            return (
                                <button
                                    key={option.value}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={isSelected}
                                    disabled={isOpenBlockedByVacancy}
                                    onClick={() => {
                                        if (isOpenBlockedByVacancy) return
                                        setIsOpen(false)
                                        if (option.value !== value) onChange(option.value)
                                    }}
                                    className={`menu-item justify-between gap-3 py-2.5 ${isSelected ? 'bg-gray-100' : ''}`}
                                    title={isOpenBlockedByVacancy ? 'Increase vacancies before reopening' : undefined}
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${getStatusColor(option.value)}`}>
                                                {option.label}
                                            </span>
                                        </div>
                                        <p className="mt-1 text-xs font-normal text-gray-600">
                                            {isOpenBlockedByVacancy
                                                ? 'Increase vacancies before reopening'
                                                : option.description}
                                        </p>
                                    </div>
                                    {isSelected && <Check className="w-4 h-4 text-primary-700 flex-shrink-0" aria-hidden="true" />}
                                </button>
                            )
                        })}
                    </div>
                </div>,
                document.body
            )}
        </div>
    )
}

const MyListings = () => {
    const { currentUser } = useAuth()
    const [jobs, setJobs] = useState([])
    const [applications, setApplications] = useState({})
    const [loading, setLoading] = useState(true)
    const [actionLoading, setActionLoading] = useState(null)

    // Edit states
    const [editingDeadline, setEditingDeadline] = useState(null)
    const [newDeadline, setNewDeadline] = useState('')

    // Job waiting for delete confirmation (shown in a dialog)
    const [deleteTarget, setDeleteTarget] = useState(null)

    useEffect(() => {
        fetchMyJobs()
    }, [currentUser])

    const fetchMyJobs = async () => {
        if (!currentUser) return

        try {
            const { data: jobsData, error: jobsError } = await supabase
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
                .eq('employer_id', currentUser.uid)
                .order('created_at', { ascending: false })
            if (jobsError) throw jobsError

            setJobs(jobsData || [])

            const jobIds = (jobsData || []).map(j => j.id)
            const appsData = {}
            if (jobIds.length > 0) {
                const { data: appsRows, error: appsError } = await supabase
                    .from('applications')
                    .select('*')
                    .in('job_id', jobIds)
                if (appsError) console.error('Error fetching applications:', appsError)
                if (appsRows) {
                    appsRows.forEach(app => {
                        if (!appsData[app.job_id]) appsData[app.job_id] = []
                        appsData[app.job_id].push(app)
                    })
                }
            }
            setApplications(appsData)
        } catch (error) {
            console.error('Error fetching jobs:', error)
        } finally {
            setLoading(false)
        }
    }

    const updateJobStatus = async (jobId, newStatus) => {
        setActionLoading(jobId)
        try {
            const { error } = await supabase
                .from('job_postings')
                .update({ status: newStatus, updated_at: new Date().toISOString() })
                .eq('id', jobId)
            if (error) throw error
            setJobs(jobs.map(job =>
                job.id === jobId ? { ...job, status: newStatus } : job
            ))
        } catch (error) {
            console.error('Error updating job status:', error)
        } finally {
            setActionLoading(null)
        }
    }

    const startEditingDeadline = (job) => {
        setEditingDeadline(job.id)
        setNewDeadline(job.deadline || '')
    }

    const saveDeadline = async (jobId) => {
        setActionLoading(jobId)
        try {
            const { error } = await supabase
                .from('job_postings')
                .update({ deadline: newDeadline, updated_at: new Date().toISOString() })
                .eq('id', jobId)
            if (error) throw error
            setJobs(jobs.map(job =>
                job.id === jobId ? { ...job, deadline: newDeadline } : job
            ))
            setEditingDeadline(null)
        } catch (error) {
            console.error('Error updating deadline:', error)
        } finally {
            setActionLoading(null)
        }
    }

    const deleteJob = async (jobId) => {
        setActionLoading(jobId)
        try {
            const { error } = await supabase
                .from('job_postings')
                .delete()
                .eq('id', jobId)
            if (error) throw error
            setJobs(jobs.filter(job => job.id !== jobId))
        } catch (error) {
            console.error('Error deleting job:', error)
        } finally {
            setActionLoading(null)
            setDeleteTarget(null)
        }
    }

    const formatDate = (dateString, isDeadline = false) => {
        if (!dateString) return isDeadline ? 'No deadline' : 'N/A'
        return new Date(dateString).toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        })
    }

    const getStatusColor = (status) => {
        switch (status) {
            case 'open': return 'bg-emerald-50 text-emerald-800 border-emerald-200'
            case 'filled': return 'bg-primary-50 text-primary-700 border-primary-200'
            case 'closed': return 'bg-gray-50 text-gray-700 border-gray-300'
            default: return 'bg-gray-50 text-gray-700 border-gray-300'
        }
    }

    return (
        <div className="min-h-screen py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
            <div className="max-w-6xl mx-auto">
                {/* Header */}
                <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6 sm:mb-8">
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-2">My Job Listings</h1>
                        <p className="text-gray-600">Manage your job postings, track applications, and hire candidates.</p>
                    </div>
                    <Link to="/post-job" className="btn-primary mt-4 md:mt-0 sm:self-start md:self-auto shrink-0">
                        <Plus className="w-5 h-5" />
                        Post New Job
                    </Link>
                </div>

                {/* Job Cards */}
                {loading ? (
                    <JobListingSkeleton count={3} />
                ) : jobs.length === 0 ? (
                    <div className="card text-center py-12 border-dashed border-gray-300">
                        <Briefcase className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                        <p className="text-gray-600 mb-4">You have not posted any jobs yet</p>
                        <Link to="/post-job" className="btn-primary">
                            <Plus className="w-5 h-5" />
                            Post Your First Job
                        </Link>
                    </div>
                ) : (
                    <div className="space-y-6">
                        {jobs.map((job) => (
                            <div key={job.id} className="card">
                                {(() => {
                                    const applicantCount = applications[job.id]?.length || 0
                                    const pendingCount = applications[job.id]?.filter(a => a.status === 'pending').length || 0

                                    return (
                                <>
                                <div className="flex flex-col lg:flex-row gap-4 sm:gap-6">
                                    {/* Left: Job Info */}
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-start gap-3 sm:gap-4">
                                            <EmployerAvatar
                                                job={job}
                                                className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center flex-shrink-0"
                                                fallbackClassName="bg-primary-50 text-primary-700 ring-1 ring-inset ring-primary-100"
                                                textClassName="text-xl font-bold"
                                            />
                                            <div className="flex-1 min-w-0">
                                                <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-2">
                                                    <h3 className="text-lg sm:text-xl font-bold text-gray-900 break-words min-w-0">{job.title}</h3>

                                                    {/* Status Dropdown */}
                                                    <JobStatusDropdown
                                                        jobId={job.id}
                                                        value={job.status}
                                                        disabled={actionLoading === job.id}
                                                        onChange={(nextStatus) => updateJobStatus(job.id, nextStatus)}
                                                        getStatusColor={getStatusColor}
                                                        zeroVacancies={(job.vacancies ?? 0) === 0}
                                                    />

                                                    {/* No-vacancy closed hint */}
                                                    {job.status === 'closed' && (job.vacancies ?? 0) === 0 && (
                                                        <span className="badge badge-warning">
                                                            <AlertCircle className="w-3 h-3" aria-hidden="true" />
                                                            No vacancies remaining
                                                        </span>
                                                    )}

                                                    <span className={`badge ${job.filter_mode === 'strict'
                                                            ? 'badge-warning'
                                                            : 'badge-neutral'
                                                        }`}>
                                                        {job.filter_mode === 'strict' ? 'Strict Match' : 'Flexible Match'}
                                                    </span>
                                                </div>

                                                <div className="text-sm text-gray-600 space-y-1">
                                                    <div className="flex items-center gap-2">
                                                        <Clock className="w-4 h-4" aria-hidden="true" />
                                                        <span>Posted {formatDate(job.created_at)}</span>
                                                    </div>

                                                    {/* Inline Deadline Editor */}
                                                    <div className="flex items-center gap-2">
                                                        <Calendar className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                        {editingDeadline === job.id ? (
                                                            <div className="flex flex-wrap items-center gap-2 animate-fade-in">
                                                                <input
                                                                    type="date"
                                                                    value={newDeadline}
                                                                    onChange={(e) => setNewDeadline(e.target.value)}
                                                                    className="input-field w-auto min-h-[2.25rem] py-1.5"
                                                                    aria-label="Application deadline"
                                                                />
                                                                <button
                                                                    type="button"
                                                                    onClick={() => saveDeadline(job.id)}
                                                                    disabled={actionLoading === job.id}
                                                                    aria-busy={actionLoading === job.id}
                                                                    className="btn-icon text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                                                                    aria-label="Save deadline"
                                                                    title="Save deadline"
                                                                >
                                                                    <Save className="w-4 h-4" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setEditingDeadline(null)}
                                                                    className="btn-icon"
                                                                    aria-label="Cancel editing deadline"
                                                                    title="Cancel"
                                                                >
                                                                    <X className="w-4 h-4" />
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <div className="flex items-center gap-2 group">
                                                                <span className={!job.deadline ? 'text-gray-500 italic' : ''}>
                                                                    Deadline: {formatDate(job.deadline, true)}
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => startEditingDeadline(job)}
                                                                    className="btn-icon-sm -my-1 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 hover:text-primary-700"
                                                                    title="Edit deadline"
                                                                    aria-label="Edit deadline"
                                                                >
                                                                    <Edit className="w-3.5 h-3.5" />
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Right: Actions & Stats */}
                                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 border-t lg:border-t-0 lg:border-l border-gray-100 pt-4 lg:pt-0 lg:pl-6">

                                        {/* Application Stats */}
                                        <div className="flex items-center gap-4 text-center">
                                            <div className="px-4">
                                                <p className="text-2xl font-bold text-gray-900">{applicantCount}</p>
                                                <p className="text-xs text-gray-600 uppercase font-semibold">Applicants</p>
                                            </div>
                                            {pendingCount > 0 && (
                                                <div className="px-4">
                                                    <p className="text-2xl font-bold text-amber-700">{pendingCount}</p>
                                                    <p className="text-xs text-gray-600 uppercase font-semibold">Pending</p>
                                                </div>
                                            )}
                                            <div className="w-px h-8 bg-gray-200" aria-hidden="true"></div>
                                        </div>

                                        {/* Action Buttons */}
                                        <div className="flex flex-wrap gap-2">
                                            {applicantCount > 0 ? (
                                                <Link
                                                    to={`/employer/jobs/${job.id}/applicants`}
                                                    className="btn-secondary btn-sm"
                                                >
                                                    <Users className="w-4 h-4" aria-hidden="true" />
                                                    View Applicants
                                                </Link>
                                            ) : (
                                                <button
                                                    type="button"
                                                    disabled
                                                    className="btn-secondary btn-sm"
                                                    title="No applicants yet"
                                                >
                                                    <Users className="w-4 h-4" aria-hidden="true" />
                                                    No Applicants Yet
                                                </button>
                                            )}
                                            <Link
                                                to={`/edit-job/${job.id}`}
                                                className="btn-icon text-gray-600 hover:text-primary-700"
                                                title="Edit Posting"
                                                aria-label="Edit Posting"
                                            >
                                                <Edit className="w-5 h-5" />
                                            </Link>
                                            <Link
                                                to={`/jobs/${job.id}`}
                                                className="btn-icon text-gray-600 hover:text-primary-700"
                                                title="View Public Posting"
                                                aria-label="View Public Posting"
                                            >
                                                <Eye className="w-5 h-5" />
                                            </Link>
                                            <button
                                                type="button"
                                                onClick={() => setDeleteTarget(job)}
                                                disabled={actionLoading === job.id}
                                                className="btn-icon text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                                                title="Delete Posting"
                                                aria-label="Delete Posting"
                                            >
                                                <Trash2 className="w-5 h-5" />
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* Quick Applicant Preview */}
                                {applicantCount > 0 && (
                                    <div className="mt-6 pt-4 border-t border-gray-100 bg-gray-50 -mx-4 -mb-4 px-4 sm:-mx-6 sm:-mb-6 sm:px-6 py-4 rounded-b-2xl">
                                        <div className="flex items-center justify-between gap-3 mb-3">
                                            <p className="text-sm font-semibold text-gray-700">Recent Applications</p>
                                            <Link to={`/employer/jobs/${job.id}/applicants`} className="link shrink-0 py-2 text-sm">
                                                View All →
                                            </Link>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                            {applications[job.id].slice(0, 3).map((app) => (
                                                <div key={app.id} className="flex items-center justify-between gap-3 p-3 bg-white border border-gray-200 rounded-xl shadow-xs">
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        <div className="w-8 h-8 shrink-0 bg-primary-50 ring-1 ring-inset ring-primary-100 rounded-full flex items-center justify-center text-primary-700 font-bold text-xs">
                                                            {app.applicant_name?.charAt(0).toUpperCase() || 'A'}
                                                        </div>
                                                        <div className="overflow-hidden min-w-0">
                                                            <p className="text-sm font-medium text-gray-900 truncate max-w-full md:w-32">{app.applicant_name}</p>
                                                            <p className="text-xs text-gray-600 truncate">{app.applicant_email}</p>
                                                        </div>
                                                    </div>
                                                    <span className={`shrink-0 w-2 h-2 rounded-full ${app.status === 'pending' ? 'bg-amber-500' :
                                                            app.status === 'shortlisted' ? 'bg-primary-500' :
                                                                app.status === 'hired' ? 'bg-emerald-500' : 'bg-danger-500'
                                                        }`} title={app.status}>
                                                        <span className="sr-only">{app.status}</span>
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                </>
                                    )
                                })()}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <Modal
                open={!!deleteTarget}
                onClose={() => setDeleteTarget(null)}
                title="Delete job listing?"
                description="Are you sure you want to delete this job listing? This cannot be undone."
                size="sm"
                dismissible={!deleteTarget || actionLoading !== deleteTarget.id}
                footer={
                    <>
                        <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => setDeleteTarget(null)}
                            disabled={!!deleteTarget && actionLoading === deleteTarget.id}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className="btn-danger"
                            onClick={() => deleteTarget && deleteJob(deleteTarget.id)}
                            disabled={!!deleteTarget && actionLoading === deleteTarget.id}
                            aria-busy={!!deleteTarget && actionLoading === deleteTarget.id}
                        >
                            {deleteTarget && actionLoading === deleteTarget.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Trash2 className="w-4 h-4" />
                            )}
                            Delete listing
                        </button>
                    </>
                }
            >
                {deleteTarget && (
                    <p className="text-sm text-gray-700">
                        Listing: <span className="font-semibold text-gray-900">{deleteTarget.title}</span>
                    </p>
                )}
            </Modal>
        </div>
    )
}

export default MyListings
