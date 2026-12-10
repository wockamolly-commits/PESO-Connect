import { useState } from 'react'
import { supabase } from '../../config/supabase'
import { Mail, Loader2, AlertCircle } from 'lucide-react'
import { getPermissionLabel } from '../../utils/adminPermissions'
import Modal from '../common/Modal'
import Select from '../common/Select'

const ROLE_TEMPLATES = [
    {
        id: 'employer_validator',
        label: 'Employer Validator',
        description: 'Reviews, approves/rejects, and re-verifies employer registrations.',
        permissions: ['view_employer_overview', 'view_employers', 'approve_employers', 'reject_employers', 'reverify_employer_profiles'],
    },
    {
        id: 'jobseeker_support',
        label: 'Jobseeker Support',
        description: 'Reviews, approves/rejects, and re-verifies jobseeker accounts.',
        permissions: ['view_jobseeker_overview', 'view_jobseekers', 'approve_jobseekers', 'reject_jobseekers', 'reverify_jobseeker_profiles'],
    },
]

const ROLE_TEMPLATE_OPTIONS = ROLE_TEMPLATES.map((template) => ({
    value: template.id,
    label: template.label,
    description: template.description,
}))

const InviteAdminModal = ({ onClose, onSuccess }) => {
    const [email, setEmail] = useState('')
    const [selectedTemplate, setSelectedTemplate] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')

    const template = ROLE_TEMPLATES.find(t => t.id === selectedTemplate) || null

    const handleSubmit = async (e) => {
        e.preventDefault()
        setError('')
        if (!email.trim()) { setError('Please enter an email address.'); return }
        if (!selectedTemplate) { setError('Please select a role template.'); return }
        setLoading(true)
        try {
            const { data: { session }, error: sessionError } = await supabase.auth.refreshSession()
            if (sessionError || !session?.access_token) {
                throw new Error('Your session has expired. Please log in again.')
            }

            const res = await supabase.functions.invoke('invite-admin', {
                body: {
                    email: email.trim().toLowerCase(),
                    templateId: selectedTemplate,
                    permissions: template.permissions,
                },
                headers: { Authorization: `Bearer ${session.access_token}` },
            })

            if (res.error) {
                let message = 'Invite failed.'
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
            onSuccess(email.trim())
        } catch (err) {
            setError(err.message || 'Failed to send invite.')
        } finally {
            setLoading(false)
        }
    }

    return (
        <Modal
            open
            onClose={onClose}
            title="Invite Sub-Admin"
            description="Send a secure invite link"
            size="md"
            dismissible={!loading}
            footer={
                <>
                    <button
                        type="button"
                        onClick={onClose}
                        className="btn-secondary"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        form="invite-admin-form"
                        disabled={loading || !email.trim() || !selectedTemplate}
                        aria-busy={loading}
                        className="btn-primary"
                    >
                        {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Mail className="w-4 h-4" aria-hidden="true" />}
                        Send Invite
                    </button>
                </>
            }
        >
            <form id="invite-admin-form" onSubmit={handleSubmit} className="space-y-5">
                <div>
                    <label htmlFor="invite-admin-email" className="label">
                        Email Address
                    </label>
                    <div className="input-group">
                        <Mail className="input-icon" aria-hidden="true" />
                        <input
                            id="invite-admin-email"
                            type="email"
                            value={email}
                            onChange={e => setEmail(e.target.value)}
                            placeholder="official@organization.gov.ph"
                            required
                            aria-describedby="invite-admin-email-hint"
                            className="input-field pl-10"
                        />
                    </div>
                    <p id="invite-admin-email-hint" className="field-hint">
                        Must be an official email not linked to any jobseeker or employer account.
                    </p>
                </div>

                <div>
                    <label htmlFor="invite-admin-template" className="label">
                        Role Template
                    </label>
                    <Select
                        id="invite-admin-template"
                        options={ROLE_TEMPLATE_OPTIONS}
                        value={selectedTemplate}
                        onChange={setSelectedTemplate}
                        placeholder="Select a role..."
                    />
                    {!template && (
                        <p className="field-hint">Choose the permission template for this sub-admin</p>
                    )}

                    {template && (
                        <div className="mt-3 p-3 bg-gray-50 border border-gray-200 rounded-xl">
                            <p className="text-sm text-gray-700 font-medium mb-2">{template.description}</p>
                            <div className="flex flex-wrap gap-1.5">
                                {template.permissions.map(p => (
                                    <span
                                        key={p}
                                        className="badge badge-info break-words"
                                    >
                                        {getPermissionLabel(p)}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {error && (
                    <div className="alert-error" role="alert">
                        <AlertCircle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                        <p>{error}</p>
                    </div>
                )}
            </form>
        </Modal>
    )
}

export { InviteAdminModal }
export default InviteAdminModal
