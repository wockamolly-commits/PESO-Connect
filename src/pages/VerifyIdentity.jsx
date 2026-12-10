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

const SHOW_PANEL_STATUSES = ['processing', 'needs_review']
// outcomes of a finished check (each one changes kyc_status on the server)
const FINAL_STATUSES = ['approved', 'rejected', 'needs_review', 'error']
// outcomes the user can retry
const RETRY_STATUSES = ['rejected', 'error']
// Reasons where the ID photos were fine and only the selfie needs redoing; any
// other rejection (ID or business document related) goes back to the ID photos.
const SELFIE_RETRY_REASONS = ['id_not_visible', 'identity_unconfirmed', 'low_confidence', 'checker_error']
const ID_TYPE_VALUES = ID_TYPES.map(t => t.value)
const BUSINESS_DOC_VALUES = BUSINESS_DOC_TYPES.map(t => t.value)
const IN_PROGRESS_MESSAGE = 'You already have a verification in progress. Wait a few minutes (up to 10) for it to expire, then try again.'
const WINDOW_ENDED_MESSAGE = 'Your 10-minute window ended. Press Continue to start a new attempt.'
const TYPE_CHANGED_MESSAGE = 'You changed the ID or document type while an attempt is open. Switch back to continue it, or wait for its 10-minute window to end to start a new one.'

const formatRemaining = (ms) => {
    const total = Math.max(0, Math.ceil(ms / 1000))
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

const VerifyIdentity = () => {
    const { currentUser, userData, fetchUserData } = useAuth()
    const navigate = useNavigate()

    const isEmployer = userData?.role === 'employer'
    const isHomeowner = userData?.subtype === 'homeowner'
    const steps = ['consent', 'idFront', 'idBack', ...(isEmployer ? ['businessDoc'] : []), 'selfie']

    const [loading, setLoading] = useState(true)
    const [result, setResult] = useState(null) // { status, reasonCode, userMessage }
    const [stepIndex, setStepIndex] = useState(0)
    const [consent, setConsent] = useState(false)
    const [idType, setIdType] = useState('')
    const [businessDocType, setBusinessDocType] = useState('')
    const [files, setFiles] = useState({})
    const [pose, setPose] = useState('')
    const [captureKey, setCaptureKey] = useState(0)
    const [error, setError] = useState('')
    const [starting, setStarting] = useState(false)
    const [attempt, setAttempt] = useState(null) // { submissionId, pose, expiresAt, idType, businessDocType }
    const [now, setNow] = useState(() => Date.now())
    const attemptRef = useRef(null)
    const uploadedRef = useRef(new Set()) // kinds already stored for the current attempt
    const checkPendingRef = useRef(false) // uploads done, check not completed

    useEffect(() => {
        if (isHomeowner) return undefined
        let cancelled = false
        getMyLatestKyc()
            .then(latest => {
                if (cancelled) return
                if (userData?.kyc_status === 'verified') {
                    setResult({ status: 'approved', reasonCode: null, userMessage: null })
                } else if (latest && SHOW_PANEL_STATUSES.includes(latest.status)) {
                    setResult({ status: latest.status, reasonCode: latest.reasonCode, userMessage: latest.userMessage })
                } else if (latest && RETRY_STATUSES.includes(latest.status) && ID_TYPE_VALUES.includes(latest.idType)) {
                    // A retry without the files in memory (reload, dashboard notice):
                    // the user consented for the last attempt; preselect its types
                    // and open the ID photo step.
                    setIdType(latest.idType)
                    if (userData?.role === 'employer' && BUSINESS_DOC_VALUES.includes(latest.businessDocType)) {
                        setBusinessDocType(latest.businessDocType)
                    }
                    setConsent(true)
                    setStepIndex(1)
                }
            })
            .catch(() => { /* fall through to the wizard */ })
            .finally(() => { if (!cancelled) setLoading(false) })
        return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isHomeowner])

    const isLive = (a) => !!a && Date.parse(a.expiresAt) > Date.now()

    const discardAttempt = () => {
        attemptRef.current = null
        uploadedRef.current = new Set()
        checkPendingRef.current = false
        setAttempt(null)
    }

    // Countdown; when the window closes the attempt is dropped and the next one starts fresh.
    const stepKey = steps[stepIndex]
    useEffect(() => {
        if (!attempt || result) return undefined
        const id = setInterval(() => {
            setNow(Date.now())
            if (!isLive(attemptRef.current)) {
                discardAttempt()
                setStepIndex(i => (steps[i] === 'selfie' ? i - 1 : i))
                setError(WINDOW_ENDED_MESSAGE)
            }
        }, 1000)
        return () => clearInterval(id)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attempt, result, stepKey])

    if (isHomeowner) return <Navigate to="/dashboard" replace />

    const step = steps[stepIndex]
    const docKinds = ['id_front', 'id_back', ...(isEmployer ? ['business_doc'] : [])]
    const setFile = (kind) => (blob) => setFiles(prev => ({ ...prev, [kind]: blob }))
    const dropFiles = (...kinds) => setFiles(prev => {
        const next = { ...prev }
        kinds.forEach(k => { delete next[k] })
        return next
    })
    // Photos of one document type do not fit another.
    const changeIdType = (value) => {
        if (value !== idType) dropFiles('id_front', 'id_back')
        setIdType(value)
    }
    const changeBusinessDocType = (value) => {
        if (value !== businessDocType) dropFiles('business_doc')
        setBusinessDocType(value)
    }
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

    // Entering the selfie step opens the 10-minute window. An unexpired attempt is reused
    // so Back/Continue or a camera retry never leaves a dangling one that blocks the next start.
    // The open attempt was started for its own types: one opened for other types
    // cannot be reused, and a new one is refused until it ends (kyc_in_progress).
    const beginSelfie = async () => {
        setError('')
        const wantedBizType = isEmployer ? businessDocType : null
        const open = attemptRef.current
        if (isLive(open)) {
            if (open.idType !== idType || open.businessDocType !== wantedBizType) {
                setError(TYPE_CHANGED_MESSAGE)
                return
            }
            setPose(open.pose)
            setStepIndex(steps.indexOf('selfie'))
            return
        }
        discardAttempt()
        setStarting(true)
        try {
            const started = await startKyc({
                role: isEmployer ? 'employer' : 'jobseeker',
                idType,
                businessDocType: wantedBizType,
            })
            const next = {
                submissionId: started.submissionId,
                pose: started.pose,
                expiresAt: started.expiresAt,
                idType,
                businessDocType: wantedBizType,
            }
            attemptRef.current = next
            setAttempt(next)
            setNow(Date.now())
            setPose(started.pose)
            setStepIndex(steps.indexOf('selfie'))
        } catch (err) {
            if (err instanceof KycError && err.code === 'kyc_in_progress') setError(IN_PROGRESS_MESSAGE)
            else setError(err instanceof KycError ? err.message : KYC_ERROR_MESSAGES.kyc_unknown)
        } finally {
            setStarting(false)
        }
    }

    const handleContinue = () => {
        if (!canContinue()) return
        if (steps[stepIndex + 1] === 'selfie') beginSelfie()
        else setStepIndex(i => i + 1)
    }

    const runCheck = async (submissionId) => {
        setResult({ status: 'processing', reasonCode: null, userMessage: null })
        try {
            const outcome = await runKycCheck(submissionId)
            checkPendingRef.current = false
            setResult({ status: outcome.status, reasonCode: outcome.reasonCode ?? null, userMessage: outcome.userMessage })
            // Every final result changed kyc_status (and maybe is_verified) on
            // the server: refresh the merged profile. A failed refresh must not
            // turn the result shown into a network error.
            if (FINAL_STATUSES.includes(outcome.status)) {
                try {
                    await fetchUserData(currentUser.uid)
                } catch (refreshErr) {
                    console.error('VerifyIdentity: profile refresh failed', refreshErr)
                }
            }
        } catch (err) {
            // Network failure: the check is idempotent, so retry re-invokes it on the same submission.
            checkPendingRef.current = true
            setResult({ status: 'error', reasonCode: null, userMessage: err instanceof KycError ? err.message : null })
        }
    }

    const handleSelfie = async (blob) => {
        setError('')
        const current = attemptRef.current
        if (!isLive(current)) {
            discardAttempt()
            setStepIndex(i => Math.max(0, i - 1))
            setError(WINDOW_ENDED_MESSAGE)
            return
        }
        const toUpload = { ...files, selfie: blob }
        try {
            await Promise.all(
                Object.entries(toUpload)
                    .filter(([kind]) => !uploadedRef.current.has(kind))
                    .map(async ([kind, file]) => {
                        await uploadKycImage(currentUser.uid, current.submissionId, kind, file)
                        uploadedRef.current.add(kind)
                    }),
            )
        } catch (err) {
            // Stay on the selfie step with the same attempt; only the missing files are re-sent.
            setError(err instanceof KycError ? err.message : KYC_ERROR_MESSAGES.kyc_upload_failed)
            setCaptureKey(k => k + 1)
            return
        }
        await runCheck(current.submissionId)
    }

    // Every retry is a new submission (new pose, new window, counted by the
    // limit). The chosen types and the ID / business document files are kept:
    // a selfie problem goes straight to the selfie (the kept files are uploaded
    // into the new submission's folder with it), anything else back to the ID
    // photos with the kept ones as replaceable previews.
    const retry = () => {
        if (checkPendingRef.current && isLive(attemptRef.current)) {
            runCheck(attemptRef.current.submissionId)
            return
        }
        const selfieOnly = result?.status === 'error' || SELFIE_RETRY_REASONS.includes(result?.reasonCode)
        const haveEverything = !!idType && (!isEmployer || !!businessDocType) && docKinds.every(k => files[k])
        discardAttempt()
        setPose('')
        setError('')
        setResult(null)
        if (selfieOnly && haveEverything) {
            // On a refusal (e.g. the attempt limit) the message shows on the last document step.
            setStepIndex(steps.indexOf('selfie') - 1)
            beginSelfie()
        } else {
            setStepIndex(idType ? steps.indexOf('idFront') : 0)
        }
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
                                className="mt-0.5 h-5 w-5 flex-shrink-0 rounded border-gray-300 sm:mt-1 sm:h-4 sm:w-4"
                            />
                            <span className="text-sm text-gray-700">
                                I agree that my ID and selfie photos{isEmployer ? ' and my business document' : ''} will be used for identity
                                verification for PESO Connect. The documents{isEmployer ? ', including the business document,' : ''} are either checked automatically by
                                Google (Gemini) or reviewed by PESO staff, and the photos are deleted 90 days after the decision.
                            </span>
                        </label>
                        <div>
                            <label htmlFor="kyc-id-type" className="label">ID type</label>
                            <select
                                id="kyc-id-type"
                                value={idType}
                                onChange={e => changeIdType(e.target.value)}
                                className="input-field"
                            >
                                <option value="">Select an ID type</option>
                                {ID_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                            </select>
                        </div>
                    </div>
                )
            case 'idFront':
                return <IdImageInput key="id_front" label="ID front" value={files.id_front} onChange={setFile('id_front')} />
            case 'idBack':
                return <IdImageInput key={`id_back:${idBackLabel}`} label={idBackLabel} value={files.id_back} onChange={setFile('id_back')} />
            case 'businessDoc':
                return (
                    <div className="space-y-5">
                        <div>
                            <label htmlFor="kyc-biz-type" className="label">Business document type</label>
                            <select
                                id="kyc-biz-type"
                                value={businessDocType}
                                onChange={e => changeBusinessDocType(e.target.value)}
                                className="input-field"
                            >
                                <option value="">Select a document type</option>
                                {BUSINESS_DOC_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                            </select>
                        </div>
                        <IdImageInput key="business_doc" label="Business document" allowPdf value={files.business_doc} onChange={setFile('business_doc')} />
                    </div>
                )
            case 'selfie':
                return (
                    <div className="space-y-3">
                        <p className="text-sm text-gray-600">
                            Take a live selfie following the instruction below. You have 10 minutes.
                        </p>
                        {attempt && (
                            <p className="text-sm font-medium text-gray-700" aria-live="off">
                                Time left: {formatRemaining(Date.parse(attempt.expiresAt) - now)}
                            </p>
                        )}
                        <CameraCapture key={captureKey} pose={pose} onCapture={handleSelfie} />
                    </div>
                )
            default:
                return null
        }
    }

    return (
        <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary-50 via-white to-accent-50 px-4 py-6 sm:py-12">
            <div className="w-full max-w-xl">
                <div className="mb-6 text-center">
                    <ShieldCheck className="mx-auto mb-2 h-10 w-10 text-primary-600" />
                    <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">Verify your identity</h1>
                    {userData?.kyc_status === 'required' && (
                        <p className="mt-2 text-sm text-amber-700">
                            Your account needs to be verified again before you can continue. Please complete the steps below.
                        </p>
                    )}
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
                            <div className="mt-6 flex items-center justify-between gap-3 border-t border-gray-100 pt-4">
                                {stepIndex > 0 ? (
                                    <button type="button" onClick={goBack} className="-ml-2 flex min-h-[44px] items-center gap-1 px-2 text-gray-600">
                                        <ChevronLeft className="h-5 w-5" /> Back
                                    </button>
                                ) : <span />}
                                {step !== 'selfie' && (
                                    <button
                                        type="button"
                                        onClick={handleContinue}
                                        disabled={!canContinue() || starting}
                                        className="btn-primary flex min-h-[44px] items-center justify-center gap-2"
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
