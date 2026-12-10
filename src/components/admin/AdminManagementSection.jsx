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
            <div className="animate-fade-in flex items-center justify-center py-24">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
            </div>
        )
    }

    return (
        <div className="animate-fade-in">
            <div className="mb-6">
                <h2 className="text-xl sm:text-2xl font-bold text-white mb-1">Admin Management</h2>
                <p className="text-slate-400 text-sm">Manage admin access levels and permissions</p>
            </div>

            {/* Invite sub-admin (super-admin only) */}
            {canManage && (
                <div className="mb-6 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                        {inviteSuccess && (
                            <div className="flex items-start sm:items-center gap-2 text-sm text-emerald-400 break-words">
                                <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5 sm:mt-0" />
                                {inviteSuccess}
                            </div>
                        )}
                    </div>
                    <button
                        onClick={() => setShowInviteModal(true)}
                        className="flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] w-full sm:w-auto flex-shrink-0 bg-indigo-600 text-white rounded-xl hover:bg-indigo-500 transition-colors font-medium text-sm"
                    >
                        <Plus className="w-4 h-4" />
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

                    return (
                        <div key={user.id} className="relative">
                            {isPinned && (
                                <div className="absolute -left-2 -top-2 z-10 animate-bounce-subtle">
                                    <div className="bg-emerald-500 p-1.5 rounded-lg shadow-lg shadow-emerald-500/20 border border-emerald-400">
                                        <Pin className="w-4 h-4 text-white fill-current" />
                                    </div>
                                </div>
                            )}
                            <div className={`bg-slate-900/80 border rounded-2xl overflow-hidden transition-all duration-300 ${
                                isPinned ? 'border-emerald-500/30 ring-1 ring-emerald-500/20 shadow-lg shadow-emerald-500/5' : 'border-slate-800'
                            }`}>
                                <div
                                    className="flex items-center justify-between gap-3 p-4 sm:p-5 cursor-pointer"
                                    onClick={() => {
                                        if (isExpanded) setFeedback(prev => ({ ...prev, [user.id]: null }))
                                        setExpandedId(isExpanded ? null : user.id)
                                    }}
                                >
                                    <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                                            isPinned ? 'bg-emerald-500/15' : 'bg-indigo-500/15'
                                        }`}>
                                            <Shield className={`w-5 h-5 ${isPinned ? 'text-emerald-400' : 'text-indigo-400'}`} />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-slate-200 truncate">{user.name || user.email}</p>
                                            <p className="text-xs text-slate-500 truncate">{user.email}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0">
                                        {canManage && user.id !== currentUser?.id && level === 'sub-admin' && (
                                            <button
                                                onClick={(e) => { e.stopPropagation(); setPendingDelete(user) }}
                                                className="p-2.5 sm:p-1.5 text-slate-600 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                                                title="Delete sub-admin"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        )}
                                        <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                                            level === 'admin'
                                                ? 'bg-emerald-500/15 text-emerald-400'
                                                : level === 'sub-admin'
                                                    ? 'bg-amber-500/15 text-amber-400'
                                                    : 'bg-slate-700 text-slate-400'
                                        }`}>
                                            {level}
                                        </span>
                                        {isExpanded
                                            ? <ChevronUp className="w-5 h-5 text-slate-600" />
                                            : <ChevronDown className="w-5 h-5 text-slate-600" />
                                        }
                                    </div>
                                </div>

                                {isExpanded && (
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
                                )}
                            </div>
                        </div>
                    )
                })}

                {adminUsers.length === 0 && (
                    <div className="text-center py-16">
                        <UserCog className="w-12 h-12 text-slate-700 mx-auto mb-3" />
                        <p className="text-slate-500 font-medium">No admin users found.</p>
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
        <div className="px-4 sm:px-5 pb-5 border-t border-slate-800 pt-5 animate-fade-in">
            {isSelf && (
                <div className="mb-4 p-3 bg-amber-500/10 border border-amber-500/25 rounded-lg">
                    <p className="text-xs text-amber-400">You cannot modify your own access record.</p>
                </div>
            )}
            {/* Admin level */}
            <div className="mb-4">
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Admin Level</p>
                {isReadOnly ? (
                    <span className="text-sm text-slate-300 capitalize">{adminLevel}</span>
                ) : (
                    <div className="flex flex-wrap gap-3">
                        {['admin', 'sub-admin'].map(lvl => (
                            <button
                                key={lvl}
                                onClick={() => setAdminLevel(lvl)}
                                className={`px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 rounded-lg text-sm font-medium transition-colors ${
                                    adminLevel === lvl
                                        ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                                        : 'bg-slate-800 text-slate-400 border border-slate-700 hover:text-slate-200'
                                }`}
                            >
                                {lvl}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* Permissions */}
            <div className="mb-5">
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
                    {adminLevel === 'admin' ? 'All permissions granted (super-admin)' : 'Granted Permissions'}
                </p>
                {adminLevel === 'admin' ? (
                    <p className="text-xs text-slate-500">Super-admins receive all permissions implicitly.</p>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {DELEGATABLE_PERMISSIONS.map(perm => (
                            <label
                                key={perm}
                                className={`flex items-center gap-3 p-3 sm:p-2.5 min-h-[44px] rounded-lg border transition-colors ${
                                    isReadOnly
                                        ? 'border-slate-800 cursor-default'
                                        : 'border-slate-700/50 hover:border-slate-600 cursor-pointer'
                                } ${selectedPerms.includes(perm) ? 'bg-indigo-500/10 border-indigo-500/30' : 'bg-slate-800/40'}`}
                            >
                                <input
                                    type="checkbox"
                                    checked={selectedPerms.includes(perm)}
                                    onChange={() => !isReadOnly && togglePerm(perm)}
                                    disabled={isReadOnly}
                                    className="w-4 h-4 accent-indigo-500 flex-shrink-0"
                                />
                                <span className="text-xs text-slate-300">{getPermissionLabel(perm)}</span>
                            </label>
                        ))}
                    </div>
                )}
            </div>

            {/* Excessive permissions warning */}
            {!isReadOnly && adminLevel === 'sub-admin' && selectedPerms.length >= Math.ceil(DELEGATABLE_PERMISSIONS.length * 0.8) && (
                <div className="mb-4 p-3 bg-amber-500/10 border border-amber-500/25 rounded-lg flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                    <div>
                        <p className="text-xs text-amber-400 font-medium">High permission count</p>
                        <p className="text-xs text-amber-400/70 mt-0.5">
                            This sub-admin has {selectedPerms.length} of {DELEGATABLE_PERMISSIONS.length} permissions — near-full access.
                            Consider promoting to super-admin if they need complete control, or reduce permissions to match their actual scope.
                        </p>
                    </div>
                </div>
            )}

            {/* Super-admin-only notice */}
            {!isReadOnly && adminLevel === 'sub-admin' && (
                <div className="mb-4 p-3 bg-slate-800/60 border border-slate-700 rounded-lg">
                    <p className="text-xs text-slate-400">
                        The following permissions are always super-admin only and cannot be delegated:
                        {' '}{SUPER_ADMIN_ONLY_PERMISSIONS.map(getPermissionLabel).join(', ')}.
                    </p>
                </div>
            )}

            {/* Save */}
            {!isReadOnly && (
                <div className="flex flex-wrap items-center gap-3">
                    <button
                        onClick={() => onSave(user.id, adminLevel, selectedPerms)}
                        disabled={saving}
                        className="flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] w-full min-[400px]:w-auto bg-indigo-600 text-white rounded-xl hover:bg-indigo-500 transition-colors font-medium text-sm disabled:opacity-50"
                    >
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                        Save Changes
                    </button>
                    {feedback && (
                        <span className={`text-xs font-medium ${feedback === 'Saved' ? 'text-emerald-400' : 'text-red-400'}`}>
                            {feedback}
                        </span>
                    )}
                </div>
            )}

            {isReadOnly && (
                <p className="text-xs text-slate-500">Only super-admins can modify access records.</p>
            )}
        </div>
    )
}

export { AdminManagementSection }
export default AdminManagementSection
