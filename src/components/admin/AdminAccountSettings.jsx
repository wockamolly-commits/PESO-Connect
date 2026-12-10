import { useState } from 'react'
import { supabase } from '../../config/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { Settings, User, Lock, Loader2, Check, AlertCircle } from 'lucide-react'

const AdminAccountSettings = () => {
    const { userData, currentUser, fetchUserData } = useAuth()

    // Profile form
    const [name, setName] = useState(userData?.name || '')
    const [profileLoading, setProfileLoading] = useState(false)
    const [profileSuccess, setProfileSuccess] = useState('')
    const [profileError, setProfileError] = useState('')

    // Password form
    const [password, setPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')
    const [passwordLoading, setPasswordLoading] = useState(false)
    const [passwordSuccess, setPasswordSuccess] = useState('')
    const [passwordError, setPasswordError] = useState('')

    const handleProfileSubmit = async (e) => {
        e.preventDefault()
        setProfileError('')
        setProfileSuccess('')

        const trimmed = name.trim()
        if (!trimmed) {
            setProfileError('Name cannot be empty.')
            return
        }

        setProfileLoading(true)
        try {
            const { error } = await supabase
                .from('users')
                .update({ name: trimmed, updated_at: new Date().toISOString() })
                .eq('id', currentUser.id)
            if (error) throw error

            await fetchUserData(currentUser.id)
            setProfileSuccess('Display name updated.')
            setTimeout(() => setProfileSuccess(''), 3000)
        } catch (err) {
            setProfileError(err.message || 'Failed to update name.')
        } finally {
            setProfileLoading(false)
        }
    }

    const handlePasswordSubmit = async (e) => {
        e.preventDefault()
        setPasswordError('')
        setPasswordSuccess('')

        if (password.length < 8 || !/(?=.*[a-zA-Z])(?=.*\d)/.test(password)) {
            setPasswordError('Password must be at least 8 characters and include letters and numbers.')
            return
        }
        if (password !== confirmPassword) {
            setPasswordError('Passwords do not match.')
            return
        }

        setPasswordLoading(true)
        try {
            const { error } = await supabase.auth.updateUser({ password })
            if (error) throw error

            setPassword('')
            setConfirmPassword('')
            setPasswordSuccess('Password updated successfully.')
            setTimeout(() => setPasswordSuccess(''), 3000)
        } catch (err) {
            setPasswordError(err.message || 'Failed to update password.')
        } finally {
            setPasswordLoading(false)
        }
    }

    return (
        <div className="animate-fade-in">
            {/* Header */}
            <div className="mb-6 sm:mb-8">
                <div className="flex items-center gap-3 mb-2">
                    <div className="w-10 h-10 flex-shrink-0 bg-primary-50 rounded-xl flex items-center justify-center">
                        <Settings className="w-5 h-5 text-primary-700" aria-hidden="true" />
                    </div>
                    <div>
                        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-gray-900">Account Settings</h2>
                        <p className="text-sm text-gray-600">Manage your admin profile and security</p>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
                {/* Profile Section */}
                <section className="card" aria-labelledby="admin-settings-name-heading">
                    <div className="flex items-center gap-3 mb-5">
                        <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center">
                            <User className="w-4 h-4 text-gray-600" aria-hidden="true" />
                        </div>
                        <h3 id="admin-settings-name-heading" className="text-base font-semibold text-gray-900">Display Name</h3>
                    </div>

                    <form onSubmit={handleProfileSubmit} className="space-y-4">
                        <div>
                            <label htmlFor="admin-settings-name" className="label">
                                Name
                            </label>
                            <input
                                id="admin-settings-name"
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                className="input-field"
                                placeholder="Your display name"
                                autoComplete="name"
                                aria-invalid={profileError ? 'true' : undefined}
                                aria-describedby={profileError ? 'admin-settings-name-error' : undefined}
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="admin-settings-email" className="label">
                                Email
                            </label>
                            <input
                                id="admin-settings-email"
                                type="email"
                                value={currentUser?.email || ''}
                                disabled
                                aria-describedby="admin-settings-email-hint"
                                className="input-field"
                            />
                            <p id="admin-settings-email-hint" className="field-hint">Email cannot be changed.</p>
                        </div>

                        {profileError && (
                            <div id="admin-settings-name-error" className="alert-error break-words" role="alert">
                                <AlertCircle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                                <p className="min-w-0">{profileError}</p>
                            </div>
                        )}
                        {profileSuccess && (
                            <div className="alert-success" role="status">
                                <Check className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                                <p>{profileSuccess}</p>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={profileLoading}
                            aria-busy={profileLoading}
                            className="btn-primary w-full"
                        >
                            {profileLoading ? <Loader2 className="w-4 h-4 animate-spin" aria-label="Saving" /> : 'Save Name'}
                        </button>
                    </form>
                </section>

                {/* Password Section */}
                <section className="card" aria-labelledby="admin-settings-password-heading">
                    <div className="flex items-center gap-3 mb-5">
                        <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center">
                            <Lock className="w-4 h-4 text-gray-600" aria-hidden="true" />
                        </div>
                        <h3 id="admin-settings-password-heading" className="text-base font-semibold text-gray-900">Change Password</h3>
                    </div>

                    <form onSubmit={handlePasswordSubmit} className="space-y-4">
                        <div>
                            <label htmlFor="admin-settings-password" className="label">
                                New Password
                            </label>
                            <input
                                id="admin-settings-password"
                                type="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="input-field"
                                placeholder="Min. 8 characters, letters and numbers"
                                autoComplete="new-password"
                                aria-invalid={passwordError ? 'true' : undefined}
                                aria-describedby={passwordError ? 'admin-settings-password-error' : undefined}
                                required
                            />
                        </div>

                        <div>
                            <label htmlFor="admin-settings-confirm-password" className="label">
                                Confirm Password
                            </label>
                            <input
                                id="admin-settings-confirm-password"
                                type="password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                className="input-field"
                                placeholder="Confirm your new password"
                                autoComplete="new-password"
                                aria-invalid={passwordError ? 'true' : undefined}
                                aria-describedby={passwordError ? 'admin-settings-password-error' : undefined}
                                required
                            />
                        </div>

                        {passwordError && (
                            <div id="admin-settings-password-error" className="alert-error break-words" role="alert">
                                <AlertCircle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                                <p className="min-w-0">{passwordError}</p>
                            </div>
                        )}
                        {passwordSuccess && (
                            <div className="alert-success" role="status">
                                <Check className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                                <p>{passwordSuccess}</p>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={passwordLoading}
                            aria-busy={passwordLoading}
                            className="btn-primary w-full"
                        >
                            {passwordLoading ? <Loader2 className="w-4 h-4 animate-spin" aria-label="Updating" /> : 'Update Password'}
                        </button>
                    </form>
                </section>
            </div>
        </div>
    )
}

export { AdminAccountSettings }
export default AdminAccountSettings
