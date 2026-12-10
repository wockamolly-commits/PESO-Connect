import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { sendRegistrationReceivedEmail } from '../services/emailService'
import { validators } from '../utils/validation'
import psgcData from '../data/psgc.json'
import { SearchableSelect } from '../components/forms/SearchableSelect'
import {
    Building2, User, Phone, Lock, Mail, ChevronRight, ChevronLeft,
    Loader2, AlertCircle, CheckCircle, Briefcase, MapPin, Hash,
    Shield, Globe, Check, Eye, EyeOff, Users, Home
} from 'lucide-react'

// --- PSGC helpers (mirrors Step3ContactEmployment.jsx) ---
const CITY_OR_MUNICIPALITY_SUFFIX = /\b(city|municipality)\b/gi

function normalizeLocationName(value = '') {
    return value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\bsta\b\.?/g, 'santa')
        .replace(/\bsto\b\.?/g, 'santo')
        .replace(/\bof\b/g, '')
        .replace(CITY_OR_MUNICIPALITY_SUFFIX, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
}

function sortNames(values = []) {
    return [...values].sort((a, b) => a.localeCompare(b))
}

function findProvinceByName(provinceName) {
    if (!provinceName) return null
    return psgcData.provinces.find((province) => (
        province.name === provinceName || normalizeLocationName(province.name) === normalizeLocationName(provinceName)
    )) || null
}

function findMunicipalityByName(province, municipalityName) {
    if (!province || !municipalityName) return null
    return province.municipalities.find((municipality) => (
        municipality.name === municipalityName || normalizeLocationName(municipality.name) === normalizeLocationName(municipalityName)
    )) || null
}

const STEPS = [
    { id: 1, title: 'Account', icon: Lock },
    { id: 2, title: 'Establishment', icon: Building2 },
    { id: 3, title: 'Address', icon: MapPin },
    { id: 4, title: 'Contact', icon: User },
]

const LAST_STEP = STEPS.length

const OFFICE_TYPES = [
    { value: 'main_office', label: 'Main Office' },
    { value: 'branch', label: 'Branch' },
]

const PRIVATE_TYPES = [
    { value: 'direct_hire', label: 'Direct Hire' },
    { value: 'local_recruitment_agency', label: 'Local Recruitment Agency' },
    { value: 'overseas_recruitment_agency', label: 'Overseas Recruitment Agency' },
    { value: 'do_174', label: 'D.O. 174' },
]

const PUBLIC_TYPES = [
    { value: 'nga', label: 'National Government Agency' },
    { value: 'lgu', label: 'Local Government Unit' },
    { value: 'gocc', label: 'Government-owned and Controlled Corporation' },
    { value: 'suc', label: 'State/Local University or College' },
]

const WORKFORCE_SIZES = [
    { value: 'micro', label: 'Micro (1-9)' },
    { value: 'small', label: 'Small (10-99)' },
    { value: 'medium', label: 'Medium (100-199)' },
    { value: 'large', label: 'Large (200 and up)' },
]

const EmployerRegistration = () => {
    const [currentStep, setCurrentStep] = useState(1)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [accountCreated, setAccountCreated] = useState(false)
    const [saving, setSaving] = useState(false)

    const { createAccount, saveRegistrationStep, completeRegistration, currentUser, userData } = useAuth()
    const navigate = useNavigate()
    const restoredRef = useRef(false)

    // Form data
    const [formData, setFormData] = useState({
        // Step 1 — Account
        email: '',
        password: '',
        confirmPassword: '',
        // Step 2 — Establishment Details
        company_name: '',
        trade_name: '',
        acronym: '',
        office_type: '',
        employer_sector: '', // 'private' | 'public'
        employer_type_specific: '',
        nature_of_business: '',
        total_work_force: '',
        tin: '',
        business_reg_number: '',
        // Step 3 — Business Address
        province: '',
        city: '',
        barangay: '',
        street: '',
        // Step 4 — Contact & Representative
        owner_name: '',
        same_as_owner: false,
        representative_name: '',
        representative_position: '',
        contact_email: '',
        contact_number: '',
        telephone_number: '',
        // Step 4 — Agreements
        terms_accepted: false,
        peso_consent: false,
        labor_compliance: false,
    })

    const [showPassword, setShowPassword] = useState(false)
    const [fieldErrors, setFieldErrors] = useState({})
    const [touchedFields, setTouchedFields] = useState({})

    const passwordStrength = validators.passwordStrength(formData.password)

    const prevStepRef = useRef(currentStep)
    useEffect(() => {
        if (currentStep !== prevStepRef.current) {
            window.scrollTo({ top: 0, behavior: 'smooth' })
        }
        prevStepRef.current = currentStep
    }, [currentStep])

    // Resume from saved step (only once on initial load)
    useEffect(() => {
        if (restoredRef.current) return
        if (userData && userData.registration_complete === false && userData.role === 'employer') {
            restoredRef.current = true
            setAccountCreated(true)
            setFormData(prev => ({
                ...prev,
                email: userData.email || '',
                company_name: userData.company_name || '',
                trade_name: userData.trade_name || '',
                acronym: userData.acronym || '',
                office_type: userData.office_type || '',
                employer_sector: userData.employer_sector || '',
                employer_type_specific: userData.employer_type_specific || '',
                nature_of_business: userData.nature_of_business || '',
                total_work_force: userData.total_work_force || '',
                tin: userData.tin || '',
                business_reg_number: userData.business_reg_number || '',
                province: userData.province || '',
                city: userData.city || '',
                barangay: userData.barangay || '',
                street: userData.street || '',
                owner_name: userData.owner_name || '',
                same_as_owner: userData.same_as_owner || false,
                representative_name: userData.representative_name || '',
                representative_position: userData.representative_position || '',
                contact_email: userData.contact_email || '',
                contact_number: userData.contact_number || '',
                telephone_number: userData.telephone_number || '',
                terms_accepted: userData.terms_accepted || false,
                peso_consent: userData.peso_consent || false,
                labor_compliance: userData.labor_compliance || false,
            }))
            const savedStep = userData.registration_step || 1
            setCurrentStep(Math.max(1, Math.min(savedStep + 1, LAST_STEP)))
        }
    }, [userData])

    const handleChange = (e) => {
        const { name, value, type, checked } = e.target
        setFormData(prev => {
            const next = { ...prev, [name]: type === 'checkbox' ? checked : value }
            // If user changes the sector, reset the specific sub-type
            if (name === 'employer_sector') {
                next.employer_type_specific = ''
            }
            // If "same as owner" toggled on, mirror owner_name into representative_name
            if (name === 'same_as_owner' && checked) {
                next.representative_name = prev.owner_name
            }
            // If owner_name edited while same_as_owner is on, keep them in sync
            if (name === 'owner_name' && prev.same_as_owner) {
                next.representative_name = value
            }
            return next
        })
        // Clear field error on change
        if (fieldErrors[name]) {
            setFieldErrors(prev => ({ ...prev, [name]: null }))
        }
    }

    // --- PSGC cascading options ---
    const resolvedProvince = useMemo(() => findProvinceByName(formData.province), [formData.province])
    const resolvedProvinceName = resolvedProvince?.name ?? formData.province
    const resolvedCity = useMemo(() => findMunicipalityByName(resolvedProvince, formData.city), [resolvedProvince, formData.city])
    const resolvedCityName = resolvedCity?.name ?? formData.city

    const provinceOptions = useMemo(() => sortNames(psgcData.provinces.map(p => p.name)), [])
    const cityOptions = useMemo(() => {
        if (!resolvedProvince) return []
        return sortNames(resolvedProvince.municipalities.map(m => m.name))
    }, [resolvedProvince])
    const barangayOptions = useMemo(() => {
        if (!resolvedCity) return []
        return sortNames(resolvedCity.barangays)
    }, [resolvedCity])

    const handleProvinceChange = (e) => {
        setFormData(prev => ({ ...prev, province: e.target.value, city: '', barangay: '' }))
    }
    const handleCityChange = (e) => {
        setFormData(prev => ({ ...prev, city: e.target.value, barangay: '' }))
    }

    const handleBlur = useCallback((e) => {
        const { name } = e.target
        setTouchedFields(prev => ({ ...prev, [name]: true }))
        let fieldError = null
        switch (name) {
            case 'email':
            case 'contact_email':
                fieldError = validators.required(formData[name], 'Email') || validators.email(formData[name])
                break
            case 'password':
                fieldError = validators.required(formData.password, 'Password') || validators.minLength(formData.password, 6, 'Password')
                break
            case 'confirmPassword':
                fieldError = validators.passwordMatch(formData.password, formData.confirmPassword)
                break
            case 'contact_number':
                fieldError = validators.required(formData.contact_number, 'Contact number') || validators.phone(formData.contact_number)
                break
            case 'company_name':
                fieldError = validators.required(formData.company_name, 'Company name')
                break
        }
        setFieldErrors(prev => ({ ...prev, [name]: fieldError }))
    }, [formData])

    // --- Per-step validation ---
    const validateStep = (step) => {
        switch (step) {
            case 1:
                if (!formData.email.trim()) return 'Email is required.'
                if (!formData.password) return 'Password is required.'
                if (formData.password.length < 8 || !/(?=.*[a-zA-Z])(?=.*\d)/.test(formData.password)) return 'Password must be at least 8 characters and include letters and numbers.'
                if (formData.password !== formData.confirmPassword) return 'Passwords do not match.'
                return null
            case 2:
                if (!formData.company_name.trim()) return 'Business name is required.'
                if (!formData.office_type) return 'Please select an office classification.'
                if (!formData.employer_sector) return 'Please select an employer sector.'
                if (!formData.employer_type_specific) return 'Please select a specific employer type.'
                if (!formData.nature_of_business.trim()) return 'Line of business / industry is required.'
                if (!formData.total_work_force) return 'Please select a total work force size.'
                if (!formData.tin.trim()) return 'TIN is required.'
                return null
            case 3:
                if (!formData.province.trim()) return 'Province is required.'
                if (!formData.city.trim()) return 'City / Municipality is required.'
                if (!formData.barangay.trim()) return 'Barangay is required.'
                return null
            case 4:
                if (!formData.owner_name.trim()) return 'Name of owner / president is required.'
                if (!formData.representative_name.trim()) return 'Contact person full name is required.'
                if (!formData.representative_position.trim()) return 'Position is required.'
                if (!formData.contact_email.trim()) return 'Official contact email is required.'
                if (validators.email(formData.contact_email)) return 'Please enter a valid email address.'
                if (!formData.contact_number.trim()) return 'Mobile number is required.'
                if (validators.phone(formData.contact_number)) return 'Please enter a valid mobile number.'
                if (!formData.terms_accepted) return 'You must accept the Terms and Conditions.'
                if (!formData.peso_consent) return 'You must consent to PESO verification.'
                if (!formData.labor_compliance) return 'You must confirm compliance with labor regulations.'
                return null
            default:
                return null
        }
    }

    const nextStep = async () => {
        const validationError = validateStep(currentStep)
        if (validationError) {
            setError(validationError)
            return
        }
        setError('')

        if (currentStep === 1 && !accountCreated) {
            setLoading(true)
            try {
                const result = await createAccount(formData.email, formData.password, 'employer')
                if (result.emailVerificationRequired) {
                    navigate('/verify-email', { state: { email: formData.email } })
                    return
                }
                setAccountCreated(true)
                setCurrentStep(2)
            } catch (err) {
                if (err.message?.toLowerCase().includes('already registered') || err.status === 422) {
                    setError('An account with this email already exists. Please sign in instead.')
                } else if (err.message?.toLowerCase().includes('password')) {
                    setError('Password is too weak.')
                } else {
                    setError(err.message || 'Failed to create account.')
                }
            } finally {
                setLoading(false)
            }
            return
        }

        setSaving(true)
        try {
            let stepData = {}
            if (currentStep === 2) {
                stepData = {
                    company_name: formData.company_name,
                    name: formData.company_name,
                    trade_name: formData.trade_name,
                    acronym: formData.acronym,
                    office_type: formData.office_type,
                    employer_sector: formData.employer_sector,
                    employer_type_specific: formData.employer_type_specific,
                    nature_of_business: formData.nature_of_business,
                    total_work_force: formData.total_work_force,
                    tin: formData.tin,
                    business_reg_number: formData.business_reg_number,
                }
            } else if (currentStep === 3) {
                stepData = {
                    province: formData.province,
                    city: formData.city,
                    barangay: formData.barangay,
                    street: formData.street,
                }
            }
            await saveRegistrationStep(stepData, currentStep)
            setCurrentStep(prev => Math.min(prev + 1, LAST_STEP))
        } catch (err) {
            console.error('Error saving step:', err)
            setError('Failed to save progress. Please try again.')
        } finally {
            setSaving(false)
        }
    }

    const prevStep = () => {
        setError('')
        setCurrentStep(prev => Math.max(prev - 1, 1))
    }

    const handleSubmit = async (e) => {
        e.preventDefault()
        const validationError = validateStep(LAST_STEP)
        if (validationError) {
            setError(validationError)
            return
        }

        setError('')
        setLoading(true)

        try {
            const finalData = {
                // Step 4 (contact) is the last step, so it is saved with the completion write.
                owner_name: formData.owner_name,
                same_as_owner: formData.same_as_owner,
                representative_name: formData.representative_name,
                representative_position: formData.representative_position,
                name: formData.representative_name,
                contact_email: formData.contact_email,
                contact_number: formData.contact_number,
                telephone_number: formData.telephone_number,
                terms_accepted: formData.terms_accepted,
                peso_consent: formData.peso_consent,
                labor_compliance: formData.labor_compliance,
                rejection_reason: '',
            }

            await completeRegistration(finalData)

            // Emailed by the notifications webhook (recipient resolved server-side)
            await sendRegistrationReceivedEmail(currentUser?.uid)

            // Redirect to email verification if not yet confirmed
            if (!currentUser?.email_confirmed_at && !currentUser?.confirmed_at) {
                navigate('/verify-email', { state: { email: userData?.email || formData.email } })
            } else {
                navigate('/verify-identity')
            }
        } catch (err) {
            console.error('Employer registration error:', err)
            setError('Failed to complete registration. Please try again.')
        } finally {
            setLoading(false)
        }
    }

    // --- Progress bar ---
    const ProgressBar = () => (
        <div className="mb-6 sm:mb-8">
            <ol aria-label="Registration progress" className="flex items-start justify-between relative">
                {/* Progress line */}
                <li aria-hidden="true" className="absolute top-[18px] sm:top-5 left-0 right-0 h-0.5 bg-gray-200 list-none">
                    <div
                        className="h-full bg-primary-700 transition-[width] duration-300 ease-out-quart"
                        style={{ width: `${((currentStep - 1) / (STEPS.length - 1)) * 100}%` }}
                    />
                </li>
                {STEPS.map((step) => (
                    <li key={step.id} aria-current={currentStep === step.id ? 'step' : undefined} className="relative flex flex-col items-center z-10">
                        <div
                            aria-hidden="true"
                            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center border-2 transition-colors duration-200 ease-out-quart ${currentStep > step.id
                                ? 'bg-primary-700 border-primary-700 text-white'
                                : currentStep === step.id
                                    ? 'bg-white border-primary-700 text-primary-700'
                                    : 'bg-white border-gray-300 text-gray-500'
                                }`}
                        >
                            {currentStep > step.id ? (
                                <Check className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={2.5} />
                            ) : (
                                <step.icon className="w-4 h-4 sm:w-5 sm:h-5" />
                            )}
                        </div>
                        <span className={`text-[11px] sm:text-xs mt-2 whitespace-nowrap ${currentStep === step.id
                            ? 'text-primary-800 font-semibold'
                            : currentStep > step.id ? 'text-gray-700 font-medium' : 'text-gray-600 font-medium'
                            }`}>
                            {step.title}
                            {currentStep > step.id && <span className="sr-only"> (completed)</span>}
                        </span>
                    </li>
                ))}
            </ol>
        </div>
    )

    // --- Step content ---
    const renderStep = () => {
        switch (currentStep) {
            case 1:
                return (
                    <div className="space-y-5 animate-fade-in">
                        <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                            <Lock className="w-5 h-5 text-primary-700" aria-hidden="true" />
                            Create Your Account
                        </h3>

                        {/* Email */}
                        <div>
                            <label htmlFor="emp-email" className="label">Login Email Address <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <Mail className="input-icon" aria-hidden="true" />
                                <input id="emp-email" type="email" name="email" autoComplete="email" value={formData.email} onChange={handleChange} onBlur={handleBlur}
                                    aria-invalid={touchedFields.email && fieldErrors.email ? 'true' : undefined} aria-describedby={touchedFields.email && fieldErrors.email ? 'emp-email-error' : undefined}
                                    className="input-field pl-10" placeholder="Your login email" required />
                            </div>
                            {touchedFields.email && fieldErrors.email && (
                                <p id="emp-email-error" className="field-error">
                                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                                    {fieldErrors.email}
                                </p>
                            )}
                        </div>

                        {/* Password */}
                        <div>
                            <label htmlFor="emp-password" className="label">Password <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <Lock className="input-icon" aria-hidden="true" />
                                <input id="emp-password" type={showPassword ? 'text' : 'password'} name="password" value={formData.password} onChange={handleChange} onBlur={handleBlur}
                                    aria-invalid={touchedFields.password && fieldErrors.password ? 'true' : undefined} aria-describedby={touchedFields.password && fieldErrors.password ? 'emp-password-error' : undefined}
                                    className="input-field pl-10 pr-12" placeholder="Create a password (min 8 characters, letters and numbers)" required />
                                <button type="button" onClick={() => setShowPassword(!showPassword)}
                                    aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}
                                    className="btn-icon-sm absolute right-1.5 top-1/2 -translate-y-1/2">
                                    {showPassword ? <EyeOff className="w-[1.125rem] h-[1.125rem]" aria-hidden="true" /> : <Eye className="w-[1.125rem] h-[1.125rem]" aria-hidden="true" />}
                                </button>
                            </div>
                            {touchedFields.password && fieldErrors.password && (
                                <p id="emp-password-error" className="field-error">
                                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                                    {fieldErrors.password}
                                </p>
                            )}
                            {/* Password strength indicator */}
                            {formData.password && (
                                <div className="mt-2">
                                    <div className="flex gap-1 mb-1" aria-hidden="true">
                                        {[1, 2, 3, 4, 5].map(level => (
                                            <div
                                                key={level}
                                                className={`h-1.5 flex-1 rounded-full transition-colors ${
                                                    level <= passwordStrength.score
                                                        ? passwordStrength.color
                                                        : 'bg-gray-200'
                                                }`}
                                            />
                                        ))}
                                    </div>
                                    <p aria-live="polite" className={`text-xs font-medium ${passwordStrength.textColor}`}>
                                        {passwordStrength.label}
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Confirm Password */}
                        <div>
                            <label htmlFor="emp-confirmPassword" className="label">Confirm Password <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <Lock className="input-icon" aria-hidden="true" />
                                <input id="emp-confirmPassword" type={showPassword ? 'text' : 'password'} name="confirmPassword" value={formData.confirmPassword} onChange={handleChange} onBlur={handleBlur}
                                    aria-invalid={touchedFields.confirmPassword && fieldErrors.confirmPassword ? 'true' : undefined} aria-describedby={touchedFields.confirmPassword && fieldErrors.confirmPassword ? 'emp-confirmPassword-error' : undefined}
                                    className="input-field pl-10" placeholder="Re-enter your password" required />
                            </div>
                            {touchedFields.confirmPassword && fieldErrors.confirmPassword && (
                                <p id="emp-confirmPassword-error" className="field-error">
                                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                                    {fieldErrors.confirmPassword}
                                </p>
                            )}
                        </div>
                    </div>
                )

            case 2: {
                const sectorOptions = formData.employer_sector === 'public' ? PUBLIC_TYPES
                    : formData.employer_sector === 'private' ? PRIVATE_TYPES
                    : []
                return (
                    <div className="space-y-5 animate-fade-in">
                        <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                            <Building2 className="w-5 h-5 text-primary-700" aria-hidden="true" />
                            Establishment Details
                        </h3>

                        {/* Business Name */}
                        <div>
                            <label htmlFor="emp-company_name" className="label">Business Name <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <Building2 className="input-icon" aria-hidden="true" />
                                <input id="emp-company_name" type="text" name="company_name" value={formData.company_name} onChange={handleChange}
                                    className="input-field pl-10" placeholder="e.g. ABC Trading Corp" required />
                            </div>
                        </div>

                        {/* Trade Name */}
                        <div>
                            <label htmlFor="emp-trade_name" className="label">Trade Name</label>
                            <div className="input-group">
                                <Globe className="input-icon" aria-hidden="true" />
                                <input id="emp-trade_name" type="text" name="trade_name" value={formData.trade_name} onChange={handleChange}
                                    className="input-field pl-10" placeholder="Optional" />
                            </div>
                        </div>

                        {/* Acronym */}
                        <div>
                            <label htmlFor="emp-acronym" className="label">Acronym / Abbreviation</label>
                            <div className="input-group">
                                <Hash className="input-icon" aria-hidden="true" />
                                <input id="emp-acronym" type="text" name="acronym" value={formData.acronym} onChange={handleChange}
                                    className="input-field pl-10" placeholder="Optional" />
                            </div>
                        </div>

                        {/* Office Classification */}
                        <fieldset>
                            <legend className="label">Office Classification <span className="text-danger-600">*</span></legend>
                            <div className="grid grid-cols-2 gap-2 sm:gap-3">
                                {OFFICE_TYPES.map((opt) => (
                                    <label key={opt.value} className="choice-card items-center p-3 sm:p-4">
                                        <input type="radio" name="office_type" value={opt.value}
                                            checked={formData.office_type === opt.value} onChange={handleChange} className="radio mt-0" />
                                        <span className="min-w-0 font-medium text-gray-900">{opt.label}</span>
                                    </label>
                                ))}
                            </div>
                        </fieldset>

                        {/* Employer Sector */}
                        <fieldset>
                            <legend className="label">Employer Sector <span className="text-danger-600">*</span></legend>
                            <div className="grid grid-cols-2 gap-2 sm:gap-3">
                                {[{ value: 'private', label: 'Private' }, { value: 'public', label: 'Public' }].map((opt) => (
                                    <label key={opt.value} className="choice-card items-center p-3 sm:p-4">
                                        <input type="radio" name="employer_sector" value={opt.value}
                                            checked={formData.employer_sector === opt.value} onChange={handleChange} className="radio mt-0" />
                                        <span className="min-w-0 font-medium text-gray-900">{opt.label}</span>
                                    </label>
                                ))}
                            </div>
                        </fieldset>

                        {/* Specific Employer Type (depends on sector) */}
                        {formData.employer_sector && (
                            <fieldset>
                                <legend className="label">
                                    {formData.employer_sector === 'public' ? 'Type of Public Establishment' : 'Type of Private Establishment'}
                                    <span className="text-danger-600"> *</span>
                                </legend>
                                <div className="space-y-2">
                                    {sectorOptions.map((opt) => (
                                        <label key={opt.value} className="choice-card items-center p-3">
                                            <input type="radio" name="employer_type_specific" value={opt.value}
                                                checked={formData.employer_type_specific === opt.value} onChange={handleChange} className="radio mt-0" />
                                            <span className="min-w-0 text-sm text-gray-800">{opt.label}</span>
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
                        )}

                        {/* Line of Business / Industry */}
                        <div>
                            <label htmlFor="emp-nature_of_business" className="label">Line of Business / Industry <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <Briefcase className="input-icon" aria-hidden="true" />
                                <input id="emp-nature_of_business" type="text" name="nature_of_business" value={formData.nature_of_business} onChange={handleChange}
                                    className="input-field pl-10" placeholder="e.g. Retail, Manufacturing, IT Services" required />
                            </div>
                        </div>

                        {/* Total Work Force */}
                        <SearchableSelect
                            label="Total Work Force"
                            name="total_work_force"
                            value={WORKFORCE_SIZES.find(o => o.value === formData.total_work_force)?.label || ''}
                            onChange={(e) => {
                                const selectedLabel = e.target.value
                                const match = WORKFORCE_SIZES.find(o => o.label === selectedLabel)
                                handleChange({ target: { name: 'total_work_force', value: match?.value || '' } })
                            }}
                            options={WORKFORCE_SIZES.map(o => o.label)}
                            icon={Users}
                            required
                        />

                        {/* TIN */}
                        <div>
                            <label htmlFor="emp-tin" className="label">TIN (Tax Identification Number) <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <Hash className="input-icon" aria-hidden="true" />
                                <input id="emp-tin" type="text" name="tin" value={formData.tin} onChange={handleChange}
                                    className="input-field pl-10" placeholder="e.g. 123-456-789-000" required />
                            </div>
                        </div>

                        {/* Business Reg Number */}
                        <div>
                            <label htmlFor="emp-business_reg_number" className="label">Business Registration Number (DTI / SEC)</label>
                            <div className="input-group">
                                <Hash className="input-icon" aria-hidden="true" />
                                <input id="emp-business_reg_number" type="text" name="business_reg_number" value={formData.business_reg_number} onChange={handleChange}
                                    className="input-field pl-10" placeholder="If applicable" />
                            </div>
                        </div>
                    </div>
                )
            }

            case 3:
                return (
                    <div className="space-y-5 animate-fade-in">
                        <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                            <MapPin className="w-5 h-5 text-primary-700" aria-hidden="true" />
                            Business Address
                        </h3>

                        {/* Province */}
                        <SearchableSelect
                            label="Province"
                            name="province"
                            value={resolvedProvinceName || ''}
                            onChange={handleProvinceChange}
                            options={provinceOptions}
                            icon={MapPin}
                            required
                        />

                        {/* City */}
                        <SearchableSelect
                            label="City / Municipality"
                            name="city"
                            value={resolvedCityName || ''}
                            onChange={handleCityChange}
                            options={cityOptions}
                            icon={MapPin}
                            required
                        />

                        {/* Barangay */}
                        <SearchableSelect
                            label="Barangay"
                            name="barangay"
                            value={formData.barangay || ''}
                            onChange={handleChange}
                            options={barangayOptions}
                            icon={MapPin}
                            required
                        />

                        {/* Street */}
                        <div>
                            <label htmlFor="emp-street" className="label">Street / Village / Bldg Number</label>
                            <div className="input-group">
                                <Home className="input-icon" aria-hidden="true" />
                                <input id="emp-street" type="text" name="street" value={formData.street} onChange={handleChange}
                                    className="input-field pl-10" placeholder="Optional" />
                            </div>
                        </div>
                    </div>
                )

            case 4:
                return (
                    <div className="space-y-5 animate-fade-in">
                        <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                            <User className="w-5 h-5 text-primary-700" aria-hidden="true" />
                            Contact & Representative
                        </h3>

                        {/* Owner / President */}
                        <div>
                            <label htmlFor="emp-owner_name" className="label">Name of Owner / President <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <User className="input-icon" aria-hidden="true" />
                                <input id="emp-owner_name" type="text" name="owner_name" value={formData.owner_name} onChange={handleChange}
                                    className="input-field pl-10" placeholder="Full name of owner or president" required />
                            </div>
                        </div>

                        {/* Same as owner checkbox */}
                        <label className="choice">
                            <input type="checkbox" name="same_as_owner" checked={formData.same_as_owner} onChange={handleChange}
                                className="checkbox" />
                            <span className="text-sm text-gray-800">
                                Contact person is the same as Owner / President
                            </span>
                        </label>

                        {/* Contact Person Name */}
                        <div>
                            <label htmlFor="emp-representative_name" className="label">Contact Person Full Name <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <User className="input-icon" aria-hidden="true" />
                                <input id="emp-representative_name" type="text" name="representative_name" value={formData.representative_name} onChange={handleChange}
                                    disabled={formData.same_as_owner}
                                    className="input-field pl-10"
                                    placeholder="Authorized representative's full name" required />
                            </div>
                        </div>

                        {/* Position */}
                        <div>
                            <label htmlFor="emp-representative_position" className="label">Position <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <Briefcase className="input-icon" aria-hidden="true" />
                                <input id="emp-representative_position" type="text" name="representative_position" value={formData.representative_position} onChange={handleChange}
                                    className="input-field pl-10" placeholder="e.g. Owner, HR Manager, Director" required />
                            </div>
                        </div>

                        {/* Official Email */}
                        <div>
                            <label htmlFor="emp-contact_email" className="label">Official Contact Email <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <Mail className="input-icon" aria-hidden="true" />
                                <input id="emp-contact_email" type="email" name="contact_email" value={formData.contact_email} onChange={handleChange}
                                    className="input-field pl-10" placeholder="company@email.com" required />
                            </div>
                        </div>

                        {/* Mobile Number */}
                        <div>
                            <label htmlFor="emp-contact_number" className="label">Mobile Number <span className="text-danger-600">*</span></label>
                            <div className="input-group">
                                <Phone className="input-icon" aria-hidden="true" />
                                <input id="emp-contact_number" type="tel" name="contact_number" value={formData.contact_number} onChange={handleChange}
                                    className="input-field pl-10" placeholder="09XX XXX XXXX" required />
                            </div>
                        </div>

                        {/* Telephone / Landline */}
                        <div>
                            <label htmlFor="emp-telephone_number" className="label">Telephone / Landline Number</label>
                            <div className="input-group">
                                <Phone className="input-icon" aria-hidden="true" />
                                <input id="emp-telephone_number" type="tel" name="telephone_number" value={formData.telephone_number} onChange={handleChange}
                                    className="input-field pl-10" placeholder="Optional" />
                            </div>
                        </div>

                        <hr className="border-gray-200" />

                        {/* Agreements */}
                        <div className="space-y-1">
                            <h4 className="font-semibold text-gray-900 flex items-center gap-2 mb-2">
                                <Shield className="w-5 h-5 text-primary-700" aria-hidden="true" />
                                Agreements & Compliance
                            </h4>

                            <label className="choice">
                                <input type="checkbox" name="terms_accepted" checked={formData.terms_accepted} onChange={handleChange}
                                    className="checkbox" />
                                <span className="text-sm text-gray-800">
                                    I accept the <a href="#" className="link underline">Terms and Conditions</a> of PESO Connect. <span className="text-danger-600">*</span>
                                </span>
                            </label>

                            <label className="choice">
                                <input type="checkbox" name="peso_consent" checked={formData.peso_consent} onChange={handleChange}
                                    className="checkbox" />
                                <span className="text-sm text-gray-800">
                                    I consent to PESO verification and data processing in accordance with the Data Privacy Act of 2012. <span className="text-danger-600">*</span>
                                </span>
                            </label>

                            <label className="choice">
                                <input type="checkbox" name="labor_compliance" checked={formData.labor_compliance} onChange={handleChange}
                                    className="checkbox" />
                                <span className="text-sm text-gray-800">
                                    I confirm compliance with all applicable labor and employment laws and regulations. <span className="text-danger-600">*</span>
                                </span>
                            </label>
                        </div>
                    </div>
                )

            default:
                return null
        }
    }

    return (
        <div className="min-h-screen flex items-center justify-center p-4 py-8 sm:py-12">
            <div className="w-full max-w-2xl">
                {/* Header */}
                <div className="text-center mb-6 sm:mb-8 animate-fade-in">
                    <img src="/peso-logo.png" alt="PESO Connect" className="w-16 h-16 sm:w-20 sm:h-20 mx-auto mb-3 sm:mb-4" />
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Employer Registration</h1>
                    <p className="text-gray-600 mt-2">Register your business with PESO Connect</p>
                </div>

                {/* Progress */}
                <ProgressBar />

                {/* Form Card */}
                <div className="card animate-slide-up">
                    <form onSubmit={handleSubmit}>
                        {/* Error */}
                        {error && (
                            <div role="alert" className="alert-error mb-6">
                                <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
                                <p className="min-w-0">{error}</p>
                            </div>
                        )}

                        {/* Step Content */}
                        {renderStep()}

                        {/* Navigation */}
                        <div className="flex items-center justify-between gap-3 mt-6 sm:mt-8 pt-6 border-t border-gray-100">
                            {currentStep === 1 ? (
                                <Link to="/register"
                                    className="btn-ghost shrink-0 px-3 sm:px-4 text-gray-700 hover:text-gray-900 hover:bg-gray-100">
                                    <ChevronLeft className="w-5 h-5" aria-hidden="true" /> Back to Register
                                </Link>
                            ) : currentStep === 2 && accountCreated ? (
                                <Link to="/register"
                                    className="btn-ghost shrink-0 px-3 sm:px-4 text-gray-700 hover:text-gray-900 hover:bg-gray-100">
                                    <ChevronLeft className="w-5 h-5" aria-hidden="true" /> Back to Register
                                </Link>
                            ) : (
                                <button type="button" onClick={prevStep}
                                    className="btn-ghost shrink-0 px-3 sm:px-4 text-gray-700 hover:text-gray-900 hover:bg-gray-100">
                                    <ChevronLeft className="w-5 h-5" aria-hidden="true" /> Back
                                </button>
                            )}

                            {currentStep < LAST_STEP ? (
                                <button type="button" onClick={nextStep} disabled={loading || saving} aria-busy={loading || saving}
                                    className="btn-primary min-w-0">
                                    {loading || saving ? (
                                        <>
                                            <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                                            {loading ? 'Creating Account...' : 'Saving...'}
                                        </>
                                    ) : (
                                        <>
                                            Next <ChevronRight className="w-5 h-5" aria-hidden="true" />
                                        </>
                                    )}
                                </button>
                            ) : (
                                <button type="submit" disabled={loading || saving} aria-busy={loading}
                                    className="btn-primary min-w-0">
                                    {loading ? (
                                        <>
                                            <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                                            Submitting...
                                        </>
                                    ) : (
                                        <>
                                            Submit Registration <CheckCircle className="w-5 h-5" aria-hidden="true" />
                                        </>
                                    )}
                                </button>
                            )}
                        </div>
                    </form>
                </div>

                {/* Footer */}
                <p className="text-center text-gray-500 text-sm mt-8">
                    PESO Connect | San Carlos City, Negros Occidental
                </p>
            </div>
        </div>
    )
}

export default EmployerRegistration
