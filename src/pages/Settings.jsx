import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../config/supabase'
import { useAuth } from '../contexts/AuthContext'
import {
    Settings as SettingsIcon,
    User,
    Bell,
    Shield,
    Mail,
    KeyRound,
    Trash2,
    Loader2,
    CheckCircle,
    AlertCircle,
    Lock
} from 'lucide-react'
import SubtypeSwitcher from '../components/SubtypeSwitcher'
import Modal from '../components/common/Modal'

// ─── Delete Account Modal ────────────────────────────────────────────────────
const DeleteAccountModal = ({ onClose, onConfirm }) => {
    const [confirmText, setConfirmText] = useState('')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')

    const canDelete = confirmText === 'DELETE' && password.length >= 6

    const handleDelete = async () => {
        if (!canDelete) return
        setLoading(true)
        setError('')
        try {
            await onConfirm(password)
        } catch (err) {
            if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
                setError('Incorrect password. Please try again.')
            } else {
                setError(err.message || 'Failed to delete account.')
            }
            setLoading(false)
        }
    }

    return (
        <Modal
            open
            onClose={onClose}
            title="Delete Account"
            description="This action is permanent and cannot be undone."
            size="md"
            dismissible={!loading}
            footer={
                <>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={loading}
                        className="btn-secondary w-full sm:w-auto"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleDelete}
                        disabled={!canDelete || loading}
                        aria-busy={loading}
                        className="btn-danger w-full sm:w-auto"
                    >
                        {loading ? (
                            <>
                                <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                                Deleting...
                            </>
                        ) : (
                            <>
                                <Trash2 className="w-5 h-5" aria-hidden="true" />
                                Permanently Delete Account
                            </>
                        )}
                    </button>
                </>
            }
        >
            <div className="space-y-4">
                <div>
                    <label htmlFor="delete-account-confirm" className="label">Type DELETE to confirm</label>
                    <input
                        id="delete-account-confirm"
                        type="text"
                        value={confirmText}
                        onChange={(e) => setConfirmText(e.target.value)}
                        className="input-field"
                        placeholder="DELETE"
                        autoComplete="off"
                    />
                </div>
                <div>
                    <label htmlFor="delete-account-password" className="label">Enter your password</label>
                    <div className="input-group">
                        <Lock className="input-icon" aria-hidden="true" />
                        <input
                            id="delete-account-password"
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="input-field pl-10"
                            placeholder="Your current password"
                            autoComplete="current-password"
                            aria-invalid={error ? 'true' : undefined}
                            aria-describedby={error ? 'delete-account-error' : undefined}
                        />
                    </div>
                </div>

                {error && (
                    <div id="delete-account-error" className="alert-error" role="alert">
                        <AlertCircle className="w-4 h-4 mt-1 flex-shrink-0" aria-hidden="true" />
                        <p>{error}</p>
                    </div>
                )}
            </div>
        </Modal>
    )
}

// ─── Toggle Switch Component ─────────────────────────────────────────────────
const Toggle = ({ id, enabled, onChange, disabled = false, describedBy }) => (
    <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={!!enabled}
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(e) => !disabled && onChange(e.target.checked)}
    />
)

// ─── Settings row with a switch ──────────────────────────────────────────────
const ToggleRow = ({ id, title, description, enabled, onChange, disabled = false }) => (
    <div className="flex items-center justify-between gap-4 min-h-[2.75rem]">
        <div className="min-w-0">
            <label htmlFor={id} className={`font-medium cursor-pointer ${disabled ? 'text-gray-500 cursor-not-allowed' : 'text-gray-900'}`}>
                {title}
            </label>
            <p id={`${id}-hint`} className="text-sm text-gray-600">{description}</p>
        </div>
        <Toggle
            id={id}
            enabled={enabled}
            onChange={onChange}
            disabled={disabled}
            describedBy={`${id}-hint`}
        />
    </div>
)

// ─── Main Settings Page ──────────────────────────────────────────────────────
const Settings = () => {
    const navigate = useNavigate()
    const { currentUser, userData, sendPasswordResetOtp, deleteAccount, isJobseeker, isEmployer } = useAuth()

    const [activeTab, setActiveTab] = useState('account')
    const [resetSent, setResetSent] = useState(false)
    const [resetLoading, setResetLoading] = useState(false)
    const [deleteModal, setDeleteModal] = useState(false)
    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)

    // Notification preferences
    const [notifications, setNotifications] = useState({
        email_notifications: true,
        job_match_alerts: true,
        application_updates: true,
        new_applicant_alerts: true,
        message_notifications: true,
    })

    // Privacy settings
    const [privacy, setPrivacy] = useState({
        profile_visibility: 'public',
        show_contact_info: true,
        show_skills: true,
    })

    const restoredRef = useRef(false)

    // Load saved preferences from userData — only once on first available data
    // to prevent fetchUserData completing after a toggle click from reverting state
    useEffect(() => {
        if (userData && !restoredRef.current) {
            restoredRef.current = true
            if (userData.notification_preferences) {
                setNotifications(prev => ({ ...prev, ...userData.notification_preferences }))
            }
            if (userData.privacy_settings) {
                setPrivacy(prev => ({ ...prev, ...userData.privacy_settings }))
            }
        }
    }, [userData])

    // Debounced auto-save
    const saveSettings = useCallback(async (field, value) => {
        if (!currentUser) return
        setSaving(true)
        try {
            const { error } = await supabase
                .from('users')
                .update({ [field]: value, updated_at: new Date().toISOString() })
                .eq('id', currentUser.uid)
            if (error) throw error
            setSaved(true)
            setTimeout(() => setSaved(false), 2000)
        } catch (error) {
            console.error('Failed to save settings:', error)
        } finally {
            setSaving(false)
        }
    }, [currentUser])

    const updateNotification = (key, value) => {
        const updated = { ...notifications, [key]: value }
        // If master toggle is off, disable all sub-toggles
        if (key === 'email_notifications' && !value) {
            updated.job_match_alerts = false
            updated.application_updates = false
            updated.new_applicant_alerts = false
            updated.message_notifications = false
        }
        // If master toggle is back on, reset role-appropriate sub-toggles to true
        if (key === 'email_notifications' && value) {
            updated.message_notifications = true
            if (isJobseeker()) {
                updated.job_match_alerts = true
                updated.application_updates = true
            }
            if (isEmployer()) {
                updated.new_applicant_alerts = true
            }
        }
        setNotifications(updated)

        // Only save role-relevant fields to DB
        const toSave = {
            email_notifications: updated.email_notifications,
            message_notifications: updated.message_notifications,
            ...(isJobseeker() && {
                job_match_alerts: updated.job_match_alerts,
                application_updates: updated.application_updates,
            }),
            ...(isEmployer() && {
                new_applicant_alerts: updated.new_applicant_alerts,
            }),
        }
        saveSettings('notification_preferences', toSave)
    }

    const updatePrivacy = (key, value) => {
        const updated = { ...privacy, [key]: value }
        setPrivacy(updated)
        saveSettings('privacy_settings', updated)
    }

    const handleResetPassword = async () => {
        setResetLoading(true)
        try {
            await sendPasswordResetOtp(currentUser.email)
            navigate('/forgot-password', { state: { email: currentUser.email, step: 2, fromSettings: true } })
        } catch (error) {
            console.error('Reset password error:', error)
        } finally {
            setResetLoading(false)
        }
    }

    const handleDeleteAccount = async (password) => {
        await deleteAccount(password)
        navigate('/login')
    }

    const tabs = [
        { id: 'account', label: 'Account', icon: User },
        { id: 'notifications', label: 'Notifications', icon: Bell },
        { id: 'privacy', label: 'Privacy', icon: Shield },
    ]

    return (
        <div className="min-h-screen py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
            <div className="max-w-4xl mx-auto">
                {/* Header */}
                <div className="mb-6 sm:mb-8">
                    <div className="flex items-center gap-3 mb-2">
                        <div className="w-10 h-10 bg-primary-50 rounded-xl flex items-center justify-center" aria-hidden="true">
                            <SettingsIcon className="w-5 h-5 text-primary-700" />
                        </div>
                        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Settings</h1>
                    </div>
                    <p className="text-gray-600">Manage your account, notifications, and privacy</p>
                </div>

                <div className="flex flex-col md:flex-row gap-4 sm:gap-6">
                    {/* Sidebar / Tabs */}
                    <div className="md:w-56 flex-shrink-0">
                        <div
                            role="tablist"
                            aria-label="Settings sections"
                            className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 md:pb-0"
                        >
                            {tabs.map(tab => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    role="tab"
                                    id={`settings-tab-${tab.id}`}
                                    aria-selected={activeTab === tab.id}
                                    aria-controls={`settings-panel-${tab.id}`}
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`flex items-center gap-3 min-h-[2.75rem] px-4 py-2.5 rounded-control text-sm font-medium transition-colors duration-150 whitespace-nowrap flex-shrink-0 ${
                                        activeTab === tab.id
                                            ? 'bg-primary-50 text-primary-800 font-semibold'
                                            : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
                                    }`}
                                >
                                    <tab.icon className={`w-5 h-5 ${activeTab === tab.id ? 'text-primary-700' : 'text-gray-500'}`} aria-hidden="true" />
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                        {/* Save indicator */}
                        {(saving || saved) && (
                            <div className="flex items-center gap-2 mb-4 text-sm" role="status" aria-live="polite">
                                {saving ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin text-primary-700" aria-hidden="true" />
                                        <span className="text-gray-600">Saving...</span>
                                    </>
                                ) : (
                                    <>
                                        <CheckCircle className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                                        <span className="text-emerald-700">Saved</span>
                                    </>
                                )}
                            </div>
                        )}

                        {/* ─── Account Tab ─── */}
                        {activeTab === 'account' && (
                            <div className="space-y-4 sm:space-y-6" role="tabpanel" id="settings-panel-account" aria-labelledby="settings-tab-account">
                                {/* Email */}
                                <div className="card">
                                    <h2 className="text-lg font-semibold text-gray-900 mb-4">Email Address</h2>
                                    <div className="flex items-center gap-3 p-3 sm:p-4 bg-gray-50 border border-gray-200 rounded-xl">
                                        <Mail className="w-5 h-5 text-gray-500 flex-shrink-0" aria-hidden="true" />
                                        <span className="text-gray-700 min-w-0 break-all">{currentUser?.email}</span>
                                    </div>
                                </div>

                                {/* Password */}
                                <div className="card">
                                    <h2 className="text-lg font-semibold text-gray-900 mb-2">Password</h2>
                                    <p className="text-sm text-gray-600 mb-4">
                                        We&apos;ll send a password reset code to your email address.
                                    </p>
                                    {resetSent ? (
                                        <div className="alert-success" role="status">
                                            <CheckCircle className="w-5 h-5 flex-shrink-0 mt-0.5" aria-hidden="true" />
                                            <div className="min-w-0">
                                                <p className="font-semibold">Reset code sent!</p>
                                                <p>Check your inbox for the 6-digit code, then use the <a href="/forgot-password" className="underline font-semibold">Reset Password</a> page to enter it.</p>
                                            </div>
                                        </div>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={handleResetPassword}
                                            disabled={resetLoading}
                                            aria-busy={resetLoading}
                                            className="btn-secondary w-full sm:w-auto"
                                        >
                                            {resetLoading ? (
                                                <>
                                                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                                    Sending...
                                                </>
                                            ) : (
                                                <>
                                                    <KeyRound className="w-4 h-4" aria-hidden="true" />
                                                    Send Password Reset Email
                                                </>
                                            )}
                                        </button>
                                    )}
                                </div>

                                {/* Account Type Switcher */}
                                <SubtypeSwitcher />

                                {/* Delete Account */}
                                <div className="card border-danger-200">
                                    <h2 className="text-lg font-semibold text-danger-700 mb-2">Danger Zone</h2>
                                    <p className="text-sm text-gray-600 mb-4">
                                        Permanently delete your account and all associated data. This cannot be undone.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => setDeleteModal(true)}
                                        aria-haspopup="dialog"
                                        className="btn-danger-soft w-full sm:w-auto"
                                    >
                                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                                        Delete Account
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* ─── Notifications Tab ─── */}
                        {activeTab === 'notifications' && (
                            <div className="card" role="tabpanel" id="settings-panel-notifications" aria-labelledby="settings-tab-notifications">
                                <h2 className="text-lg font-semibold text-gray-900 mb-6">Notification Preferences</h2>
                                <div className="space-y-6">
                                    {/* Master toggle */}
                                    <ToggleRow
                                        id="setting-email-notifications"
                                        title="Email Notifications"
                                        description="Receive notifications via email"
                                        enabled={notifications.email_notifications}
                                        onChange={(v) => updateNotification('email_notifications', v)}
                                    />

                                    <hr className="border-gray-200" />

                                    {/* Message notifications - all roles */}
                                    <ToggleRow
                                        id="setting-message-notifications"
                                        title="Message Notifications"
                                        description="Get notified when you receive new messages"
                                        enabled={notifications.message_notifications}
                                        onChange={(v) => updateNotification('message_notifications', v)}
                                        disabled={!notifications.email_notifications}
                                    />

                                    {/* Jobseeker toggles */}
                                    {isJobseeker() && (
                                        <>
                                            <ToggleRow
                                                id="setting-job-match-alerts"
                                                title="Job Match Alerts"
                                                description="Get notified about new jobs matching your skills"
                                                enabled={notifications.job_match_alerts}
                                                onChange={(v) => updateNotification('job_match_alerts', v)}
                                                disabled={!notifications.email_notifications}
                                            />
                                            <ToggleRow
                                                id="setting-application-updates"
                                                title="Application Updates"
                                                description="Get notified when your application status changes"
                                                enabled={notifications.application_updates}
                                                onChange={(v) => updateNotification('application_updates', v)}
                                                disabled={!notifications.email_notifications}
                                            />
                                        </>
                                    )}

                                    {/* Employer toggles */}
                                    {isEmployer() && (
                                        <ToggleRow
                                            id="setting-new-applicant-alerts"
                                            title="New Applicant Alerts"
                                            description="Get notified when someone applies to your jobs"
                                            enabled={notifications.new_applicant_alerts}
                                            onChange={(v) => updateNotification('new_applicant_alerts', v)}
                                            disabled={!notifications.email_notifications}
                                        />
                                    )}
                                </div>
                            </div>
                        )}

                        {/* ─── Privacy Tab ─── */}
                        {activeTab === 'privacy' && (
                            <div className="card" role="tabpanel" id="settings-panel-privacy" aria-labelledby="settings-tab-privacy">
                                <h2 className="text-lg font-semibold text-gray-900 mb-6">Privacy Settings</h2>
                                <div className="space-y-6">
                                    {/* Profile visibility */}
                                    <fieldset>
                                        <legend className="font-medium text-gray-900 mb-3">Profile Visibility</legend>
                                        <div className="space-y-2">
                                            <label className="choice-card p-3 sm:p-4">
                                                <input
                                                    type="radio"
                                                    name="visibility"
                                                    checked={privacy.profile_visibility === 'public'}
                                                    onChange={() => updatePrivacy('profile_visibility', 'public')}
                                                    className="radio"
                                                />
                                                <div>
                                                    <p className="text-sm font-medium text-gray-900">Public</p>
                                                    <p className="text-sm text-gray-600">Anyone on PESO Connect can view your profile</p>
                                                </div>
                                            </label>
                                            <label className="choice-card p-3 sm:p-4">
                                                <input
                                                    type="radio"
                                                    name="visibility"
                                                    checked={privacy.profile_visibility === 'verified_only'}
                                                    onChange={() => updatePrivacy('profile_visibility', 'verified_only')}
                                                    className="radio"
                                                />
                                                <div>
                                                    <p className="text-sm font-medium text-gray-900">Verified Users Only</p>
                                                    <p className="text-sm text-gray-600">Only verified users can view your profile</p>
                                                </div>
                                            </label>
                                        </div>
                                    </fieldset>

                                    <hr className="border-gray-200" />

                                    {/* Show skills — jobseekers only */}
                                    {isJobseeker() && (
                                        <ToggleRow
                                            id="setting-show-skills"
                                            title="Show Skills"
                                            description="Display your skills on your public profile"
                                            enabled={privacy.show_skills}
                                            onChange={(v) => updatePrivacy('show_skills', v)}
                                        />
                                    )}

                                    {/* Show contact info */}
                                    <ToggleRow
                                        id="setting-show-contact-info"
                                        title="Show Contact Info"
                                        description="Display your contact details on your public profile"
                                        enabled={privacy.show_contact_info}
                                        onChange={(v) => updatePrivacy('show_contact_info', v)}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Delete Account Modal */}
            {deleteModal && (
                <DeleteAccountModal
                    onClose={() => setDeleteModal(false)}
                    onConfirm={handleDeleteAccount}
                />
            )}
        </div>
    )
}

export default Settings
