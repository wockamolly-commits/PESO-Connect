import { useState, useEffect } from 'react'
import { supabase } from '../../config/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { ALL_PERMISSIONS, SUPER_ADMIN_ONLY_PERMISSIONS, isSuperAdmin, getPermissionLabel } from '../../utils/adminPermissions'
import { Shield, UserCog, Save, Loader2, ChevronDown, ChevronUp, Plus, CheckCircle, Trash2, AlertTriangle, Pin } from 'lucide-react'
import { InviteAdminModal } from './InviteAdminModal'
import { DeleteUserModal } from './DeleteUserModal'

// Permissions a super-admin may delegate to sub-admins
const DELEGATABLE_PERMISSIONS = ALL_PERMISSIONS.filter(
    p => !SUPER_ADMIN_ONLY_PERMISSIONS.includes(p)
)

const AdminManagementSection = ({ adminAccess }) => {
    const [adminUsers, setAdminUsers] = useState([])
    const [accessRows, setAccessRows] = useState([])
    const [loading, setLoading] = useState(true)
    const [expandedId, setExpandedId] = useState(null)
    const [saving, setSaving] = useState('')
    const [feedback, setFeedback] = useState({})
    const [showInviteModal, setShowInviteModal] = useState(false)
    const [inviteSuccess, setInviteSuccess] = useState('')
    const [pendingDelete, setPendingDelete] = useState(null)

    const { currentUser } = useAuth()
    const canManage = isSuperAdmin(adminAccess)

    useEffect(() => {
        fetchAdminData()
    }, [])

    const fetchAdminData = async () => {
        setLoading(true)
        try {
            const { data: users, error: usersError } = await supabase
                .from('users')
                .select('id, email, name, role, created_at')
                .eq('role', 'admin')
            if (usersError) throw usersError

            const { data: access, error: accessError } = await supabase
                .from('admin_access')
                .select('*')
            if (accessError) throw accessError

            // Sort users so that super-admins appear first
            const sortedUsers = (users || []).sort((a, b) => {
                const aLevel = (access || []).find(r => r.user_id === a.id)?.admin_level === 'admin' ? 0 : 1
                const bLevel = (access || []).find(r => r.user_id === b.id)?.admin_level === 'admin' ? 0 : 1
                return aLevel - bLevel
            })

            setAdminUsers(sortedUsers)
            setAccessRows(access || [])
        } catch (err) {
            console.error('Error loading admin data:', err)
        } finally {
            setLoading(false)
        }
    }

    const getAccessRow = (userId) => accessRows.find(r => r.user_id === userId) || null

    const handleSaveAccess = async (userId, adminLevel, permissions) => {
        setSaving(userId)
        setFeedback(prev => ({ ...prev, [userId]: null }))
        try {
            const now = new Date().toISOString()
            const { error } = await supabase
                .from('admin_access')
                .upsert({
                    user_id: userId,
                    admin_level: adminLevel,
                    permissions: adminLevel === 'admin' ? ALL_PERMISSIONS : permissions,
                    updated_at: now,
                }, { onConflict: 'user_id' })
            if (error) throw error
            setFeedback(prev => ({ ...prev, [userId]: 'Saved' }))
            await fetchAdminData()
        } catch (err) {
            console.error('Error saving access:', err)
            setFeedback(prev => ({ ...prev, [userId]: 'Error saving' }))
        } finally {
            setSaving('')
        }
    }

    const handleInviteSuccess = async (email) => {
        setShowInviteModal(false)
        setInviteSuccess(`Invite sent to ${email}. They will receive a link to set up their account.`)
        setTimeout(() => setInviteSuccess(''), 8000)
        await fetchAdminData()
    }

    if (loading) {
        return (
            <div className="animate-fade-in flex items-center justify-center py-24" role="status" aria-label="Loading admins">
                <Loader2 className="w-6 h-6 animate-spin text-primary-700" aria-hidden="true" />
            </div>
        )
    }

    return (
        <div className="animate-fade-in">
            <div className="mb-6">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-gray-900 mb-1">Admin Management</h2>
                <p className="text-gray-600 text-sm">Manage admin access levels and permissions</p>
            </div>

            {/* Invite sub-admin (super-admin only) */}
            {canManage && (
                <div className="mb-6 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                        {inviteSuccess && (
                            <div className="alert-success break-words" role="status">
                                <CheckCircle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                                <p className="min-w-0">{inviteSuccess}</p>
                            </div>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={() => setShowInviteModal(true)}
                        className="btn-primary w-full sm:w-auto flex-shrink-0"
                    >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        Invite Sub-Admin
                    </button>
                </div>
            )}

            {/* Invite modal */}
            {showInviteModal && (
                <InviteAdminModal
                    onClose={() => setShowInviteModal(false)}
                    onSuccess={handleInviteSuccess}
                />
            )}

            {/* Admin user list */}
            <div className="space-y-3">
                {adminUsers.map(user => {
                    const access = getAccessRow(user.id)
                    const isExpanded = expandedId === user.id
                    const level = access?.admin_level || 'no access record'
                    const grantedPerms = access?.permissions || []
                    const isPinned = level === 'admin'
                    const toggleExpanded = () => {
                        if (isExpanded) setFeedback(prev => ({ ...prev, [user.id]: null }))
                        setExpandedId(isExpanded ? null : user.id)
                    }
                    const panelId = `admin-access-${user.id}`

                    return (
                        <div key={user.id} className="relative">
                            {isPinned && (
                                <div className="absolute -left-2 -top-2 z-10" title="Super-admin">
                                    <div className="bg-emerald-600 p-1.5 rounded-lg shadow-xs ring-2 ring-white">
                                        <Pin className="w-4 h-4 text-white fill-current" aria-hidden="true" />
                                    </div>
                                </div>
                            )}
                            <div className={`bg-white border rounded-2xl shadow-card overflow-hidden ${
                                isPinned ? 'border-emerald-300' : 'border-gray-200'
                            }`}>
                                <div
                                    className="flex items-center justify-between gap-3 p-4 sm:p-5 cursor-pointer transition-colors duration-150 hover:bg-gray-50"
                                    onClick={toggleExpanded}
                                >
                                    <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                                            isPinned ? 'bg-emerald-50' : 'bg-primary-50'
                                        }`}>
                                            <Shield className={`w-5 h-5 ${isPinned ? 'text-emerald-700' : 'text-primary-700'}`} aria-hidden="true" />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-gray-900 truncate">{user.name || user.email}</p>
                                            <p className="text-sm text-gray-600 truncate">{user.email}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0">
                                        {canManage && user.id !== currentUser?.id && level === 'sub-admin' && (
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); setPendingDelete(user) }}
                                                className="btn-icon-sm hover:text-danger-700 hover:bg-danger-50"
                                                title="Delete sub-admin"
                                                aria-label={`Delete sub-admin ${user.name || user.email}`}
                                            >
                                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                                            </button>
                                        )}
                                        <span className={`badge whitespace-nowrap ${
                                            level === 'admin'
                                                ? 'badge-success'
                                                : level === 'sub-admin'
                                                    ? 'badge-warning'
                                                    : 'badge-neutral'
                                        }`}>
                                            {level}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); toggleExpanded() }}
                                            className="btn-icon-sm"
                                            aria-expanded={isExpanded}
                                            aria-controls={isExpanded ? panelId : undefined}
                                            aria-label={`${isExpanded ? 'Hide' : 'Show'} access for ${user.name || user.email}`}
                                        >
                                            {isExpanded
                                                ? <ChevronUp className="w-5 h-5" aria-hidden="true" />
                                                : <ChevronDown className="w-5 h-5" aria-hidden="true" />
                                            }
                                        </button>
                                    </div>
                                </div>

                                {isExpanded && (
                                    <div id={panelId}>
                                        <AdminAccessEditor
                                            key={user.id}
                                            user={user}
                                            access={access}
                                            canManage={canManage && user.id !== currentUser?.id}
                                            isSelf={user.id === currentUser?.id}
                                            saving={saving === user.id}
                                            feedback={feedback[user.id]}
                                            onSave={handleSaveAccess}
                                        />
                                    </div>
                                )}
                            </div>
                        </div>
                    )
                })}

                {adminUsers.length === 0 && (
                    <div className="text-center py-16">
                        <UserCog className="w-12 h-12 text-gray-400 mx-auto mb-3" aria-hidden="true" />
                        <p className="text-gray-600 font-medium">No admin users found.</p>
                    </div>
                )}
            </div>

            {pendingDelete && (
                <DeleteUserModal
                    user={pendingDelete}
                    onClose={() => setPendingDelete(null)}
                    onSuccess={() => {
                        setPendingDelete(null)
                        fetchAdminData()
                    }}
                />
            )}
        </div>
    )
}

const AdminAccessEditor = ({ user, access, canManage, isSelf, saving, feedback, onSave }) => {
    const [adminLevel, setAdminLevel] = useState(access?.admin_level || 'sub-admin')
    const [selectedPerms, setSelectedPerms] = useState(access?.permissions || [])

    const togglePerm = (perm) => {
        setSelectedPerms(prev =>
            prev.includes(perm) ? prev.filter(p => p !== perm) : [...prev, perm]
        )
    }

    const isReadOnly = !canManage

    return (
        <div className="px-4 sm:px-5 pb-5 border-t border-gray-200 pt-5 animate-fade-in">
            {isSelf && (
                <div className="alert-warning mb-4">
                    <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                    <p>You cannot modify your own access record.</p>
                </div>
            )}
            {/* Admin level */}
            <div className="mb-5">
                <p className="label" id={`admin-level-label-${user.id}`}>Admin Level</p>
                {isReadOnly ? (
                    <span className="text-sm text-gray-800 capitalize">{adminLevel}</span>
                ) : (
                    <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`admin-level-label-${user.id}`}>
                        {['admin', 'sub-admin'].map(lvl => (
                            <button
                                key={lvl}
                                type="button"
                                onClick={() => setAdminLevel(lvl)}
                                aria-pressed={adminLevel === lvl}
                                className="chip"
                            >
                                {lvl}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* Permissions */}
            <div className="mb-5">
                <p className="label">
                    {adminLevel === 'admin' ? 'All permissions granted (super-admin)' : 'Granted Permissions'}
                </p>
                {adminLevel === 'admin' ? (
                    <p className="text-sm text-gray-600">Super-admins receive all permissions implicitly.</p>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {DELEGATABLE_PERMISSIONS.map(perm => (
                            <label
                                key={perm}
                                className={`choice-card items-center gap-3 p-3 min-h-[2.75rem] ${
                                    isReadOnly ? 'cursor-default hover:border-gray-300' : ''
                                }`}
                            >
                                <input
                                    type="checkbox"
                                    checked={selectedPerms.includes(perm)}
                                    onChange={() => !isReadOnly && togglePerm(perm)}
                                    disabled={isReadOnly}
                                    className="checkbox mt-0"
                                />
                                <span className="text-sm text-gray-800">{getPermissionLabel(perm)}</span>
                            </label>
                        ))}
                    </div>
                )}
            </div>

            {/* Excessive permissions warning */}
            {!isReadOnly && adminLevel === 'sub-admin' && selectedPerms.length >= Math.ceil(DELEGATABLE_PERMISSIONS.length * 0.8) && (
                <div className="alert-warning mb-4">
                    <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                    <div>
                        <p className="font-semibold">High permission count</p>
                        <p className="mt-0.5">
                            This sub-admin has {selectedPerms.length} of {DELEGATABLE_PERMISSIONS.length} permissions — near-full access.
                            Consider promoting to super-admin if they need complete control, or reduce permissions to match their actual scope.
                        </p>
                    </div>
                </div>
            )}

            {/* Super-admin-only notice */}
            {!isReadOnly && adminLevel === 'sub-admin' && (
                <div className="mb-4 p-3 bg-gray-50 border border-gray-200 rounded-xl">
                    <p className="text-sm text-gray-700">
                        The following permissions are always super-admin only and cannot be delegated:
                        {' '}{SUPER_ADMIN_ONLY_PERMISSIONS.map(getPermissionLabel).join(', ')}.
                    </p>
                </div>
            )}

            {/* Save */}
            {!isReadOnly && (
                <div className="flex flex-wrap items-center gap-3">
                    <button
                        type="button"
                        onClick={() => onSave(user.id, adminLevel, selectedPerms)}
                        disabled={saving}
                        aria-busy={saving}
                        className="btn-primary w-full min-[400px]:w-auto"
                    >
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
                        Save Changes
                    </button>
                    {feedback && (
                        <span role="status" className={`text-sm font-medium ${feedback === 'Saved' ? 'text-emerald-700' : 'text-danger-700'}`}>
                            {feedback}
                        </span>
                    )}
                </div>
            )}

            {isReadOnly && (
                <p className="text-sm text-gray-600">Only super-admins can modify access records.</p>
            )}
        </div>
    )
}

export { AdminManagementSection }
export default AdminManagementSection
