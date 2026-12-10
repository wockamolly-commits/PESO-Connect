import { useState } from 'react'
import { Building2, User, Trash2 } from 'lucide-react'
import PendingReverificationBadge from '../common/PendingReverificationBadge'
import { DeleteUserModal } from './DeleteUserModal'

/**
 * Flat table view for employers or jobseekers — mirrors the User Management
 * table style, scoped to a single role.
 *
 * @param {'employer'|'jobseeker'} role
 */
const RoleUserTable = ({
    users,
    role = 'jobseeker',
    canDelete = false,
    onDelete,
    searchQuery = '',
}) => {
    const [pendingDelete, setPendingDelete] = useState(null)

    const isEmployer = role === 'employer'

    const getStatusField = (u) =>
        isEmployer
            ? (u.employer_status || 'pending')
            : (u.jobseeker_status || 'pending')

    const getStatusLabel = (status) => {
        if (status === 'verified' || status === 'approved') return 'Verified'
        return status.charAt(0).toUpperCase() + status.slice(1)
    }

    const getStatusColor = (status) => {
        if (status === 'verified' || status === 'approved') return { dot: 'bg-emerald-500', text: 'badge-success' }
        if (status === 'pending') return { dot: 'bg-amber-500', text: 'badge-warning' }
        if (status === 'expired') return { dot: 'bg-orange-500', text: 'bg-orange-50 text-orange-800 ring-orange-600/25' }
        return { dot: 'bg-danger-500', text: 'badge-error' }
    }

    const getName = (u) => {
        if (isEmployer) return u.company_name || u.representative_name || u.name || '—'
        return u.display_name || u.full_name || u.name || '—'
    }

    const filteredUsers = users.filter(u => {
        if (!searchQuery.trim()) return true
        const q = searchQuery.toLowerCase()
        return (
            (getName(u)).toLowerCase().includes(q) ||
            (u.email || '').toLowerCase().includes(q)
        )
    })

    const handleDeleteSuccess = (deletedId) => {
        setPendingDelete(null)
        if (onDelete) onDelete({ id: deletedId })
    }

    return (
        <>
            <div className="bg-white border border-gray-200 rounded-2xl shadow-card overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px]">
                        <thead>
                            <tr className="bg-gray-50 border-b border-gray-200">
                                <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">
                                    {isEmployer ? 'Company' : 'Name'}
                                </th>
                                <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">Email</th>
                                <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">Status</th>
                                <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">Joined</th>
                                {canDelete && (
                                    <th scope="col" className="text-left text-xs uppercase tracking-wide text-gray-600 font-semibold px-5 py-3">Actions</th>
                                )}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {filteredUsers.length === 0 ? (
                                <tr>
                                    <td colSpan={canDelete ? 5 : 4} className="text-center py-16 text-gray-600">
                                        No {isEmployer ? 'employers' : 'jobseekers'} found.
                                    </td>
                                </tr>
                            ) : (
                                filteredUsers.map(user => {
                                    const status = getStatusField(user)
                                    const colors = getStatusColor(status)
                                    return (
                                        <tr key={user.id} className="hover:bg-gray-50 transition-colors">
                                            <td className="px-5 py-4">
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
                                                        isEmployer ? 'bg-accent-50' : 'bg-primary-50'
                                                    }`}>
                                                        {isEmployer
                                                            ? <Building2 className="w-4 h-4 text-accent-800" aria-hidden="true" />
                                                            : <User className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                                        }
                                                    </div>
                                                    <p className="text-sm font-medium text-gray-900 truncate max-w-[180px] sm:max-w-[220px]">
                                                        {getName(user)}
                                                    </p>
                                                </div>
                                            </td>
                                            <td className="px-5 py-4 text-sm text-gray-700 break-all">{user.email}</td>
                                            <td className="px-5 py-4">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className={`badge ${colors.text}`}>
                                                        <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${colors.dot}`} />
                                                        {getStatusLabel(status)}
                                                    </span>
                                                    {(status === 'verified' || status === 'approved') && user.profile_modified_since_verification && (
                                                        <PendingReverificationBadge />
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-5 py-4 text-sm text-gray-600 tabular">
                                                {user.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}
                                            </td>
                                            {canDelete && (
                                                <td className="px-5 py-4">
                                                    <button
                                                        onClick={() => setPendingDelete(user)}
                                                        type="button"
                                                        className="btn-icon-sm hover:text-danger-700 hover:bg-danger-50"
                                                        title="Delete user"
                                                        aria-label={`Delete ${getName(user)}`}
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </td>
                                            )}
                                        </tr>
                                    )
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {pendingDelete && (
                <DeleteUserModal
                    user={pendingDelete}
                    onClose={() => setPendingDelete(null)}
                    onSuccess={handleDeleteSuccess}
                />
            )}
        </>
    )
}

export { RoleUserTable }
export default RoleUserTable
