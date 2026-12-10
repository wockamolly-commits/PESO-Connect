import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Briefcase, Users, ArrowRight, ArrowLeft, Home, Search, AlertTriangle } from 'lucide-react'

// Role tiles: the whole tile is the button.
const ROLE_TILE = 'choice-card flex-col items-center gap-0 text-center w-full p-3 sm:p-4 hover:border-primary-300 hover:bg-primary-50/40 active:bg-primary-50'
const ROLE_ICON = 'w-11 h-11 rounded-xl flex items-center justify-center mx-auto mb-2 bg-primary-50 text-primary-700'

const Register = () => {
    const [selectedPrimary, setSelectedPrimary] = useState(null)
    const navigate = useNavigate()

    const handlePrimarySelect = (role) => {
        setSelectedPrimary(role)
    }

    const handleBack = () => {
        setSelectedPrimary(null)
    }

    return (
        <div className="min-h-screen flex items-center justify-center px-4 py-8 sm:py-12">
            <div className="w-full max-w-2xl">
                {/* Logo and Header */}
                <div className="text-center mb-6 sm:mb-8 animate-fade-in">
                    <img
                        src="/peso-logo.png"
                        alt="PESO Connect"
                        className="w-16 h-16 sm:w-20 sm:h-20 mx-auto mb-4"
                    />
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Create Account</h1>
                    <p className="text-gray-600 mt-2">Join PESO Connect today</p>
                </div>

                {/* Registration Flow */}
                <div className="card animate-slide-up">
                    <div className="space-y-6">

                        {/* Step 1: Primary Role Selection */}
                        {selectedPrimary === null && (
                            <div>
                                <p id="register-primary-label" className="label">How will you use PESO Connect?</p>
                                <div role="group" aria-labelledby="register-primary-label" className="grid grid-cols-2 gap-3">
                                    <button
                                        type="button"
                                        onClick={() => handlePrimarySelect('employer')}
                                        className={ROLE_TILE}
                                    >
                                        <span className={ROLE_ICON} aria-hidden="true">
                                            <Briefcase className="w-5 h-5" />
                                        </span>
                                        <span className="block font-semibold text-sm sm:text-[0.9375rem] text-gray-900">Employer</span>
                                        <span className="block text-xs sm:text-sm text-gray-600 mt-0.5">Hiring workers for your business</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handlePrimarySelect('user')}
                                        className={ROLE_TILE}
                                    >
                                        <span className={ROLE_ICON} aria-hidden="true">
                                            <Users className="w-5 h-5" />
                                        </span>
                                        <span className="block font-semibold text-sm sm:text-[0.9375rem] text-gray-900">User</span>
                                        <span className="block text-xs sm:text-sm text-gray-600 mt-0.5">Looking for jobs or hiring for home</span>
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Employer Info Card */}
                        {selectedPrimary === 'employer' && (
                            <div>
                                <button
                                    type="button"
                                    onClick={handleBack}
                                    className="btn-ghost btn-sm -ml-3 mb-2 sm:mb-4 text-gray-700 hover:text-gray-900 hover:bg-gray-100"
                                >
                                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                                    Back
                                </button>
                                <div className="bg-primary-50/60 border border-primary-100 rounded-xl p-4 sm:p-6 text-center">
                                    <Briefcase className="w-10 h-10 text-primary-700 mx-auto mb-3" aria-hidden="true" />
                                    <h3 className="font-semibold text-gray-900 mb-2">Employer Registration</h3>
                                    <p className="text-sm text-gray-600 mb-4">
                                        Employers undergo a comprehensive registration process that includes
                                        business verification and PESO approval before activation.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => navigate('/register/employer')}
                                        className="btn-primary mx-auto w-full sm:w-auto"
                                    >
                                        Continue as Employer <ArrowRight className="w-5 h-5" aria-hidden="true" />
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Step 2: User Sub-Role Selection */}
                        {selectedPrimary === 'user' && (
                            <div>
                                <button
                                    type="button"
                                    onClick={handleBack}
                                    className="btn-ghost btn-sm -ml-3 mb-2 sm:mb-4 text-gray-700 hover:text-gray-900 hover:bg-gray-100"
                                >
                                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                                    Back
                                </button>
                                <p id="register-user-label" className="label">What are you looking for?</p>
                                <div role="group" aria-labelledby="register-user-label" className="grid grid-cols-2 gap-3">
                                    <button
                                        type="button"
                                        onClick={() => navigate('/register/jobseeker')}
                                        className={ROLE_TILE}
                                    >
                                        <span className={ROLE_ICON} aria-hidden="true">
                                            <Search className="w-5 h-5" />
                                        </span>
                                        <span className="block font-semibold text-sm sm:text-[0.9375rem] text-gray-900">Jobseeker</span>
                                        <span className="block text-xs sm:text-sm text-gray-600 mt-0.5">Looking for employment opportunities</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => navigate('/register/homeowner')}
                                        className={ROLE_TILE}
                                    >
                                        <span className={ROLE_ICON} aria-hidden="true">
                                            <Home className="w-5 h-5" />
                                        </span>
                                        <span className="block font-semibold text-sm sm:text-[0.9375rem] text-gray-900">Homeowner</span>
                                        <span className="block text-xs sm:text-sm text-gray-600 mt-0.5">Find workers for household needs</span>
                                    </button>
                                </div>
                            </div>
                        )}

                    </div>

                    <div className="mt-6 text-center">
                        <p className="text-gray-600">
                            Already have an account?{' '}
                            <Link to="/login" className="link inline-block py-2 font-semibold">
                                Sign in here
                            </Link>
                        </p>
                    </div>
                </div>

                {/* Notice */}
                <div className="alert-warning mt-6 animate-fade-in">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                    <p className="min-w-0">
                        <strong>Note:</strong> Your account will require verification by the PESO administrator before you can post jobs or submit applications.
                    </p>
                </div>

                {/* Footer */}
                <p className="text-center text-gray-500 text-sm mt-6 sm:mt-8">
                    PESO Connect | San Carlos City, Negros Occidental
                </p>
            </div>
        </div>
    )
}

export default Register
