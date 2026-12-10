import { useState } from 'react'
import { Shield, Building2, User, Trash2, Loader2, AlertTriangle, RefreshCw, ArrowDownAZ, ArrowUpZA, Search } from 'lucide-react'
import Select from '../common/Select'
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
    verified: { label: 'Verified', dot: 'bg-emerald-500', text: 'badge-success' },
    pending: { label: 'Pending', dot: 'bg-amber-500', text: 'badge-warning' },
    expired: { label: 'Expired', dot: 'bg-orange-500', text: 'bg-orange-50 text-orange-800 ring-orange-600/25' },
    rejected: { label: 'Rejected', dot: 'bg-danger-500', text: 'badge-error' },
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
                <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1">User Management</h2>
                <p className="text-gray-600 text-sm">All registered users on the platform</p>
            </div>

            {/* Search, filters, sort. Searching and filtering run on the server
                across every user, not only the rows already loaded. */}
            <div className="flex flex-col gap-3 lg:flex-row mb-4">
                <div className="input-group flex-1">
                    <Search className="input-icon" aria-hidden="true" />
                    <input
                        type="search"
                        aria-label="Search users"
                        placeholder="Search users by name, company or email..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery?.(e.target.value)}
                        className="input-field pl-10"
                    />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <Select
                        ariaLabel="Filter by role"
                        size="sm"
                        className="flex-1 sm:flex-none min-w-[150px]"
                        value={roleFilter}
                        onChange={(role) => { setFilters?.(prev => ({ ...prev, role })) }}
                        options={roleOptions}
                    />
                    <Select
                        ariaLabel="Filter by status"
                        size="sm"
                        className="flex-1 sm:flex-none min-w-[150px]"
                        value={statusFilter}
                        onChange={(verificationStatus) => { setFilters?.(prev => ({ ...prev, verificationStatus })) }}
                        options={STATUS_OPTIONS}
                    />
                    {setSortOrder && (
                        <button
                            type="button"
                            onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
                            className="btn-secondary btn-sm flex-1 sm:flex-none"
                        >
                            {sortOrder === 'asc' ? <ArrowDownAZ className="w-4 h-4" aria-hidden="true" /> : <ArrowUpZA className="w-4 h-4" aria-hidden="true" />}
                            {sortOrder === 'asc' ? 'Oldest first' : 'Newest first'}
                        </button>
                    )}
                </div>
            </div>

            {/* Result count */}
            <div className="flex items-center justify-between gap-3 mb-3 min-h-[1.25rem]">
                <p className="text-sm text-gray-600" aria-live="polite">
                    {loadError
                        ? ''
                        : showInitialLoading
                            ? 'Loading users…'
                            : (
                                <>
                                    Showing <span className="font-semibold text-gray-900">{allUsers.length}</span> of{' '}
                                    <span className="font-semibold text-gray-900">{totalCount}</span>{' '}
                                    {hasActiveCriteria ? 'matching ' : ''}{totalCount === 1 ? 'user' : 'users'}
                                </>
                            )}
                </p>
                {isFetching && !showInitialLoading && (
                    <Loader2 className="w-4 h-4 animate-spin text-gray-500" aria-label="Refreshing" />
                )}
            </div>

            {/* Users table */}
            <div className="bg-white border border-gray-200 rounded-2xl shadow-card overflow-hidden">
                <div className="overflow-x-auto">
                    <table className={`w-full ${!loadError && allUsers.length > 0 ? 'min-w-[640px]' : ''}`}>
                        <thead>
                            <tr className="bg-gray-50 border-b border-gray-200">
                                <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">User</th>
                                <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">Role</th>
                                <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">Status</th>
                                <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">Joined</th>
                                {canDeleteUsers && (
                                    <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">Actions</th>
                                )}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {loadError ? (
                                <tr>
                                    <td colSpan={columnCount} className="text-center py-14 px-5">
                                        <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto mb-3" aria-hidden="true" />
                                        <p className="text-gray-900 font-semibold mb-1">Could not load users</p>
                                        <p className="text-gray-600 text-sm mb-4">{loadError}</p>
                                        {onRetry && (
                                            <button
                                                type="button"
                                                onClick={onRetry}
                                                className="btn-primary btn-sm"
                                            >
                                                <RefreshCw className="w-4 h-4" aria-hidden="true" /> Retry
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ) : showInitialLoading ? (
                                <tr>
                                    <td colSpan={columnCount} className="text-center py-16">
                                        <Loader2 className="w-6 h-6 animate-spin text-primary-700 mx-auto" aria-label="Loading users" />
                                    </td>
                                </tr>
                            ) : allUsers.length === 0 ? (
                                <tr>
                                    <td colSpan={columnCount} className="text-center py-14 px-5">
                                        <p className="text-gray-900 font-semibold mb-1">
                                            {hasActiveCriteria ? 'No users match your search or filters' : 'No users to show'}
                                        </p>
                                        <p className="text-gray-600 text-sm">
                                            {hasActiveCriteria
                                                ? 'Try a different search term or clear the filters.'
                                                : 'There are no registered users in your access scope yet.'}
                                        </p>
                                        {hasActiveCriteria && (
                                            <button
                                                type="button"
                                                onClick={clearCriteria}
                                                className="btn-secondary btn-sm mt-4"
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
                                    dot: 'bg-gray-400',
                                    text: 'badge-neutral',
                                }

                                return (
                                    <tr key={user.id} className="hover:bg-gray-50 transition-colors">
                                        <td className="px-5 py-4">
                                            <div className="flex items-center gap-3">
                                                <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
                                                    user.role === 'admin' ? 'bg-primary-100'
                                                    : user.role === 'employer' ? 'bg-accent-50'
                                                    : 'bg-primary-50'
                                                }`}>
                                                    {user.role === 'admin'
                                                        ? <Shield className="w-4 h-4 text-primary-800" aria-hidden="true" />
                                                        : user.role === 'employer'
                                                            ? <Building2 className="w-4 h-4 text-accent-800" aria-hidden="true" />
                                                            : <User className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                                    }
                                                </div>
                                                <div className="min-w-0 max-w-[260px]">
                                                    <p className="text-sm font-medium text-gray-900 break-words">{getUserDisplayName(user)}</p>
                                                    <p className="text-xs text-gray-600 break-all">{user.email}</p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-5 py-4">
                                            <span className={`badge capitalize whitespace-nowrap ${
                                                user.role === 'admin' ? 'bg-primary-100 text-primary-900 ring-primary-700/20'
                                                : user.role === 'employer' ? 'bg-accent-50 text-accent-900 ring-accent-600/30'
                                                : 'badge-info'
                                            }`}>
                                                {user.subtype || user.role}
                                            </span>
                                        </td>
                                        <td className="px-5 py-4">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className={`badge ${statusStyle.text}`}>
                                                    <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} />
                                                    {statusStyle.label}
                                                </span>
                                                {status === 'verified' && user.profile_modified_since_verification && (
                                                    <PendingReverificationBadge />
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-5 py-4 text-sm text-gray-600 tabular whitespace-nowrap">
                                            {user.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}
                                        </td>
                                        {canDeleteUsers && (
                                            <td className="px-5 py-4">
                                                {showDeleteButton(user) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setPendingDelete(user)}
                                                        className="btn-icon-sm hover:text-danger-700 hover:bg-danger-50"
                                                        title="Delete user"
                                                        aria-label={`Delete ${getUserDisplayName(user)}`}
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
                        aria-busy={isLoadingMore}
                        className="btn-secondary w-full sm:w-auto"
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
