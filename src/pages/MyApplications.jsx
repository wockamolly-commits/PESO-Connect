import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../config/supabase'
import { useAuth } from '../contexts/AuthContext'
import {
    FileText,
    Clock,
    CheckCircle,
    XCircle,
    Loader2,
    Briefcase,
    ArrowRight,
    Star,
    Ban,
    ChevronDown,
    ChevronUp,
    MessageSquare
} from 'lucide-react'
import { ApplicationsSkeleton, StatCardSkeleton } from '../components/LoadingSkeletons'

const MyApplications = () => {
    const { currentUser } = useAuth()
    const [applications, setApplications] = useState([])
    const [loading, setLoading] = useState(true)
    const [filterStatus, setFilterStatus] = useState('all')
    const [withdrawingId, setWithdrawingId] = useState(null)
    const [showWithdrawConfirm, setShowWithdrawConfirm] = useState(null)
    const [statusHistory, setStatusHistory] = useState({})
    const [expandedTimeline, setExpandedTimeline] = useState(null)

    useEffect(() => {
        fetchApplications()
    }, [currentUser])

    const fetchApplications = async () => {
        if (!currentUser) return

        try {
            const { data, error } = await supabase
                .from('applications')
                .select('*, job_postings(status, employer_id)')
                .eq('user_id', currentUser.uid)
                .order('created_at', { ascending: false })
            if (error) throw error
            setApplications(data || [])
        } catch (error) {
            console.error('Error fetching applications:', error)
        } finally {
            setLoading(false)
        }
    }

    const handleWithdraw = async (appId) => {
        setWithdrawingId(appId)
        try {
            const { error } = await supabase
                .from('applications')
                .update({ status: 'withdrawn', updated_at: new Date().toISOString() })
                .eq('id', appId)
            if (error) throw error
            setApplications(applications.map(app =>
                app.id === appId ? { ...app, status: 'withdrawn' } : app
            ))
        } catch (error) {
            console.error('Error withdrawing application:', error)
        } finally {
            setWithdrawingId(null)
            setShowWithdrawConfirm(null)
        }
    }

    const toggleTimeline = async (appId) => {
        if (expandedTimeline === appId) {
            setExpandedTimeline(null)
            return
        }
        setExpandedTimeline(appId)
        if (!statusHistory[appId]) {
            const { data } = await supabase
                .from('application_status_history')
                .select('*')
                .eq('application_id', appId)
                .order('changed_at', { ascending: true })
            if (data) setStatusHistory(prev => ({ ...prev, [appId]: data }))
        }
    }

    const getStatusIcon = (status) => {
        switch (status) {
            case 'pending':
                return <Clock className="w-5 h-5 text-amber-600" aria-hidden="true" />
            case 'shortlisted':
                return <Star className="w-5 h-5 text-primary-600" aria-hidden="true" />
            case 'hired':
                return <CheckCircle className="w-5 h-5 text-emerald-600" aria-hidden="true" />
            case 'rejected':
                return <XCircle className="w-5 h-5 text-danger-600" aria-hidden="true" />
            case 'withdrawn':
                return <Ban className="w-5 h-5 text-gray-500" aria-hidden="true" />
            default:
                return <Clock className="w-5 h-5 text-gray-500" aria-hidden="true" />
        }
    }

    const getStatusBadge = (status) => {
        const badges = {
            pending: 'badge-warning',
            shortlisted: 'badge-info',
            hired: 'badge-success',
            rejected: 'badge-error',
            withdrawn: 'badge-neutral'
        }
        return badges[status] || 'badge-warning'
    }

    const formatDate = (dateString) => {
        if (!dateString) return 'N/A'
        return new Date(dateString).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        })
    }

    const stats = {
        total: applications.length,
        pending: applications.filter(a => a.status === 'pending').length,
        shortlisted: applications.filter(a => a.status === 'shortlisted').length,
        hired: applications.filter(a => a.status === 'hired').length
    }

    const filteredApplications = filterStatus === 'all'
        ? applications
        : applications.filter(app => app.status === filterStatus)

    const filterTabs = ['all', 'pending', 'shortlisted', 'hired', 'rejected', 'withdrawn']

    return (
        <div className="min-h-screen py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
            <div className="max-w-5xl mx-auto">
                {/* Header */}
                <div className="mb-6 sm:mb-8">
                    <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-2">My Applications</h1>
                    <p className="text-gray-600">Track the status of your job applications</p>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-8">
                    <div className="card text-center">
                        <p className="text-2xl font-bold text-gray-900">{stats.total}</p>
                        <p className="text-sm text-gray-600">Total Applied</p>
                    </div>
                    <div className="card text-center">
                        <p className="text-2xl font-bold text-amber-700">{stats.pending}</p>
                        <p className="text-sm text-gray-600">Pending</p>
                    </div>
                    <div className="card text-center">
                        <p className="text-2xl font-bold text-primary-700">{stats.shortlisted}</p>
                        <p className="text-sm text-gray-600">Shortlisted</p>
                    </div>
                    <div className="card text-center">
                        <p className="text-2xl font-bold text-emerald-700">{stats.hired}</p>
                        <p className="text-sm text-gray-600">Hired</p>
                    </div>
                </div>

                {/* Filter Tabs */}
                <div className="tab-list flex w-full mb-6" role="tablist" aria-label="Filter applications by status">
                    {filterTabs.map(status => (
                        <button
                            key={status}
                            onClick={() => setFilterStatus(status)}
                            role="tab"
                            aria-selected={filterStatus === status}
                            aria-current={filterStatus === status ? 'true' : undefined}
                            className="tab flex-shrink-0 capitalize"
                        >
                            {status}
                            {status !== 'all' && (
                                <span className="ml-0.5 text-xs text-gray-500">
                                    ({applications.filter(a => a.status === status).length})
                                </span>
                            )}
                        </button>
                    ))}
                </div>

                {/* Applications List */}
                {loading ? (
                    <ApplicationsSkeleton count={3} />
                ) : filteredApplications.length === 0 ? (
                    <div className="card text-center py-10 sm:py-12">
                        <FileText className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                        <p className="text-gray-600 mb-4">
                            {filterStatus === 'all'
                                ? 'You have not applied to any jobs yet'
                                : `No ${filterStatus} applications`}
                        </p>
                        {filterStatus === 'all' && (
                            <Link to="/jobs" className="btn-primary inline-flex items-center gap-2">
                                <Briefcase className="w-5 h-5" />
                                Browse Jobs
                            </Link>
                        )}
                    </div>
                ) : (
                    <div className="space-y-3 sm:space-y-4">
                        {filteredApplications.map((app) => (
                            <div key={app.id} className="card">
                                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                                    <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                                        <div className="w-10 h-10 sm:w-12 sm:h-12 bg-primary-50 text-primary-700 ring-1 ring-inset ring-primary-100 rounded-xl flex items-center justify-center font-bold flex-shrink-0">
                                            {app.job_title?.charAt(0).toUpperCase() || 'J'}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <h3 className="text-base sm:text-lg font-semibold text-gray-900 break-words">
                                                {app.job_title}
                                                {app.job_postings?.status && app.job_postings.status !== 'open' && (
                                                    <span className="ml-2 badge badge-error text-xs">Job Closed</span>
                                                )}
                                            </h3>
                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600 mt-1">
                                                <span className="flex items-center gap-1">
                                                    <Clock className="w-4 h-4" />
                                                    Applied {formatDate(app.created_at)}
                                                </span>
                                            </div>
                                            {app.justification_text && (
                                                <div className="mt-2 p-2 bg-gray-50 rounded-lg">
                                                    <p className="text-xs text-gray-600 mb-1">Your justification:</p>
                                                    <p className="text-sm text-gray-700">{app.justification_text}</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                                        <div className="flex items-center gap-2 mr-auto md:mr-0">
                                            {getStatusIcon(app.status)}
                                            <span className={`badge capitalize ${getStatusBadge(app.status)}`}>
                                                {app.status}
                                            </span>
                                        </div>

                                        {/* Withdraw Button */}
                                        {app.status === 'pending' && (
                                            showWithdrawConfirm === app.id ? (
                                                <div className="flex items-center gap-2 sm:gap-1">
                                                    <button
                                                        onClick={() => handleWithdraw(app.id)}
                                                        disabled={withdrawingId === app.id}
                                                        aria-busy={withdrawingId === app.id}
                                                        className="btn-danger btn-sm"
                                                    >
                                                        {withdrawingId === app.id ? (
                                                            <Loader2 className="w-4 h-4 animate-spin" />
                                                        ) : 'Confirm'}
                                                    </button>
                                                    <button
                                                        onClick={() => setShowWithdrawConfirm(null)}
                                                        className="btn-secondary btn-sm"
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    onClick={() => setShowWithdrawConfirm(app.id)}
                                                    className="btn-danger-soft btn-sm"
                                                >
                                                    Withdraw
                                                </button>
                                            )
                                        )}

                                        {app.job_postings?.employer_id && (
                                            <Link
                                                to={`/messages?startWith=${app.job_postings.employer_id}&jobId=${app.job_id}&jobTitle=${encodeURIComponent(app.job_title)}`}
                                                className="btn-icon"
                                                title="Message Employer"
                                                aria-label="Message Employer"
                                            >
                                                <MessageSquare className="w-5 h-5" />
                                            </Link>
                                        )}
                                        <Link
                                            to={`/jobs/${app.job_id}`}
                                            className="btn-icon"
                                            title="View Job"
                                            aria-label="View Job"
                                        >
                                            <ArrowRight className="w-5 h-5" />
                                        </Link>
                                    </div>
                                </div>

                                {/* Timeline toggle */}
                                <button
                                    onClick={() => toggleTimeline(app.id)}
                                    aria-expanded={expandedTimeline === app.id}
                                    className="btn-ghost btn-sm mt-3 -ml-3 text-gray-600"
                                >
                                    {expandedTimeline === app.id ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                    Status Timeline
                                </button>

                                {expandedTimeline === app.id && (
                                    <div className="mt-3 pl-4 border-l-2 border-gray-200 space-y-3">
                                        {!statusHistory[app.id] ? (
                                            <div className="flex items-center gap-2 text-xs text-gray-600">
                                                <Loader2 className="w-3 h-3 animate-spin" />
                                                Loading...
                                            </div>
                                        ) : statusHistory[app.id].length === 0 ? (
                                            <p className="text-xs text-gray-600">No history available</p>
                                        ) : (
                                            statusHistory[app.id].map((entry, i) => (
                                                <div key={entry.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 relative">
                                                    <div className={`w-2.5 h-2.5 rounded-full -ml-[1.3125rem] flex-shrink-0 ${
                                                        i === statusHistory[app.id].length - 1
                                                            ? 'bg-primary-500'
                                                            : 'bg-gray-300'
                                                    }`} />
                                                    <span className={`text-xs font-medium capitalize ${
                                                        i === statusHistory[app.id].length - 1
                                                            ? 'text-gray-900'
                                                            : 'text-gray-600'
                                                    }`}>{entry.status}</span>
                                                    <span className="text-xs text-gray-500">
                                                        {new Date(entry.changed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                                    </span>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}

export default MyApplications
