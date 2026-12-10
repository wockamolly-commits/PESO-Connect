import { useState } from 'react'
import { useNavigate, Link, Navigate } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../config/supabase'
import { Shield, Mail, Lock, Loader2, AlertCircle, ArrowLeft } from 'lucide-react'

const AdminLogin = () => {
    const navigate = useNavigate()
    const { login, currentUser, userData, loading: authLoading } = useAuth()
    const [formData, setFormData] = useState({
        email: '',
        password: ''
    })
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')

    // Redirect already-authenticated users away from this page.
    // Wait for AuthContext to finish loading before deciding.
    if (authLoading) {
        return (
            <div className="min-h-screen min-h-dvh bg-gray-50 flex items-center justify-center" role="status" aria-label="Loading">
                <Loader2 className="w-8 h-8 animate-spin text-primary-700" aria-hidden="true" />
            </div>
        )
    }
    if (currentUser && userData) {
        return <Navigate to={userData.role === 'admin' ? '/admin' : '/dashboard'} replace />
    }

    const handleChange = (e) => {
        const { name, value } = e.target
        setFormData(prev => ({ ...prev, [name]: value }))
    }

    const handleSubmit = async (e) => {
        e.preventDefault()
        setError('')
        setLoading(true)

        try {
            const user = await login(formData.email, formData.password)
            // Verify the account is actually an admin before allowing entry.
            const { data: roleData } = await supabase
                .from('users')
                .select('role')
                .eq('id', user.id)
                .maybeSingle()
            if (roleData?.role !== 'admin') {
                await supabase.auth.signOut({ scope: 'local' })
                setError('Access denied. This portal is for PESO administrators only.')
                return
            }
            navigate('/admin')
        } catch (err) {
            console.error('Login error:', err)
            setError('Invalid credentials. Please check your email and password.')
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="min-h-screen min-h-dvh bg-gray-50 flex items-center justify-center py-8 sm:py-12 px-4">
            <div className="max-w-md w-full">
                <Link
                    to="/login"
                    className="link inline-flex items-center gap-2 min-h-[44px] mb-4 sm:mb-8"
                >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    Back to regular login
                </Link>

                <div className="card p-5 min-[400px]:p-6 sm:p-8">
                    <div className="text-center mb-6 sm:mb-8">
                        <img
                            src="/peso-logo.png"
                            alt="PESO Admin Portal"
                            className="w-16 h-16 sm:w-20 sm:h-20 object-contain mb-4 mx-auto"
                        />
                        <h1 className="text-2xl font-bold tracking-tight text-gray-900 mb-2">Admin Portal</h1>
                        <p className="text-gray-600">PESO Connect Command Center</p>
                    </div>

                    {error && (
                        <div className="alert-error mb-6" role="alert" id="admin-login-error">
                            <AlertCircle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                            <p>{error}</p>
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-5">
                        <div>
                            <label htmlFor="admin-login-email" className="label">
                                Admin Email
                            </label>
                            <div className="input-group">
                                <Mail className="input-icon" aria-hidden="true" />
                                <input
                                    id="admin-login-email"
                                    type="email"
                                    name="email"
                                    autoComplete="username"
                                    value={formData.email}
                                    onChange={handleChange}
                                    className="input-field pl-10"
                                    placeholder="admin@peso.gov.ph"
                                    aria-invalid={error ? 'true' : undefined}
                                    aria-describedby={error ? 'admin-login-error' : undefined}
                                    required
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="admin-login-password" className="label">
                                Password
                            </label>
                            <div className="input-group">
                                <Lock className="input-icon" aria-hidden="true" />
                                <input
                                    id="admin-login-password"
                                    type="password"
                                    name="password"
                                    autoComplete="current-password"
                                    value={formData.password}
                                    onChange={handleChange}
                                    className="input-field pl-10"
                                    placeholder="Enter your password"
                                    aria-invalid={error ? 'true' : undefined}
                                    aria-describedby={error ? 'admin-login-error' : undefined}
                                    required
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            aria-busy={loading}
                            className="btn-primary btn-lg w-full"
                        >
                            {loading ? (
                                <>
                                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                                    Authenticating...
                                </>
                            ) : (
                                <>
                                    <Shield className="w-5 h-5" aria-hidden="true" />
                                    Access Admin Dashboard
                                </>
                            )}
                        </button>
                    </form>

                    <div className="mt-6 sm:mt-8 pt-6 border-t border-gray-200 text-center">
                        <p className="text-gray-600 text-sm">
                            Authorized personnel only. All access attempts are logged.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default AdminLogin

