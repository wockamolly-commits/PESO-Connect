import { useState, useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Mail, Loader2, CheckCircle, RefreshCw, AlertCircle, ShieldCheck } from 'lucide-react'

const EmailVerificationPending = () => {
    const location = useLocation()
    const navigate = useNavigate()
    const { sendSignupOtp, verifySignupOtp } = useAuth()
    const [email, setEmail] = useState('')
    const [code, setCode] = useState('')
    const [resending, setResending] = useState(false)
    const [verifying, setVerifying] = useState(false)
    const [resent, setResent] = useState(false)
    const [error, setError] = useState('')
    const [cooldown, setCooldown] = useState(0)

    useEffect(() => {
        const stateEmail = location.state?.email
        if (stateEmail) {
            setEmail(stateEmail)
            try { localStorage.setItem('peso-verify-email', stateEmail) } catch { /* storage unavailable */ }
        } else {
            try {
                const cached = localStorage.getItem('peso-verify-email')
                if (cached) setEmail(cached)
            } catch { /* storage unavailable */ }
        }
    }, [location.state])

    // Cooldown timer
    useEffect(() => {
        if (cooldown <= 0) return
        const timer = setTimeout(() => setCooldown(c => c - 1), 1000)
        return () => clearTimeout(timer)
    }, [cooldown])

    const handleResend = async () => {
        if (!email || cooldown > 0) return
        setResending(true)
        setError('')
        setResent(false)

        try {
            await sendSignupOtp(email)
            setResent(true)
            setCooldown(60)
        } catch (err) {
            console.error('Resend error:', err)
            if (err.message?.includes('rate')) {
                setError('Too many requests. Please wait a few minutes before trying again.')
            } else {
                setError('Failed to resend verification code. Please try again.')
            }
        } finally {
            setResending(false)
        }
    }

    const handleVerify = async (e) => {
        e.preventDefault()
        setError('')
        setVerifying(true)

        try {
            await verifySignupOtp(email, code)
            try { localStorage.removeItem('peso-verify-email') } catch { /* storage unavailable */ }
            navigate('/register/continue', { replace: true })
        } catch (err) {
            console.error('Verify OTP error:', err)
            const msg = err.message?.toLowerCase() || ''
            if (msg.includes('expired') || msg.includes('otp_expired')) {
                setError('That code has expired. Please request a new one.')
            } else if (msg.includes('invalid') || msg.includes('otp_invalid') || msg.includes('token')) {
                setError('Incorrect code. Please check and try again.')
            } else {
                setError('Verification failed. Please try again.')
            }
        } finally {
            setVerifying(false)
        }
    }

    return (
        <div className="min-h-screen flex items-center justify-center p-4">
            <div className="w-full max-w-md">
                {/* Logo */}
                <div className="text-center mb-6 sm:mb-8 animate-fade-in">
                    <img
                        src="/peso-logo.png"
                        alt="PESO Connect"
                        className="w-16 h-16 sm:w-20 sm:h-20 mx-auto mb-4"
                    />
                </div>

                <div className="card animate-slide-up">
                    {/* Icon */}
                    <div className="w-16 h-16 bg-primary-50 rounded-full flex items-center justify-center mx-auto mb-4">
                        <Mail className="w-8 h-8 text-primary-700" aria-hidden="true" />
                    </div>

                    <h1 className="text-xl sm:text-2xl font-bold text-gray-900 text-center mb-2">
                        Verify Your Email
                    </h1>

                    <p className="text-gray-600 text-center mb-6">
                        We sent a 6-digit code to{' '}
                        {email ? (
                            <span className="font-semibold text-gray-900 break-all">{email}</span>
                        ) : (
                            'your email address'
                        )}
                        . Enter the code below to verify your account.
                    </p>

                    {/* Success message */}
                    {resent && (
                        <div className="alert-success mb-4" role="status">
                            <CheckCircle className="w-5 h-5 flex-shrink-0 mt-0.5" aria-hidden="true" />
                            <p>Verification code resent successfully!</p>
                        </div>
                    )}

                    {/* Error message */}
                    {error && (
                        <div className="alert-error mb-4" role="alert">
                            <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" aria-hidden="true" />
                            <p className="min-w-0 break-words">{error}</p>
                        </div>
                    )}

                    {/* OTP input form */}
                    <form onSubmit={handleVerify} className="mb-6">
                        <label htmlFor="verify-email-code" className="label">6-Digit Code</label>
                        <div className="input-group mb-4">
                            <ShieldCheck className="input-icon" aria-hidden="true" />
                            <input
                                id="verify-email-code"
                                type="text"
                                autoComplete="one-time-code"
                                inputMode="numeric"
                                maxLength={6}
                                value={code}
                                onChange={(e) => {
                                    const val = e.target.value.replace(/\D/g, '')
                                    setCode(val)
                                    setError('')
                                }}
                                className="input-field pl-10 pr-10 text-center tracking-[0.3em] text-lg font-mono"
                                placeholder="000000"
                                required
                            />
                        </div>
                        <button
                            type="submit"
                            disabled={verifying || code.length !== 6}
                            aria-busy={verifying}
                            className="btn-primary w-full"
                        >
                            {verifying ? (
                                <>
                                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                                    Verifying...
                                </>
                            ) : (
                                'Verify Email'
                            )}
                        </button>
                    </form>

                    {/* Tips */}
                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 mb-6">
                        <p className="text-sm text-gray-800 mb-2 font-medium">
                            Did not receive the code?
                        </p>
                        <ul className="text-sm text-gray-600 space-y-1 list-disc pl-5">
                            <li>Check your spam or junk folder</li>
                            <li>Make sure you entered the correct email</li>
                            <li>The code expires in 60 minutes</li>
                        </ul>
                    </div>

                    {/* Resend button */}
                    {email && (
                        <button
                            type="button"
                            onClick={handleResend}
                            disabled={resending || cooldown > 0}
                            aria-busy={resending}
                            className="btn-secondary w-full mb-4"
                        >
                            {resending ? (
                                <>
                                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                                    Sending...
                                </>
                            ) : cooldown > 0 ? (
                                <>
                                    <RefreshCw className="w-5 h-5" aria-hidden="true" />
                                    Resend in {cooldown}s
                                </>
                            ) : (
                                <>
                                    <RefreshCw className="w-5 h-5" aria-hidden="true" />
                                    Resend Code
                                </>
                            )}
                        </button>
                    )}

                    {/* Back to login */}
                    <div className="text-center">
                        <Link
                            to="/login"
                            className="link inline-flex items-center min-h-[44px] text-sm"
                        >
                            Back to Sign In
                        </Link>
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

export default EmailVerificationPending
