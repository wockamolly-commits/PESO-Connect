import { useState } from 'react'
import { supabase } from '../../config/supabase'
import { AlertCircle, AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import Modal from '../common/Modal'

const ROLE_BADGE = {
    employer: 'bg-accent-50 text-accent-800 ring-accent-600/30',
    admin: 'badge-info',
}

const DeleteUserModal = ({ user, onClose, onSuccess }) => {
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')

    const handleDelete = async () => {
        setError('')
        setLoading(true)
        try {
            const { data: { session }, error: sessionError } = await supabase.auth.refreshSession()
            if (sessionError || !session?.access_token) {
                throw new Error('Your session has expired. Please log in again.')
            }

            const res = await supabase.functions.invoke('delete-user', {
                body: { target_id: user.id },
                headers: { Authorization: `Bearer ${session.access_token}` },
            })

            if (res.error) {
                let message = 'Delete failed.'
                try {
                    const errBody = await res.error.context?.json?.()
                    if (errBody?.error) message = errBody.error
                    else message = res.error.message || message
                } catch {
                    message = res.error.message || message
                }
                throw new Error(message)
            }

            if (res.data?.error) throw new Error(res.data.error)
            onSuccess(user.id)
        } catch (err) {
            setError(err.message || 'Failed to delete user.')
        } finally {
            setLoading(false)
        }
    }

    return (
        <Modal
            open
            onClose={onClose}
            title="Delete User"
            description="This action cannot be undone"
            size="md"
            dismissible={!loading}
            footer={
                <>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={loading}
                        className="btn-secondary"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleDelete}
                        disabled={loading}
                        aria-busy={loading}
                        className="btn-danger"
                    >
                        {loading
                            ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                            : <Trash2 className="w-4 h-4" aria-hidden="true" />
                        }
                        Delete User
                    </button>
                </>
            }
        >
            <div className="space-y-4">
                <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl">
                    <p className="text-sm font-medium text-gray-900 break-words">{user.name || '—'}</p>
                    <p className="text-sm text-gray-600 mt-0.5 break-all">{user.email}</p>
                    <span className={`mt-2 badge capitalize ${ROLE_BADGE[user.role] || 'badge-neutral'}`}>
                        {user.subtype || user.role}
                    </span>
                </div>

                <div className="alert-warning">
                    <AlertTriangle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                    <p>
                        This will permanently delete the user&apos;s account, profile, and all associated data. This action cannot be undone.
                    </p>
                </div>

                {error && (
                    <div className="alert-error" role="alert">
                        <AlertCircle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                        <p>{error}</p>
                    </div>
                )}
            </div>
        </Modal>
    )
}

export { DeleteUserModal }
export default DeleteUserModal
