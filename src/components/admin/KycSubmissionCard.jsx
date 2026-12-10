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
    needs_review: 'bg-amber-500/15 text-amber-400',
    approved: 'bg-emerald-500/15 text-emerald-400',
    rejected: 'bg-red-500/15 text-red-400',
    error: 'bg-orange-500/15 text-orange-400',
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
            className={`bg-slate-900/80 backdrop-blur-sm border rounded-2xl overflow-hidden transition-colors ${highlighted
                ? 'border-indigo-500/60 ring-2 ring-indigo-500/30'
                : 'border-slate-800 hover:border-slate-700'}`}
        >
            {/* Summary */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 sm:p-5 gap-3 sm:gap-4">
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                    <div className="w-11 h-11 bg-slate-800 rounded-xl flex items-center justify-center flex-shrink-0 border border-slate-700">
                        {isEmployer
                            ? <Building2 className="w-5 h-5 text-indigo-400" />
                            : <User className="w-5 h-5 text-blue-400" />}
                    </div>
                    <div className="min-w-0">
                        <h3 className="font-semibold text-slate-100 truncate">{displayName}</h3>
                        <p className="text-sm text-slate-500 truncate">
                            <span>{sub.email}</span>
                            {' • '}{isEmployer ? 'Employer' : 'Jobseeker'}
                            {' • '}Attempt {sub.attempt_count ?? 1}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:flex-shrink-0">
                    {sub.reason_code && (
                        <span title={sub.reason_code} className="px-2 py-1 rounded-lg bg-slate-800 text-xs text-slate-300">
                            {reasonLabel || humanize(sub.reason_code)}
                        </span>
                    )}
                    <span className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize ${STATUS_STYLES[sub.status] || 'bg-slate-800 text-slate-300'}`}>
                        {humanize(sub.status)}
                    </span>
                </div>
            </div>

            <div className="px-4 sm:px-5 pb-5 border-t border-slate-800 pt-5 space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Extracted vs profile */}
                    <div>
                        <h4 className="font-semibold text-slate-200 mb-3 text-sm">Document vs profile</h4>
                        <div className="overflow-x-auto">
                        <table className="w-full min-w-[300px] text-sm">
                            <thead>
                                <tr className="text-left text-xs text-slate-500">
                                    <th className="py-1.5 pr-3 font-medium">Field</th>
                                    <th className="py-1.5 pr-3 font-medium">On the document</th>
                                    <th className="py-1.5 font-medium">On the profile</th>
                                </tr>
                            </thead>
                            <tbody>
                                {comparisonRows(sub).map(([label, fromDoc, fromProfile]) => (
                                    <tr key={label} className="border-t border-slate-800/80">
                                        <td className="py-1.5 pr-3 text-slate-500">{label}</td>
                                        <td className="py-1.5 pr-3 text-slate-200 break-all">{display(fromDoc)}</td>
                                        <td className="py-1.5 text-slate-200 break-all">{display(fromProfile)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        </div>
                    </div>

                    {/* Checks */}
                    <div>
                        <h4 className="font-semibold text-slate-200 mb-3 text-sm flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 text-indigo-400" /> Automated checks
                        </h4>
                        {checks.length === 0 ? (
                            <p className="text-sm text-slate-500">No checks were recorded.</p>
                        ) : (
                            <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
                            <table className="w-full min-w-[440px] text-sm">
                                <thead>
                                    <tr className="text-left text-xs text-slate-500">
                                        <th className="py-1.5 pr-3 font-medium">Check</th>
                                        <th className="py-1.5 pr-3 font-medium">Result</th>
                                        <th className="py-1.5 pr-3 font-medium">Score</th>
                                        <th className="py-1.5 font-medium">Detail</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {checks.map(([name, check]) => (
                                        <tr key={name} className="border-t border-slate-800/80">
                                            <td className="py-1.5 pr-3 text-slate-300" title={name}>{CHECK_LABELS[name] || humanize(name)}</td>
                                            <td className="py-1.5 pr-3">
                                                <span className={check?.pass ? 'text-emerald-400' : INFO_CHECKS.has(name) ? 'text-slate-400' : 'text-red-400'}>
                                                    {check?.pass ? 'Pass' : INFO_CHECKS.has(name) ? 'None' : 'Fail'}
                                                </span>
                                            </td>
                                            <td className="py-1.5 pr-3 text-slate-300">{formatScore(check?.score)}</td>
                                            <td className="py-1.5 text-slate-500">{check?.detail || ''}</td>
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
                    <h4 className="font-semibold text-slate-200 mb-3 text-sm flex items-center gap-2">
                        <FileText className="w-4 h-4 text-indigo-400" /> Documents
                    </h4>
                    {purged ? (
                        <p className="flex items-center gap-2 text-sm text-slate-500">
                            <ImageOff className="w-4 h-4" /> The images were deleted after the decision.
                        </p>
                    ) : files ? (
                        files.length === 0 ? (
                            <p className="text-sm text-slate-500">No files were uploaded for this submission.</p>
                        ) : (
                            <div className="flex flex-wrap gap-2">
                                {files.map(file => (
                                    <button
                                        key={file.kind}
                                        type="button"
                                        onClick={() => onViewDocument?.(file.url, `${FILE_LABELS[file.kind] || humanize(file.kind)} — ${displayName}`)}
                                        className="flex items-center gap-2 px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-slate-800/60 border border-slate-700/50 rounded-xl text-sm text-slate-300 hover:border-indigo-500/30 hover:bg-slate-800 transition-all"
                                    >
                                        <FileText className="w-4 h-4 text-indigo-400" />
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
                                className="flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 self-start bg-slate-800 text-slate-200 rounded-xl hover:bg-slate-700 transition-colors text-sm font-medium disabled:opacity-50"
                            >
                                {filesLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                                View documents
                            </button>
                            <span className="text-xs text-slate-500">Opening the documents is recorded in the audit log.</span>
                        </div>
                    )}
                    {filesError && <p className="mt-2 text-sm text-red-400">{filesError}</p>}
                </div>

                {sub.user_message && sub.status !== 'needs_review' && (
                    <p className="text-sm text-slate-400">
                        <span className="text-slate-500">Message to the user:</span> {sub.user_message}
                    </p>
                )}

                <div className="pt-4 border-t border-slate-800 flex items-center gap-3 flex-wrap">
                    <span className="text-xs text-slate-600">
                        Submitted {sub.created_at ? new Date(sub.created_at).toLocaleString() : '—'}
                        {sub.decided_at && ` • Decided ${new Date(sub.decided_at).toLocaleString()}`}
                        {decidedLabel && ` • ${decidedLabel}`}
                    </span>
                    {canDecide && (
                        <div className="w-full sm:w-auto sm:ml-auto flex items-center gap-3 flex-wrap">
                            {needsExpiryInput && (
                                <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
                                    <label htmlFor={expiryInputId} className="text-xs text-slate-400">
                                        ID expiry date <span className="text-red-400">*</span>
                                    </label>
                                    <input
                                        id={expiryInputId}
                                        type="date"
                                        required
                                        min={today}
                                        value={idExpiresOn}
                                        onChange={(e) => setIdExpiresOn(e.target.value)}
                                        className="flex-1 sm:flex-none min-w-0 px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-base sm:text-sm text-slate-200"
                                    />
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={() => onApprove?.(sub, needsExpiryInput ? { idExpiresOn } : undefined)}
                                disabled={busy || !expiryValid}
                                title={expiryValid ? undefined : 'Enter the expiry date printed on the ID (today or later) to approve'}
                                className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 transition-colors font-medium text-sm disabled:opacity-50"
                            >
                                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                                Approve
                            </button>
                            <button
                                type="button"
                                onClick={() => onReject?.(sub)}
                                disabled={busy}
                                className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-red-600/80 text-white rounded-xl hover:bg-red-500 transition-colors font-medium text-sm disabled:opacity-50"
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
