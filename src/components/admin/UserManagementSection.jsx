import { useState } from 'react'
import { Shield, Building2, User, Trash2, Loader2, AlertTriangle, RefreshCw, ArrowDownAZ, ArrowUpZA } from 'lucide-react'
import PendingReverificationBadge from '../common/PendingReverificationBadge'
import { DeleteUserModal } from './DeleteUserModal'

const ROLE_OPTIONS = [
    { value: 'all', label: 'All roles' },
    { value: 'jobseeker', label: 'Jobseekers' },
    { value: 'employer', label: 'Employers' },
    { value: 'homeowner', label: 'Homeowners' },
]
const ADMIN_ROLE_OPTION = { value: 'admin', label: 'Admins' }

const STATUS_OPTIONS = [
    { value: 'all', label: 'All statuses' },
    { value: 'pending', label: 'Pending' },
    { value: 'approved', label: 'Verified' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'expired', label: 'Expired' },
]

const STATUS_STYLES = {
    verified: { label: 'Verified', dot: 'bg-emerald-400', text: 'text-emerald-400' },
    pending: { label: 'Pending', dot: 'bg-amber-400', text: 'text-amber-400' },
    expired: { label: 'Expired', dot: 'bg-orange-400', text: 'text-orange-400' },
    rejected: { label: 'Rejected', dot: 'bg-red-400', text: 'text-red-400' },
}

const isEmployer = (user) => user.role === 'employer'
const isJobseeker = (user) => user.role === 'user' && user.subtype === 'jobseeker'

// Verification lives on the role profile for employers and jobseekers, and on
// the base users row for everyone else. This mirrors how admin_search_users
// applies its status filter, so the badge always agrees with the filter.
export const getUserStatus = (user) => {
    let status
    if (isEmployer(user)) status = user.employer_status || 'pending'
    else if (isJobseeker(user)) status = user.jobseeker_status || 'pending'
    else status = user.is_verified ? 'verified' : 'pending'

    status = String(status).toLowerCase()
    return status === 'approved' ? 'verified' : status
}

export const getUserDisplayName = (user) => {
    if (isEmployer(user)) return user.company_name || user.representative_name || user.name || '—'
    if (isJobseeker(user)) return user.display_name || user.full_name || user.name || '—'
    return user.name || '—'
}

const selectClassName =
    'flex-1 sm:flex-none min-w-[140px] px-3 py-3 bg-slate-900/80 border border-slate-800 rounded-xl text-slate-200 text-base sm:text-sm focus:border-indigo-500/50 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all'

const UserManagementSection = ({
    allUsers = [],
    totalCount = 0,
    hasMore = false,
    isFetching = false,
    isLoadingMore = false,
    onLoadMore,
    loadError = null,
    onRetry,
    searchQuery = '',
    setSearchQuery,
    filters,
    setFilters,
    sortOrder = 'desc',
    setSortOrder,
    canFilterAdmins = false,
    canDeleteUsers = false,
    adminAccessRows = [],
    currentUserId = null,
    onDeleteUser,
}) => {
    const [pendingDelete, setPendingDelete] = useState(null)

    const roleFilter = filters?.role || 'all'
    const statusFilter = filters?.verificationStatus || 'all'
    const roleOptions = canFilterAdmins ? [...ROLE_OPTIONS, ADMIN_ROLE_OPTION] : ROLE_OPTIONS
    const hasActiveCriteria = Boolean(searchQuery.trim()) || roleFilter !== 'all' || statusFilter !== 'all'

    const isSuperAdminRow = (userId) =>
        adminAccessRows.some(r => r.user_id === userId && r.admin_level === 'admin')

    const showDeleteButton = (user) =>
        canDeleteUsers &&
        user.id !== currentUserId &&
        !isSuperAdminRow(user.id)

    const handleDeleteSuccess = (deletedUserId) => {
        setPendingDelete(null)
        if (onDeleteUser) onDeleteUser(deletedUserId)
    }

    const clearCriteria = () => {
        setSearchQuery?.('')
        setFilters?.(prev => ({ ...prev, role: 'all', verificationStatus: 'all' }))
    }

    const columnCount = canDeleteUsers ? 5 : 4
    const showInitialLoading = isFetching && allUsers.length === 0

    return (
        <div className="animate-fade-in">
            <div className="mb-6">
                <h2 className="text-xl sm:text-2xl font-bold text-white mb-1">User Management</h2>
                <p className="text-slate-400 text-sm">All registered users on the platform</p>
            </div>

            {/* Search, filters, sort. Searching and filtering run on the server
                across every user, not only the rows already loaded. */}
            <div className="flex flex-col gap-3 lg:flex-row mb-4">
                <div className="relative flex-1">
                    <svg className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
                    </svg>
                    <input
                        type="text"
                        placeholder="Search users by name, company or email..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery?.(e.target.value)}
                        className="w-full pl-11 pr-4 py-3 bg-slate-900/80 border border-slate-800 rounded-xl text-slate-200 placeholder-slate-500 focus:border-indigo-500/50 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all text-base sm:text-sm"
                    />
                </div>
                <div className="flex flex-wrap gap-3">
                    <select
                        aria-label="Filter by role"
                        value={roleFilter}
                        onChange={(e) => { const role = e.target.value; setFilters?.(prev => ({ ...prev, role })) }}
                        className={selectClassName}
                    >
                        {roleOptions.map(option => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                    </select>
                    <select
                        aria-label="Filter by status"
                        value={statusFilter}
                        onChange={(e) => { const verificationStatus = e.target.value; setFilters?.(prev => ({ ...prev, verificationStatus })) }}
                        className={selectClassName}
                    >
                        {STATUS_OPTIONS.map(option => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                    </select>
                    {setSortOrder && (
                        <button
                            type="button"
                            onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
                            className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-800 text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800/50 transition-all whitespace-nowrap"
                        >
                            {sortOrder === 'asc' ? <ArrowDownAZ className="w-4 h-4" /> : <ArrowUpZA className="w-4 h-4" />}
                            {sortOrder === 'asc' ? 'Oldest first' : 'Newest first'}
                        </button>
                    )}
                </div>
            </div>

            {/* Result count */}
            <div className="flex items-center justify-between gap-3 mb-3 min-h-[1.25rem]">
                <p className="text-sm text-slate-400" aria-live="polite">
                    {loadError
                        ? ''
                        : showInitialLoading
                            ? 'Loading users…'
                            : (
                                <>
                                    Showing <span className="font-semibold text-slate-200">{allUsers.length}</span> of{' '}
                                    <span className="font-semibold text-slate-200">{totalCount}</span>{' '}
                                    {hasActiveCriteria ? 'matching ' : ''}{totalCount === 1 ? 'user' : 'users'}
                                </>
                            )}
                </p>
                {isFetching && !showInitialLoading && (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-500" aria-label="Refreshing" />
                )}
            </div>

            {/* Users table */}
            <div className="bg-slate-900/80 backdrop-blur-sm border border-slate-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                    <table className={`w-full ${!loadError && allUsers.length > 0 ? 'min-w-[640px]' : ''}`}>
                        <thead>
                            <tr className="border-b border-slate-800">
                                <th className="text-left text-xs uppercase tracking-wider text-slate-500 font-semibold px-5 py-4">User</th>
                                <th className="text-left text-xs uppercase tracking-wider text-slate-500 font-semibold px-5 py-4">Role</th>
                                <th className="text-left text-xs uppercase tracking-wider text-slate-500 font-semibold px-5 py-4">Status</th>
                                <th className="text-left text-xs uppercase tracking-wider text-slate-500 font-semibold px-5 py-4">Joined</th>
                                {canDeleteUsers && (
                                    <th className="text-left text-xs uppercase tracking-wider text-slate-500 font-semibold px-5 py-4">Actions</th>
                                )}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50">
                            {loadError ? (
                                <tr>
                                    <td colSpan={columnCount} className="text-center py-14 px-5">
                                        <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto mb-3" />
                                        <p className="text-slate-300 font-semibold mb-1">Could not load users</p>
                                        <p className="text-slate-500 text-sm mb-4">{loadError}</p>
                                        {onRetry && (
                                            <button
                                                type="button"
                                                onClick={onRetry}
                                                className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-medium transition-colors"
                                            >
                                                <RefreshCw className="w-4 h-4" /> Retry
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ) : showInitialLoading ? (
                                <tr>
                                    <td colSpan={columnCount} className="text-center py-16">
                                        <Loader2 className="w-6 h-6 animate-spin text-indigo-400 mx-auto" />
                                    </td>
                                </tr>
                            ) : allUsers.length === 0 ? (
                                <tr>
                                    <td colSpan={columnCount} className="text-center py-14 px-5">
                                        <p className="text-slate-300 font-semibold mb-1">
                                            {hasActiveCriteria ? 'No users match your search or filters' : 'No users to show'}
                                        </p>
                                        <p className="text-slate-500 text-sm">
                                            {hasActiveCriteria
                                                ? 'Try a different search term or clear the filters.'
                                                : 'There are no registered users in your access scope yet.'}
                                        </p>
                                        {hasActiveCriteria && (
                                            <button
                                                type="button"
                                                onClick={clearCriteria}
                                                className="mt-4 px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-slate-300 text-sm font-medium transition-colors"
                                            >
                                                Clear search and filters
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ) : allUsers.map(user => {
                                const status = getUserStatus(user)
                                const statusStyle = STATUS_STYLES[status] || {
                                    label: status.charAt(0).toUpperCase() + status.slice(1),
                                    dot: 'bg-slate-400',
                                    text: 'text-slate-400',
                                }

                                return (
                                    <tr key={user.id} className="hover:bg-slate-800/30 transition-colors">
                                        <td className="px-5 py-4">
                                            <div className="flex items-center gap-3">
                                                <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
                                                    user.role === 'admin' ? 'bg-indigo-500/15'
                                                    : user.role === 'employer' ? 'bg-violet-500/15'
                                                    : 'bg-blue-500/15'
                                                }`}>
                                                    {user.role === 'admin'
                                                        ? <Shield className="w-4 h-4 text-indigo-400" />
                                                        : user.role === 'employer'
                                                            ? <Building2 className="w-4 h-4 text-violet-400" />
                                                            : <User className="w-4 h-4 text-blue-400" />
                                                    }
                                                </div>
                                                <div className="min-w-0 max-w-[260px]">
                                                    <p className="text-sm font-medium text-slate-200 break-words">{getUserDisplayName(user)}</p>
                                                    <p className="text-xs text-slate-500 break-all">{user.email}</p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-5 py-4">
                                            <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold capitalize whitespace-nowrap ${
                                                user.role === 'admin' ? 'bg-indigo-500/15 text-indigo-400'
                                                : user.role === 'employer' ? 'bg-violet-500/15 text-violet-400'
                                                : 'bg-blue-500/15 text-blue-400'
                                            }`}>
                                                {user.subtype || user.role}
                                            </span>
                                        </td>
                                        <td className="px-5 py-4">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className={`flex items-center gap-1.5 text-xs font-medium ${statusStyle.text}`}>
                                                    <span className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} />
                                                    {statusStyle.label}
                                                </span>
                                                {status === 'verified' && user.profile_modified_since_verification && (
                                                    <PendingReverificationBadge />
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-5 py-4 text-xs text-slate-500 whitespace-nowrap">
                                            {user.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}
                                        </td>
                                        {canDeleteUsers && (
                                            <td className="px-5 py-4">
                                                {showDeleteButton(user) && (
                                                    <button
                                                        onClick={() => setPendingDelete(user)}
                                                        className="p-2.5 sm:p-1.5 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center text-slate-600 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                                                        title="Delete user"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </td>
                                        )}
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            {hasMore && !loadError && (
                <div className="flex justify-center mt-5">
                    <button
                        type="button"
                        onClick={onLoadMore}
                        disabled={isLoadingMore}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-3 sm:py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-medium transition-colors disabled:opacity-60"
                    >
                        {isLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                        {isLoadingMore ? 'Loading…' : `Load more (${Math.max(0, totalCount - allUsers.length)} remaining)`}
                    </button>
                </div>
            )}

            {pendingDelete && (
                <DeleteUserModal
                    user={pendingDelete}
                    onClose={() => setPendingDelete(null)}
                    onSuccess={handleDeleteSuccess}
                />
            )}
        </div>
    )
}

export { UserManagementSection }
export default UserManagementSection
