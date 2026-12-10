import { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../config/supabase'
import { Eye, EyeOff, Mail, Lock, Loader2, AlertCircle, Info, CheckCircle } from 'lucide-react'

const Login = () => {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [showPassword, setShowPassword] = useState(false)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [emailNotVerified, setEmailNotVerified] = useState(false)

    const { login } = useAuth()
    const navigate = useNavigate()
    const location = useLocation()
    const successMessage = location.state?.message

    const handleSubmit = async (e) => {
        e.preventDefault()
        setError('')
        setLoading(true)

        try {
            const user = await login(email, password)
            // Check DB role to decide where to send the user.
            // AuthContext profile fetch is async so we can't rely on userData yet.
            const { data: roleData } = await supabase
                .from('users')
                .select('role')
                .eq('id', user.id)
                .maybeSingle()
            navigate(roleData?.role === 'admin' ? '/admin' : '/dashboard')
        } catch (err) {
            console.error('Login error:', err)
            const msg = err.message?.toLowerCase() || ''
            if (msg.includes('email not confirmed') || msg.includes('email_not_confirmed')) {
                setEmailNotVerified(true)
                setError('Your email has not been verified yet. Please check your inbox for the verification code.')
            } else if (err.code === 'auth/invalid-credential' || msg.includes('invalid login')) {
                setError('Invalid email or password. Please try again.')
            } else if (err.code === 'auth/user-not-found') {
                setError('No account found with this email.')
            } else if (err.code === 'auth/too-many-requests' || msg.includes('rate')) {
                setError('Too many failed attempts. Please try again later.')
            } else {
                setError('Failed to sign in. Please try again.')
            }
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="min-h-screen flex items-center justify-center p-4">
            <div className="w-full max-w-md">
                {/* Logo and Header */}
                <div className="text-center mb-6 sm:mb-8 animate-fade-in">
                    <img
                        src="/peso-logo.png"
                        alt="PESO Connect"
                        className="w-16 h-16 sm:w-20 sm:h-20 mx-auto mb-4"
                    />
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Welcome Back</h1>
                    <p className="text-gray-600 mt-2">Sign in to PESO Connect</p>
                </div>

                {/* Login Form */}
                <div className="card animate-slide-up">
                    <form onSubmit={handleSubmit} className="space-y-5 sm:space-y-6">
                        {successMessage && (
                            <div className="alert-success" role="status">
                                <CheckCircle className="w-5 h-5 flex-shrink-0 mt-0.5" aria-hidden="true" />
                                <p>{successMessage}</p>
                            </div>
                        )}
                        {error && (
                            <div className={emailNotVerified ? 'alert-warning' : 'alert-error'} role="alert">
                                {emailNotVerified ? <Info className="w-5 h-5 flex-shrink-0 mt-0.5" aria-hidden="true" /> : <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" aria-hidden="true" />}
                                <div className="min-w-0">
                                    <p>{error}</p>
                                    {emailNotVerified && (
                                        <button
                                            type="button"
                                            onClick={() => navigate('/verify-email', { state: { email } })}
                                            className="link mt-1 py-1.5 text-left font-semibold underline"
                                        >
                                            Resend verification email
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}

                        <div>
                            <label htmlFor="login-email" className="label">Email Address</label>
                            <div className="input-group">
                                <Mail className="input-icon" aria-hidden="true" />
                                <input
                                    id="login-email"
                                    type="email"
                                    autoComplete="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="input-field pl-10"
                                    placeholder="Enter your email"
                                    required
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="login-password" className="label">Password</label>
                            <div className="input-group">
                                <Lock className="input-icon" aria-hidden="true" />
                                <input
                                    id="login-password"
                                    type={showPassword ? 'text' : 'password'}
                                    autoComplete="current-password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="input-field pl-10 pr-12"
                                    placeholder="Enter your password"
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                                    aria-pressed={showPassword}
                                    className="btn-icon absolute right-1 top-1/2 -translate-y-1/2"
                                >
                                    {showPassword ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
                                </button>
                            </div>
                        </div>

                        <div className="flex justify-end">
                            <Link to="/forgot-password" className="link inline-flex items-center min-h-[44px] text-sm">
                                Forgot password?
                            </Link>
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            aria-busy={loading}
                            className="btn-primary w-full"
                        >
                            {loading ? (
                                <>
                                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                                    Signing in...
                                </>
                            ) : (
                                'Sign In'
                            )}
                        </button>
                    </form>

                    <div className="mt-6 text-center">
                        <p className="text-gray-600">
                            Do not have an account?{' '}
                            <Link to="/register" className="link inline-block py-2 font-semibold">
                                Register here
                            </Link>
                        </p>
                    </div>
                </div>

                {/* Footer */}
                <p className="text-center text-gray-600 text-sm mt-6 sm:mt-8">
                    PESO Connect | San Carlos City, Negros Occidental
                </p>
            </div>
        </div>
    )
}

export default Login
