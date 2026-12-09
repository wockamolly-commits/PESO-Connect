import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Loader2, ShieldCheck, AlertCircle, ChevronLeft } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import {
    startKyc, uploadKycImage, runKycCheck, getMyLatestKyc,
    KycError, KYC_ERROR_MESSAGES,
} from '../services/kycService'
import { ID_TYPES, BUSINESS_DOC_TYPES } from '../utils/kycConstants'
import CameraCapture from '../components/kyc/CameraCapture'
import IdImageInput from '../components/kyc/IdImageInput'
import KycStatusPanel from '../components/kyc/KycStatusPanel'

const SHOW_PANEL_STATUSES = ['processing', 'needs_review', 'approved']

const VerifyIdentity = () => {
    const { currentUser, userData, fetchUserData } = useAuth()
    const navigate = useNavigate()

    const isEmployer = userData?.role === 'employer'
    const isHomeowner = userData?.subtype === 'homeowner'
    const steps = ['consent', 'idFront', 'idBack', ...(isEmployer ? ['businessDoc'] : []), 'selfie']

    const [loading, setLoading] = useState(true)
    const [result, setResult] = useState(null) // { status, userMessage }
    const [stepIndex, setStepIndex] = useState(0)
    const [consent, setConsent] = useState(false)
    const [idType, setIdType] = useState('')
    const [businessDocType, setBusinessDocType] = useState('')
    const [files, setFiles] = useState({})
    const [pose, setPose] = useState('')
    const [error, setError] = useState('')
    const [starting, setStarting] = useState(false)
    const submissionRef = useRef(null)

    useEffect(() => {
        if (isHomeowner) return undefined
        let cancelled = false
        getMyLatestKyc()
            .then(latest => {
                if (cancelled) return
                if (latest && SHOW_PANEL_STATUSES.includes(latest.status)) {
                    setResult({ status: latest.status, userMessage: latest.userMessage })
                }
            })
            .catch(() => { /* fall through to the wizard */ })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    }, [isHomeowner])

    if (isHomeowner) return <Navigate to="/dashboard" replace />

    const step = steps[stepIndex]
    const setFile = (kind) => (blob) => setFiles(prev => ({ ...prev, [kind]: blob }))
    const idBackLabel = idType === 'passport' ? 'Passport page opposite the photo page' : 'ID back'

    const canContinue = () => {
        switch (step) {
            case 'consent': return consent && !!idType
            case 'idFront': return !!files.id_front
            case 'idBack': return !!files.id_back
            case 'businessDoc': return !!businessDocType && !!files.business_doc
            default: return false
        }
    }

    // Entering the selfie step starts the attempt so the 10-minute window opens now.
    const beginSelfie = async () => {
        setError('')
        setStarting(true)
        try {
            const started = await startKyc({
                role: isEmployer ? 'employer' : 'jobseeker',
                idType,
                businessDocType: isEmployer ? businessDocType : null,
            })
            submissionRef.current = started.submissionId
            setPose(started.pose)
            setStepIndex(steps.indexOf('selfie'))
        } catch (err) {
            setError(err instanceof KycError ? err.message : KYC_ERROR_MESSAGES.kyc_unknown)
        } finally {
            setStarting(false)
        }
    }

    const handleContinue = () => {
        if (!canContinue()) return
        if (steps[stepIndex + 1] === 'selfie') beginSelfie()
        else setStepIndex(i => i + 1)
    }

    const handleSelfie = async (blob) => {
        setError('')
        setResult({ status: 'processing', userMessage: null })
        const submissionId = submissionRef.current
        try {
            const toUpload = { ...files, selfie: blob }
            for (const [kind, file] of Object.entries(toUpload)) {
                await uploadKycImage(currentUser.uid, submissionId, kind, file)
            }
            const outcome = await runKycCheck(submissionId)
            setResult({ status: outcome.status, userMessage: outcome.userMessage })
            if (outcome.status === 'approved') await fetchUserData(currentUser.uid)
        } catch (err) {
            // A failed upload or check leaves the attempt unusable; let the user start over.
            setResult({ status: 'error', userMessage: err instanceof KycError ? err.message : null })
        }
    }

    const retry = () => {
        submissionRef.current = null
        setFiles({})
        setPose('')
        setError('')
        setResult(null)
        setStepIndex(0)
    }

    const goBack = () => { setError(''); setStepIndex(i => Math.max(0, i - 1)) }

    if (loading) {
        return (
            <div className="flex min-h-screen items-center justify-center">
                <Loader2 className="h-10 w-10 animate-spin text-primary-600" aria-label="Loading" />
            </div>
        )
    }

    const renderStep = () => {
        switch (step) {
            case 'consent':
                return (
                    <div className="space-y-5">
                        <p className="text-gray-600">
                            To keep PESO Connect safe, we need to confirm who you are using a government ID and a live selfie.
                        </p>
                        <label className="flex items-start gap-3">
                            <input
                                type="checkbox"
                                checked={consent}
                                onChange={e => setConsent(e.target.checked)}
                                className="mt-1 h-4 w-4 rounded border-gray-300"
                            />
                            <span className="text-sm text-gray-700">
                                I agree that my ID and selfie photos will be used for identity verification for PESO Connect.
                                They are processed by Google Gemini, which is used to read the documents, and the ID and selfie
                                photos are deleted 90 days after the decision.
                            </span>
                        </label>
                        <div>
                            <label htmlFor="kyc-id-type" className="label">ID type</label>
                            <select
                                id="kyc-id-type"
                                value={idType}
                                onChange={e => setIdType(e.target.value)}
                                className="input-field"
                            >
                                <option value="">Select an ID type</option>
                                {ID_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                            </select>
                        </div>
                    </div>
                )
            case 'idFront':
                return <IdImageInput label="ID front" onChange={setFile('id_front')} />
            case 'idBack':
                return <IdImageInput key={idBackLabel} label={idBackLabel} onChange={setFile('id_back')} />
            case 'businessDoc':
                return (
                    <div className="space-y-5">
                        <div>
                            <label htmlFor="kyc-biz-type" className="label">Business document type</label>
                            <select
                                id="kyc-biz-type"
                                value={businessDocType}
                                onChange={e => setBusinessDocType(e.target.value)}
                                className="input-field"
                            >
                                <option value="">Select a document type</option>
                                {BUSINESS_DOC_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                            </select>
                        </div>
                        <IdImageInput label="Business document" allowPdf onChange={setFile('business_doc')} />
                    </div>
                )
            case 'selfie':
                return (
                    <div className="space-y-3">
                        <p className="text-sm text-gray-600">
                            Take a live selfie following the instruction below. You have 10 minutes.
                        </p>
                        <CameraCapture pose={pose} onCapture={handleSelfie} />
                    </div>
                )
            default:
                return null
        }
    }

    return (
        <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary-50 via-white to-accent-50 p-4 py-12">
            <div className="w-full max-w-xl">
                <div className="mb-6 text-center">
                    <ShieldCheck className="mx-auto mb-2 h-10 w-10 text-primary-600" />
                    <h1 className="text-2xl font-bold text-gray-900">Verify your identity</h1>
                </div>
                <div className="card">
                    {result ? (
                        <>
                            <KycStatusPanel
                                status={result.status}
                                userMessage={result.userMessage}
                                onRetry={result.status === 'rejected' || result.status === 'error' ? retry : undefined}
                            />
                            {result.status === 'approved' && (
                                <button type="button" className="btn-primary mt-2 w-full" onClick={() => navigate('/dashboard')}>
                                    Go to dashboard
                                </button>
                            )}
                        </>
                    ) : (
                        <>
                            {error && (
                                <div className="mb-4 flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700" role="alert">
                                    <AlertCircle className="h-5 w-5 flex-shrink-0" />
                                    <p className="text-sm">{error}</p>
                                </div>
                            )}
                            {renderStep()}
                            <div className="mt-6 flex items-center justify-between border-t border-gray-100 pt-4">
                                {stepIndex > 0 ? (
                                    <button type="button" onClick={goBack} className="flex items-center gap-1 text-gray-600">
                                        <ChevronLeft className="h-5 w-5" /> Back
                                    </button>
                                ) : <span />}
                                {step !== 'selfie' && (
                                    <button
                                        type="button"
                                        onClick={handleContinue}
                                        disabled={!canContinue() || starting}
                                        className="btn-primary flex items-center gap-2"
                                    >
                                        {starting && <Loader2 className="h-5 w-5 animate-spin" />} Continue
                                    </button>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    )
}

export default VerifyIdentity
