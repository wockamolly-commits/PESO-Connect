import { Eye, EyeOff, Mail, Lock, AlertCircle } from 'lucide-react'

const Step1AccountCredentials = ({
    formData,
    handleChange,
    showPassword,
    setShowPassword,
    handleBlur,
    touchedFields,
    fieldErrors,
    passwordStrength
}) => {
    const emailError = touchedFields?.email && fieldErrors?.email
    const passwordError = touchedFields?.password && fieldErrors?.password
    const confirmError = touchedFields?.confirmPassword && fieldErrors?.confirmPassword

    return (
        <div className="space-y-6">
            <div className="text-center mb-6">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-gray-900 mb-2">Create Your Account</h2>
                <p className="text-gray-600">Let&apos;s start with your login credentials</p>
            </div>

            {/* Email */}
            <div>
                <label htmlFor="reg-email" className="label">Email Address *</label>
                <div className="input-group">
                    <Mail className="input-icon" aria-hidden="true" />
                    <input
                        id="reg-email"
                        type="email"
                        name="email"
                        value={formData.email}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        autoComplete="email"
                        aria-invalid={emailError ? 'true' : undefined}
                        aria-describedby={emailError ? 'reg-email-error' : undefined}
                        className="input-field pl-10"
                        placeholder="Enter your email"
                        required
                    />
                </div>
                {emailError && (
                    <p id="reg-email-error" className="field-error">
                        <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                        {fieldErrors.email}
                    </p>
                )}
            </div>

            {/* Password */}
            <div>
                <label htmlFor="reg-password" className="label">Password *</label>
                <div className="input-group">
                    <Lock className="input-icon" aria-hidden="true" />
                    <input
                        id="reg-password"
                        type={showPassword ? 'text' : 'password'}
                        name="password"
                        value={formData.password}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        autoComplete="new-password"
                        aria-invalid={passwordError ? 'true' : undefined}
                        aria-describedby={[passwordError ? 'reg-password-error' : null, formData.password && passwordStrength ? 'reg-password-strength' : null].filter(Boolean).join(' ') || undefined}
                        className="input-field pl-10 pr-12"
                        placeholder="Create a password (min. 8 characters, letters and numbers)"
                        required
                    />
                    <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showPassword}
                        className="btn-icon-sm absolute right-1.5 top-1/2 -translate-y-1/2"
                    >
                        {showPassword ? <EyeOff className="w-[1.125rem] h-[1.125rem]" aria-hidden="true" /> : <Eye className="w-[1.125rem] h-[1.125rem]" aria-hidden="true" />}
                    </button>
                </div>
                {passwordError && (
                    <p id="reg-password-error" className="field-error">
                        <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                        {fieldErrors.password}
                    </p>
                )}
                {/* Password strength indicator */}
                {formData.password && passwordStrength && (
                    <div className="mt-2">
                        <div className="flex gap-1 mb-1" aria-hidden="true">
                            {[1, 2, 3, 4, 5].map(level => (
                                <div
                                    key={level}
                                    className={`h-1.5 flex-1 rounded-full transition-colors duration-150 ${
                                        level <= passwordStrength.score
                                            ? passwordStrength.color
                                            : 'bg-gray-200'
                                    }`}
                                />
                            ))}
                        </div>
                        <p id="reg-password-strength" aria-live="polite" className={`text-xs font-medium ${passwordStrength.textColor}`}>
                            {passwordStrength.label}
                        </p>
                    </div>
                )}
            </div>

            {/* Confirm Password */}
            <div>
                <label htmlFor="reg-confirm-password" className="label">Confirm Password *</label>
                <div className="input-group">
                    <Lock className="input-icon" aria-hidden="true" />
                    <input
                        id="reg-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        name="confirmPassword"
                        value={formData.confirmPassword}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        autoComplete="new-password"
                        aria-invalid={confirmError ? 'true' : undefined}
                        aria-describedby={confirmError ? 'reg-confirm-password-error' : undefined}
                        className="input-field pl-10"
                        placeholder="Confirm your password"
                        required
                    />
                </div>
                {confirmError && (
                    <p id="reg-confirm-password-error" className="field-error">
                        <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                        {fieldErrors.confirmPassword}
                    </p>
                )}
            </div>
        </div>
    )
}

export { Step1AccountCredentials }
export default Step1AccountCredentials
