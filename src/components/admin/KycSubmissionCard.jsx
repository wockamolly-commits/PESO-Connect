import { useState } from 'react'
import {
    User, Building2, CheckCircle, XCircle, Loader2, FileText, Eye, ImageOff, ShieldCheck,
} from 'lucide-react'
import { getKycFiles } from '../../services/adminKycService'
import { NO_EXPIRY_ID_TYPES, ID_TYPES, BUSINESS_DOC_TYPES } from '../../utils/kycConstants'

const FILE_LABELS = {
    id_front: 'ID front',
    id_back: 'ID back',
    selfie: 'Selfie',
    business_doc: 'Business document',
}

const STATUS_STYLES = {
    needs_review: 'badge-warning',
    approved: 'badge-success',
    rejected: 'badge-error',
    error: 'bg-orange-50 text-orange-800 ring-orange-600/25',
}

// Plain-language labels for admins; the raw code stays in the tooltip.
const REASON_LABELS = {
    approved: 'All checks passed',
    id_expired: 'ID is expired',
    name_mismatch: 'Name does not match the profile',
    id_not_visible: 'ID not visible in the selfie',
    unreadable: 'Photos could not be read',
    wrong_id_type: 'Different ID type than selected',
    identity_unconfirmed: 'Identity could not be confirmed',
    business_mismatch: 'Business details do not match',
    business_doc_expired: 'Business document expired',
    qr_untrusted: 'QR code points to an unofficial site',
    low_confidence: 'Low confidence, needs a person',
    repeated_fraud_signals: 'Repeated warning signs',
    checker_error: 'Automatic check failed',
    manual_review: 'Manual review (no automated check)',
    business_review: 'Business document needs staff review',
}

const CHECK_LABELS = {
    legible: 'Photos readable',
    id_in_selfie: 'ID visible in selfie',
    expiry: 'ID not expired',
    name: 'Name matches profile',
    face: 'Face matches ID',
    pose: 'Requested pose',
    fraud: 'No tampering or screen photo',
    id_qr: 'ID QR code matches',
    qr_decoded: 'QR code found',
    qr_boost: 'Official QR code',
    business: 'Business details match',
    business_registry: 'Official registry check',
    extraction: 'Details read from photos',
    provider: 'Automatic checker',
}

// Informational only: a miss here is not a failure (many IDs have no QR code,
// and the registry check is not available yet).
const INFO_CHECKS = new Set(['qr_decoded', 'qr_boost', 'business_registry'])

const OPTION_LABELS = Object.fromEntries([...ID_TYPES, ...BUSINESS_DOC_TYPES].map(o => [o.value, o.label]))
const optionLabel = (value) => (value ? OPTION_LABELS[value] || value : value)

const humanize = (value) => String(value ?? '').replace(/_/g, ' ')

const joinName = (...parts) => parts.map(p => String(p ?? '').trim()).filter(Boolean).join(' ')

const display = (value) => {
    if (value === null || value === undefined || value === '') return '—'
    return String(value)
}

/** Today in Asia/Manila as YYYY-MM-DD (the server checks the same calendar). */
const manilaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })

const formatScore = (score) => (typeof score === 'number' ? String(Math.round(score * 100) / 100) : '—')

/** Rows of "what the document says" next to "what the profile says". */
const comparisonRows = (sub) => {
    const extracted = sub.extracted || {}
    if (sub.role === 'employer') {
        const doc = extracted.business_doc || {}
        return [
            ['Name on ID', extracted.full_name, joinName(sub.representative_name) || joinName(sub.owner_name)],
            ['ID type', optionLabel(extracted.id_type_detected), optionLabel(sub.id_type)],
            ['ID number', extracted.id_number, null],
            ['Birthdate', extracted.birthdate, null],
            ['ID expiry', extracted.expiry_date, null],
            ['Business name', doc.business_name, sub.company_name],
            ['Registration no.', doc.registration_number, sub.business_reg_number],
            ['Business document', optionLabel(doc.doc_type), optionLabel(sub.business_doc_type)],
            ['Document validity', doc.validity_date, null],
            ['Representative on document', doc.representative_name_if_present, sub.representative_name],
        ]
    }
    return [
        ['Name on ID', extracted.full_name, joinName(sub.first_name, sub.middle_name, sub.surname, sub.suffix)],
        ['ID type', optionLabel(extracted.id_type_detected), optionLabel(sub.id_type)],
        ['ID number', extracted.id_number, null],
        ['Birthdate', extracted.birthdate, null],
        ['ID expiry', extracted.expiry_date, null],
    ]
}

const KycSubmissionCard = ({
    submission: sub,
    busy = false,
    highlighted = false,
    onApprove,
    onReject,
    onViewDocument,
}) => {
    const [files, setFiles] = useState(null)
    const [filesLoading, setFilesLoading] = useState(false)
    const [filesError, setFilesError] = useState('')
    const [purged, setPurged] = useState(Boolean(sub.images_purged_at))
    const [idExpiresOn, setIdExpiresOn] = useState('')

    const isEmployer = sub.role === 'employer'
    const displayName = isEmployer
        ? (sub.company_name || sub.user_name || 'Unnamed business')
        : (joinName(sub.first_name, sub.middle_name, sub.surname, sub.suffix) || sub.user_name || 'Unnamed user')
    const checks = sub.checks && typeof sub.checks === 'object' ? Object.entries(sub.checks) : []
    const extractedInfo = sub.extracted && typeof sub.extracted === 'object' ? sub.extracted : {}
    const reasonLabel = REASON_LABELS[sub.reason_code] || null
    const canDecide = sub.status === 'needs_review'
    // The approval records the ID's expiry (it drives the annual reset). When the
    // checker read none (e.g. manual review) and the ID type expires, the admin
    // must enter it from the document; the server enforces the same rule.
    const needsExpiryInput = canDecide && !extractedInfo.expiry_date && !NO_EXPIRY_ID_TYPES.includes(sub.id_type)
    const today = manilaToday()
    const expiryValid = !needsExpiryInput || (/^\d{4}-\d{2}-\d{2}$/.test(idExpiresOn) && idExpiresOn >= today)
    const expiryInputId = `kyc-id-expiry-${sub.id}`
    const decidedLabel = sub.status === 'needs_review'
        ? null
        : sub.decided_by ? 'Decided by an admin' : 'Decided automatically'

    const loadFiles = async () => {
        setFilesLoading(true)
        setFilesError('')
        try {
            setFiles(await getKycFiles(sub.id))
        } catch (err) {
            if (err?.code === 'kyc_images_purged') setPurged(true)
            else setFilesError(err?.message || 'Could not load the documents.')
        } finally {
            setFilesLoading(false)
        }
    }

    return (
        <div
            data-submission-id={sub.id}
            data-highlighted={highlighted ? 'true' : 'false'}
            className={`bg-white border rounded-2xl shadow-card overflow-hidden transition-colors ${highlighted
                ? 'border-primary-500 ring-2 ring-primary-500/30'
                : 'border-gray-200 hover:border-gray-300'}`}
        >
            {/* Summary */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:p-5 gap-3 sm:gap-4">
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                    <div className="w-11 h-11 bg-primary-50 rounded-xl flex items-center justify-center flex-shrink-0 border border-primary-100">
                        {isEmployer
                            ? <Building2 className="w-5 h-5 text-primary-700" aria-hidden="true" />
                            : <User className="w-5 h-5 text-primary-700" aria-hidden="true" />}
                    </div>
                    <div className="min-w-0">
                        <h3 className="font-semibold text-gray-900 truncate">{displayName}</h3>
                        <p className="text-sm text-gray-600 truncate">
                            <span>{sub.email}</span>
                            {' • '}{isEmployer ? 'Employer' : 'Jobseeker'}
                            {' • '}Attempt {sub.attempt_count ?? 1}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:flex-shrink-0">
                    {sub.reason_code && (
                        <span title={sub.reason_code} className="badge badge-neutral">
                            {reasonLabel || humanize(sub.reason_code)}
                        </span>
                    )}
                    <span className={`badge capitalize ${STATUS_STYLES[sub.status] || 'badge-neutral'}`}>
                        {humanize(sub.status)}
                    </span>
                </div>
            </div>

            <div className="px-4 sm:px-5 pb-5 border-t border-gray-200 pt-5 space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Extracted vs profile */}
                    <div>
                        <h4 className="font-semibold text-gray-900 mb-3 text-sm">Document vs profile</h4>
                        <div className="overflow-x-auto">
                        <table className="w-full min-w-[300px] text-sm">
                            <thead>
                                <tr className="text-left text-xs font-semibold uppercase tracking-wide text-gray-600 bg-gray-50">
                                    <th scope="col" className="py-2 px-2 font-semibold">Field</th>
                                    <th scope="col" className="py-2 px-2 font-semibold">On the document</th>
                                    <th scope="col" className="py-2 px-2 font-semibold">On the profile</th>
                                </tr>
                            </thead>
                            <tbody>
                                {comparisonRows(sub).map(([label, fromDoc, fromProfile]) => (
                                    <tr key={label} className="border-t border-gray-200">
                                        <td className="py-2 px-2 text-gray-600">{label}</td>
                                        <td className="py-2 px-2 text-gray-900 break-all">{display(fromDoc)}</td>
                                        <td className="py-2 px-2 text-gray-900 break-all">{display(fromProfile)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        </div>
                    </div>

                    {/* Checks */}
                    <div>
                        <h4 className="font-semibold text-gray-900 mb-3 text-sm flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 text-primary-700" aria-hidden="true" /> Automated checks
                        </h4>
                        {checks.length === 0 ? (
                            <p className="text-sm text-gray-600">No checks were recorded.</p>
                        ) : (
                            <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                            <table className="w-full min-w-[440px] text-sm">
                                <thead>
                                    <tr className="text-left text-xs font-semibold uppercase tracking-wide text-gray-600 bg-gray-50">
                                        <th scope="col" className="py-2 px-2 font-semibold">Check</th>
                                        <th scope="col" className="py-2 px-2 font-semibold">Result</th>
                                        <th scope="col" className="py-2 px-2 font-semibold">Score</th>
                                        <th scope="col" className="py-2 px-2 font-semibold">Detail</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {checks.map(([name, check]) => (
                                        <tr key={name} className="border-t border-gray-200">
                                            <td className="py-2 px-2 text-gray-800" title={name}>{CHECK_LABELS[name] || humanize(name)}</td>
                                            <td className="py-2 px-2">
                                                <span className={`font-medium ${check?.pass ? 'text-emerald-700' : INFO_CHECKS.has(name) ? 'text-gray-600' : 'text-danger-700'}`}>
                                                    {check?.pass ? 'Pass' : INFO_CHECKS.has(name) ? 'None' : 'Fail'}
                                                </span>
                                            </td>
                                            <td className="py-2 px-2 text-gray-800 tabular">{formatScore(check?.score)}</td>
                                            <td className="py-2 px-2 text-gray-600">{check?.detail || ''}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            </div>
                        )}
                    </div>
                </div>

                {/* Documents: loaded on request, each load is audited */}
                <div>
                    <h4 className="font-semibold text-gray-900 mb-3 text-sm flex items-center gap-2">
                        <FileText className="w-4 h-4 text-primary-700" aria-hidden="true" /> Documents
                    </h4>
                    {purged ? (
                        <p className="flex items-center gap-2 text-sm text-gray-600">
                            <ImageOff className="w-4 h-4 text-gray-400" aria-hidden="true" /> The images were deleted after the decision.
                        </p>
                    ) : files ? (
                        files.length === 0 ? (
                            <p className="text-sm text-gray-600">No files were uploaded for this submission.</p>
                        ) : (
                            <div className="flex flex-wrap gap-2">
                                {files.map(file => (
                                    <button
                                        key={file.kind}
                                        type="button"
                                        onClick={() => onViewDocument?.(file.url, `${FILE_LABELS[file.kind] || humanize(file.kind)} — ${displayName}`)}
                                        className="btn-secondary btn-sm"
                                    >
                                        <FileText className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                        {FILE_LABELS[file.kind] || humanize(file.kind)}
                                    </button>
                                ))}
                            </div>
                        )
                    ) : (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                            <button
                                type="button"
                                onClick={loadFiles}
                                disabled={filesLoading}
                                aria-busy={filesLoading}
                                className="btn-secondary btn-sm self-start"
                            >
                                {filesLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                                View documents
                            </button>
                            <span className="text-xs text-gray-600">Opening the documents is recorded in the audit log.</span>
                        </div>
                    )}
                    {filesError && <p className="field-error" role="alert">{filesError}</p>}
                </div>

                {sub.user_message && sub.status !== 'needs_review' && (
                    <p className="text-sm text-gray-700">
                        <span className="text-gray-600 font-medium">Message to the user:</span> {sub.user_message}
                    </p>
                )}

                <div className="pt-4 border-t border-gray-200 flex items-center gap-3 flex-wrap">
                    <span className="text-xs text-gray-600">
                        Submitted {sub.created_at ? new Date(sub.created_at).toLocaleString() : '—'}
                        {sub.decided_at && ` • Decided ${new Date(sub.decided_at).toLocaleString()}`}
                        {decidedLabel && ` • ${decidedLabel}`}
                    </span>
                    {canDecide && (
                        <div className="w-full sm:w-auto sm:ml-auto flex items-center gap-3 flex-wrap">
                            {needsExpiryInput && (
                                <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
                                    <label htmlFor={expiryInputId} className="text-sm font-medium text-gray-800">
                                        ID expiry date <span className="text-danger-700" aria-hidden="true">*</span>
                                    </label>
                                    <input
                                        id={expiryInputId}
                                        type="date"
                                        required
                                        min={today}
                                        value={idExpiresOn}
                                        onChange={(e) => setIdExpiresOn(e.target.value)}
                                        className="input-field flex-1 sm:flex-none sm:w-auto min-w-0"
                                    />
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={() => onApprove?.(sub, needsExpiryInput ? { idExpiresOn } : undefined)}
                                disabled={busy || !expiryValid}
                                title={expiryValid ? undefined : 'Enter the expiry date printed on the ID (today or later) to approve'}
                                aria-busy={busy}
                                className="btn-success flex-1 sm:flex-none"
                            >
                                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                                Approve
                            </button>
                            <button
                                type="button"
                                onClick={() => onReject?.(sub)}
                                disabled={busy}
                                className="btn-danger-soft flex-1 sm:flex-none"
                            >
                                <XCircle className="w-4 h-4" />
                                Reject
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}

export { KycSubmissionCard }
export default KycSubmissionCard
