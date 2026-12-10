import {
    Users, CheckCircle, XCircle, Clock,
    Building2, Activity, ChevronRight, AlertTriangle
} from 'lucide-react'
import { hasAdminPermission, isSuperAdmin } from '../../utils/adminPermissions'

const StatCard = ({ label, value, color, icon: Icon }) => (
    <div className="bg-white border border-gray-200 rounded-2xl shadow-card p-4 sm:p-5">
        <div className={`w-10 h-10 mb-3 rounded-xl flex items-center justify-center ${color}`}>
            <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
        <p className="text-2xl sm:text-3xl font-bold text-gray-900 tabular mb-1">{value}</p>
        <p className="text-xs text-gray-600 font-medium uppercase tracking-wide">{label}</p>
    </div>
)

const ProgressBar = ({ label, count, color, total }) => (
    <div>
        <div className="flex items-center justify-between gap-3 text-sm mb-1.5">
            <span className="text-gray-700 min-w-0 truncate">{label}</span>
            <span className="text-gray-900 font-semibold tabular">{count}</span>
        </div>
        <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
            <div
                className={`h-full ${color} rounded-full transition-[width] duration-700 ease-out-quart`}
                style={{ width: `${total > 0 ? (count / total) * 100 : 0}%` }}
            />
        </div>
    </div>
)

const OverviewSection = ({ allUsers: rawAllUsers, employers: rawEmployers, dashboardCounts = {}, employerCounts: rawEmployerCounts, jobseekerCounts: rawJobseekerCounts, setActiveSection, setActiveTab, adminAccess }) => {
    const isSuper = isSuperAdmin(adminAccess)

    // Granular overview permissions
    const canViewOverall = isSuper || hasAdminPermission(adminAccess, 'view_overall_overview')
    const canViewEmployerOverview = isSuper || hasAdminPermission(adminAccess, 'view_employer_overview')
    const canViewJobseekerOverview = isSuper || hasAdminPermission(adminAccess, 'view_jobseeker_overview')

    // ── Defensive data scoping ──
    // Strip anything outside this admin's overview permission scope.
    const ZERO_COUNTS = { pending: 0, approved: 0, verified: 0, rejected: 0, expired: 0, total: 0 }
    const employerCounts = (canViewOverall || canViewEmployerOverview) ? rawEmployerCounts : ZERO_COUNTS
    const jobseekerCounts = (canViewOverall || canViewJobseekerOverview) ? rawJobseekerCounts : ZERO_COUNTS

    const allUsers = isSuper
        ? rawAllUsers
        : rawAllUsers.filter(u => {
            if ((canViewOverall || canViewEmployerOverview) && u.role === 'employer') return true
            if ((canViewOverall || canViewJobseekerOverview) && u.role === 'user' && u.subtype === 'jobseeker') return true
            return false
        })
    const employers = (canViewOverall || canViewEmployerOverview) ? rawEmployers : []
    const totalUsers = dashboardCounts['users.total'] ?? allUsers.length
    const roleCounts = {
        jobseekers: dashboardCounts['jobseekers.total'] ?? allUsers.filter(u => u.role === 'user' && u.subtype === 'jobseeker').length,
        homeowners: dashboardCounts['users.homeowners'] ?? allUsers.filter(u => u.role === 'user' && u.subtype === 'homeowner').length,
        employers: dashboardCounts['employers.total'] ?? employers.length,
        admins: dashboardCounts['users.admins'] ?? allUsers.filter(u => u.role === 'admin').length,
    }

    // Build stat cards based on permissions
    const stats = []

    if (canViewOverall) {
        stats.push({ label: 'Total Users', value: totalUsers, color: 'bg-primary-50 text-primary-700', icon: Users })
        stats.push({ label: 'Pending Review', value: employerCounts.pending + jobseekerCounts.pending, color: 'bg-amber-50 text-amber-700', icon: Clock })
        stats.push({ label: 'Verified', value: employerCounts.approved + jobseekerCounts.verified, color: 'bg-emerald-50 text-emerald-700', icon: CheckCircle })
        stats.push({ label: 'Expired', value: (employerCounts.expired || 0) + (jobseekerCounts.expired || 0), color: 'bg-orange-50 text-orange-700', icon: AlertTriangle })
        stats.push({ label: 'Rejected', value: employerCounts.rejected + jobseekerCounts.rejected, color: 'bg-danger-50 text-danger-700', icon: XCircle })
    } else if (canViewEmployerOverview && !canViewJobseekerOverview) {
        stats.push({ label: 'Total Employers', value: employerCounts.total, color: 'bg-accent-50 text-accent-800', icon: Building2 })
        stats.push({ label: 'Pending', value: employerCounts.pending, color: 'bg-amber-50 text-amber-700', icon: Clock })
        stats.push({ label: 'Approved', value: employerCounts.approved, color: 'bg-emerald-50 text-emerald-700', icon: CheckCircle })
        stats.push({ label: 'Expired', value: employerCounts.expired || 0, color: 'bg-orange-50 text-orange-700', icon: AlertTriangle })
        stats.push({ label: 'Rejected', value: employerCounts.rejected, color: 'bg-danger-50 text-danger-700', icon: XCircle })
    } else if (canViewJobseekerOverview && !canViewEmployerOverview) {
        stats.push({ label: 'Total Jobseekers', value: jobseekerCounts.total, color: 'bg-primary-50 text-primary-700', icon: Users })
        stats.push({ label: 'Pending', value: jobseekerCounts.pending, color: 'bg-amber-50 text-amber-700', icon: Clock })
        stats.push({ label: 'Verified', value: jobseekerCounts.verified, color: 'bg-emerald-50 text-emerald-700', icon: CheckCircle })
        stats.push({ label: 'Expired', value: jobseekerCounts.expired || 0, color: 'bg-orange-50 text-orange-700', icon: AlertTriangle })
        stats.push({ label: 'Rejected', value: jobseekerCounts.rejected, color: 'bg-danger-50 text-danger-700', icon: XCircle })
    } else if (canViewEmployerOverview && canViewJobseekerOverview) {
        // Both scoped permissions but NOT view_overall_overview — show scoped combined
        stats.push({ label: 'Employers', value: employerCounts.total, color: 'bg-accent-50 text-accent-800', icon: Building2 })
        stats.push({ label: 'Jobseekers', value: jobseekerCounts.total, color: 'bg-primary-50 text-primary-700', icon: Users })
        stats.push({ label: 'Pending Review', value: employerCounts.pending + jobseekerCounts.pending, color: 'bg-amber-50 text-amber-700', icon: Clock })
        stats.push({ label: 'Verified', value: employerCounts.approved + (jobseekerCounts.verified || 0), color: 'bg-emerald-50 text-emerald-700', icon: CheckCircle })
        stats.push({ label: 'Rejected', value: employerCounts.rejected + jobseekerCounts.rejected, color: 'bg-danger-50 text-danger-700', icon: XCircle })
    }

    const scopeLabel = canViewOverall
        ? 'Platform statistics and recent activity'
        : canViewEmployerOverview && canViewJobseekerOverview
            ? 'Employer & Jobseeker statistics for your assigned scope'
            : canViewEmployerOverview
                ? 'Employer statistics for your assigned scope'
                : 'Jobseeker statistics for your assigned scope'

    return (
        <div className="animate-fade-in">
            {/* Section header */}
            <div className="mb-6 sm:mb-8">
                <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1">Dashboard Overview</h2>
                <p className="text-gray-600 text-sm">{scopeLabel}</p>
            </div>

            {/* Stat cards */}
            <div className={`grid grid-cols-1 min-[400px]:grid-cols-2 ${stats.length > 4 ? 'md:grid-cols-3 lg:grid-cols-5' : 'lg:grid-cols-4'} gap-3 sm:gap-4 mb-6 sm:mb-8`}>
                {stats.map((stat, i) => (
                    <StatCard key={i} {...stat} />
                ))}
            </div>

            {/* Role breakdown — only for view_overall_overview */}
            {canViewOverall && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6 sm:mb-8">
                    <div className="bg-white border border-gray-200 rounded-2xl shadow-card p-5 sm:p-6">
                        <h3 className="text-sm font-semibold text-gray-700 mb-4 flex items-center gap-2 uppercase tracking-wide">
                            <Activity className="w-4 h-4 text-primary-700" aria-hidden="true" />
                            Users by Role
                        </h3>
                        <div className="space-y-3">
                            {[
                                { label: 'Jobseekers', count: roleCounts.jobseekers, color: 'bg-primary-600' },
                                { label: 'Homeowners', count: roleCounts.homeowners, color: 'bg-emerald-500' },
                                { label: 'Employers', count: roleCounts.employers, color: 'bg-accent-500' },
                                { label: 'Admins', count: roleCounts.admins, color: 'bg-primary-900' },
                            ].map((item, i) => (
                                <ProgressBar key={i} {...item} total={totalUsers} />
                            ))}
                        </div>
                    </div>

                    <div className="bg-white border border-gray-200 rounded-2xl shadow-card p-5 sm:p-6">
                        <h3 className="text-sm font-semibold text-gray-700 mb-4 flex items-center gap-2 uppercase tracking-wide">
                            <Building2 className="w-4 h-4 text-accent-800" aria-hidden="true" />
                            Employer Status
                        </h3>
                        <div className="space-y-3">
                            {[
                                { label: 'Pending', count: employerCounts.pending, color: 'bg-amber-500' },
                                { label: 'Approved', count: employerCounts.approved, color: 'bg-emerald-500' },
                                { label: 'Expired', count: employerCounts.expired || 0, color: 'bg-orange-500' },
                                { label: 'Rejected', count: employerCounts.rejected, color: 'bg-danger-500' },
                            ].map((item, i) => (
                                <ProgressBar key={i} {...item} total={employerCounts.total} />
                            ))}
                        </div>
                    </div>

                    <div className="bg-white border border-gray-200 rounded-2xl shadow-card p-5 sm:p-6">
                        <h3 className="text-sm font-semibold text-gray-700 mb-4 flex items-center gap-2 uppercase tracking-wide">
                            <Users className="w-4 h-4 text-primary-700" aria-hidden="true" />
                            Jobseeker Status
                        </h3>
                        <div className="space-y-3">
                            {[
                                { label: 'Pending', count: jobseekerCounts.pending, color: 'bg-amber-500' },
                                { label: 'Verified', count: jobseekerCounts.verified, color: 'bg-emerald-500' },
                                { label: 'Expired', count: jobseekerCounts.expired || 0, color: 'bg-orange-500' },
                                { label: 'Rejected', count: jobseekerCounts.rejected, color: 'bg-danger-500' },
                            ].map((item, i) => (
                                <ProgressBar key={i} {...item} total={jobseekerCounts.total} />
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Scoped breakdown — sub-admins without view_overall_overview */}
            {!canViewOverall && (
                <div className="grid grid-cols-1 gap-4 mb-6 sm:mb-8 max-w-lg">
                    {canViewEmployerOverview && (
                        <div className="bg-white border border-gray-200 rounded-2xl shadow-card p-5 sm:p-6">
                            <h3 className="text-sm font-semibold text-gray-700 mb-4 flex items-center gap-2 uppercase tracking-wide">
                                <Building2 className="w-4 h-4 text-accent-800" aria-hidden="true" />
                                Employer Status Breakdown
                            </h3>
                            <div className="space-y-3">
                                {[
                                    { label: 'Pending', count: employerCounts.pending, color: 'bg-amber-500' },
                                    { label: 'Approved', count: employerCounts.approved, color: 'bg-emerald-500' },
                                    { label: 'Expired', count: employerCounts.expired || 0, color: 'bg-orange-500' },
                                    { label: 'Rejected', count: employerCounts.rejected, color: 'bg-danger-500' },
                                ].map((item, i) => (
                                    <ProgressBar key={i} {...item} total={employerCounts.total} />
                                ))}
                            </div>
                        </div>
                    )}
                    {canViewJobseekerOverview && (
                        <div className="bg-white border border-gray-200 rounded-2xl shadow-card p-5 sm:p-6">
                            <h3 className="text-sm font-semibold text-gray-700 mb-4 flex items-center gap-2 uppercase tracking-wide">
                                <Users className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                Jobseeker Status Breakdown
                            </h3>
                            <div className="space-y-3">
                                {[
                                    { label: 'Pending', count: jobseekerCounts.pending, color: 'bg-amber-500' },
                                    { label: 'Verified', count: jobseekerCounts.verified, color: 'bg-emerald-500' },
                                    { label: 'Expired', count: jobseekerCounts.expired || 0, color: 'bg-orange-500' },
                                    { label: 'Rejected', count: jobseekerCounts.rejected, color: 'bg-danger-500' },
                                ].map((item, i) => (
                                    <ProgressBar key={i} {...item} total={jobseekerCounts.total} />
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Quick actions — only show sections the admin has access to */}
            <div className="space-y-4">
                {(canViewOverall || canViewEmployerOverview) && employerCounts.pending > 0 && (
                    <div className="bg-accent-50 border border-accent-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 flex-shrink-0 bg-white border border-accent-200 rounded-xl flex items-center justify-center">
                                <Building2 className="w-5 h-5 text-accent-800" aria-hidden="true" />
                            </div>
                            <div>
                                <p className="text-accent-900 font-medium text-sm">{employerCounts.pending} employer{employerCounts.pending !== 1 ? 's' : ''} awaiting review</p>
                                <p className="text-accent-900 text-xs">Review pending employer applications</p>
                            </div>
                        </div>
                        <button
                            onClick={() => { setActiveSection('employers'); setActiveTab('pending') }}
                            type="button"
                            className="btn-secondary btn-sm w-full sm:w-auto flex-shrink-0"
                        >
                            Review Now <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </div>
                )}

                {(canViewOverall || canViewJobseekerOverview) && jobseekerCounts.pending > 0 && (
                    <div className="bg-primary-50 border border-primary-100 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 flex-shrink-0 bg-white border border-primary-100 rounded-xl flex items-center justify-center">
                                <Users className="w-5 h-5 text-primary-700" aria-hidden="true" />
                            </div>
                            <div>
                                <p className="text-primary-900 font-medium text-sm">{jobseekerCounts.pending} jobseeker{jobseekerCounts.pending !== 1 ? 's' : ''} awaiting review</p>
                                <p className="text-primary-800 text-xs">Review pending jobseeker registrations</p>
                            </div>
                        </div>
                        <button
                            onClick={() => { setActiveSection('jobseekers'); setActiveTab('pending') }}
                            type="button"
                            className="btn-secondary btn-sm w-full sm:w-auto flex-shrink-0"
                        >
                            Review Now <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </div>
                )}
            </div>
        </div>
    )
}

export { OverviewSection }
export default OverviewSection
