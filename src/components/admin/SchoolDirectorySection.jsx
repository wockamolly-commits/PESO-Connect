import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Plus, Search } from 'lucide-react'
import psgcData from '../../data/psgc.json'
import Select from '../common/Select'
import Modal from '../common/Modal'
import {
    adminAddSchool, adminLinkTypedSchool, adminListSchools, adminListUnlinkedSchoolNames, adminReviewSchool, getSchool,
} from '../../services/schoolService'

const PAGE_SIZE = 20
const SEARCH_DEBOUNCE_MS = 300
const MERGE_LIMIT = 10
const LOAD_FAILED = "We couldn't load schools. Please try again."
const ACTION_FAILED = "We couldn't complete that. Please try again."

const TABS = [
    { id: 'pending', label: 'Pending review' },
    { id: 'approved', label: 'Approved' },
    { id: 'rejected', label: 'Rejected' },
    // Not a school status: school names typed on profiles that are linked to no school.
    { id: 'unlinked', label: 'Unlinked names' },
]
const UNLINKED = 'unlinked'

const EMPTY_MESSAGES = {
    pending: 'No schools waiting for review.',
    approved: 'No approved schools match.',
    rejected: 'No rejected schools match.',
    unlinked: 'No unlinked school names.',
}

const LEVELS = [
    { value: 'basic', label: 'Basic education' },
    { value: 'tertiary', label: 'College / University' },
    { value: 'techvoc', label: 'Technical-vocational' },
]

const SOURCE_BADGES = {
    ai_verified: { label: 'AI-verified', className: 'badge-success' },
    user_submitted: { label: 'Submitted by jobseeker', className: 'badge-warning' },
    seed: { label: 'Official list', className: 'badge-info' },
    admin: { label: 'Added by admin', className: 'badge-neutral' },
}

const inputClass = 'input-field'
const labelClass = 'label'
const primaryButton = 'btn-primary btn-sm'
const quietButton = 'btn-secondary btn-sm'
const dangerButton = 'btn-danger-soft btn-sm'

const provinceNames = psgcData.provinces.map((p) => p.name).sort((a, b) => a.localeCompare(b))

function citiesFor(provinceName) {
    const province = psgcData.provinces.find((p) => p.name === provinceName)
    return province ? province.municipalities.map((m) => m.name).sort((a, b) => a.localeCompare(b)) : []
}

// Evidence is written by an automated checker and is untrusted: only plain
// http(s) URLs become links; every other value is rendered as text.
const isHttpUrl = (value) => typeof value === 'string' && /^https?:\/\//i.test(value.trim())

// Plain sentences for the codes the automatic checker writes. Unknown codes are shown as they are.
const REASON_TEXT = {
    verified: 'Verified by the automatic check.',
    different_institution: 'The official name found does not match what was typed (for example a campus or branch name is missing).',
    no_official_source: 'Not enough independent reputable sources mention this school in this city.',
    official_name_not_in_evidence: 'The sources do not show the official name exactly as the checker reported it.',
    acronym_not_in_evidence: 'The typed abbreviation does not appear in the sources.',
    province_not_in_evidence: 'The sources do not place this school in the right province.',
    city_not_in_evidence: 'The sources do not place this school in the right city.',
    location_missing: 'The submission has no usable city.',
    different_city_nearer: 'The sources link this school more closely to a different city.',
    official_name_generic: 'The official name found is too generic to identify one school.',
    official_name_not_school: 'The name found does not look like the name of a school.',
    official_name_length: 'The official name found has an unusable length.',
    typed_name_empty: 'The typed name has no usable words.',
    missing_submission: 'The submission is incomplete.',
    school_not_found: 'The sources do not show that this school exists.',
    not_in_city: 'The sources do not place this school in the submitted city.',
    low_confidence: 'The checker was not confident enough to verify this school.',
    malformed_judgement: 'The checker returned an unusable answer.',
    unparseable_judgement: 'The checker returned an unusable answer.',
    no_results: 'The web search found nothing about this school.',
    no_valid_evidence_url: 'The checker did not cite a usable source.',
    evidence_url_not_in_results: 'The source the checker cited was not among the search results.',
    unrecognised_location: 'The city is not one the checker could confirm for this submission.',
    missing_tavily_key: 'Automatic checking is not configured (no search key).',
    missing_cohere_key: 'Automatic checking is not configured (no AI key).',
    search_failed: 'The web search failed or timed out.',
    llm_failed: 'The AI check failed or timed out.',
    apply_failed: 'The check passed but saving the result failed.',
    apply_unchanged: 'The check passed but the school had already been handled.',
    merge_target_changed: 'The school it matched changed while it was being checked; please review.',
    merge_failed: 'A matching school was found but the merge could not be saved.',
    max_attempts: 'The automatic check has already run the maximum number of times.',
    duplicate_of_existing: 'Merged into an approved school with the same or nearly the same name.',
    ambiguous_duplicate: 'More than one approved school in this city has a similar name, so it needs a person to choose.',
    unexpected_error: 'The automatic check hit an unexpected error.',
}

export function reasonSentence(code) {
    if (typeof code !== 'string') return null
    if (REASON_TEXT[code]) return REASON_TEXT[code]
    if (/^search_http_\d+$/.test(code)) return 'The web search service returned an error.'
    if (/^llm_http_\d+$/.test(code)) return 'The AI service returned an error.'
    return null
}

const OUTCOME_LABELS = { approved: 'Approved', merged: 'Merged', pending: 'Sent to review' }

function readEvidence(evidence) {
    const e = evidence && typeof evidence === 'object' && !Array.isArray(evidence) ? evidence : {}
    const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
    const urls = [
        ...(typeof e.source_url === 'string' ? [e.source_url] : []),
        ...(Array.isArray(e.evidence_urls) ? e.evidence_urls.filter((u) => typeof u === 'string') : []),
    ].map((u) => u.trim()).filter(Boolean)
    return {
        urls,
        officialName: text(e.official_name),
        reason: text(e.reason),
        outcome: text(e.outcome),
        submittedName: text(e.submitted_name),
        history: Array.isArray(e.history)
            ? e.history.filter((h) => h && typeof h === 'object' && !Array.isArray(h)).map((h) => ({
                at: text(h.at),
                outcome: text(h.outcome),
                reason: text(h.reason),
                officialName: text(h.official_name),
                matchedId: text(h.matched_school_id),
                match: text(h.match),
            }))
            : [],
        confidence: typeof e.confidence === 'number' ? e.confidence : null,
        confidenceText: ['high', 'medium', 'low'].includes(e.confidence) ? e.confidence : null,
    }
}

function profilesLabel(count) {
    const n = Number(count) || 0
    return `${n} jobseeker ${n === 1 ? 'profile' : 'profiles'}`
}

const draftFrom = (school) => ({
    name: school.name || '',
    province: school.province || '',
    city: school.city || '',
    level: school.level || '',
})

function SourceBadge({ source }) {
    const badge = SOURCE_BADGES[source]
    if (!badge) return null
    return <span className={`badge ${badge.className}`}>{badge.label}</span>
}

function LocationFields({ idPrefix, draft, onChange, disabled }) {
    // Keep a stored value that is not in the PSGC list selectable so an edit
    // never silently changes it.
    const provinces = provinceNames.includes(draft.province) || !draft.province ? provinceNames : [draft.province, ...provinceNames]
    const known = citiesFor(draft.province)
    const cities = known.includes(draft.city) || !draft.city ? known : [draft.city, ...known]
    return (
        <>
            <div>
                <label htmlFor={`${idPrefix}-name`} className={labelClass}>School name</label>
                <input
                    id={`${idPrefix}-name`}
                    type="text"
                    value={draft.name}
                    maxLength={200}
                    disabled={disabled}
                    onChange={(e) => onChange({ name: e.target.value })}
                    className={inputClass}
                />
            </div>
            <div>
                <label htmlFor={`${idPrefix}-province`} className={labelClass}>Province</label>
                <Select
                    id={`${idPrefix}-province`}
                    value={draft.province}
                    disabled={disabled}
                    onChange={(value) => onChange({ province: value, city: '' })}
                    options={provinces.map((p) => ({ value: p, label: p }))}
                    placeholder="Select province"
                />
            </div>
            <div>
                <label htmlFor={`${idPrefix}-city`} className={labelClass}>City / municipality</label>
                <Select
                    id={`${idPrefix}-city`}
                    value={draft.city}
                    disabled={disabled || !draft.province}
                    ariaDescribedBy={draft.province && !draft.city ? `${idPrefix}-city-hint` : undefined}
                    onChange={(value) => onChange({ city: value })}
                    options={cities.map((c) => ({ value: c, label: c }))}
                    placeholder="Select city / municipality"
                />
                {draft.province && !draft.city && (
                    <p id={`${idPrefix}-city-hint`} className="field-hint text-amber-800">Choose a city for this province.</p>
                )}
            </div>
            <div>
                <label htmlFor={`${idPrefix}-level`} className={labelClass}>Level</label>
                <Select
                    id={`${idPrefix}-level`}
                    value={draft.level}
                    disabled={disabled}
                    onChange={(value) => onChange({ level: value })}
                    options={[{ value: '', label: 'Not specified' }, ...LEVELS]}
                    placeholder="Not specified"
                />
            </div>
        </>
    )
}

function ConfirmDialog({ title, children, confirmLabel, danger, busy, onConfirm, onCancel }) {
    return (
        <Modal
            open
            onClose={onCancel}
            title={title}
            size="md"
            dismissible={!busy}
            footer={(
                <>
                    <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
                    <button
                        type="button"
                        className={danger ? 'btn-danger' : 'btn-primary'}
                        disabled={busy}
                        aria-busy={busy}
                        onClick={onConfirm}
                    >
                        {confirmLabel}
                    </button>
                </>
            )}
        >
            <div className="text-sm leading-6 text-gray-700">{children}</div>
        </Modal>
    )
}

// Search-and-choose for one approved school. Used to pick a merge target (excludeId is the
// school being merged) and the school a typed name is linked to (initialSearch is that name).
function ApprovedSchoolPicker({ pickerKey, excludeId = null, initialSearch = '', actionLabel, disabled, onContinue, onCancel }) {
    const [search, setSearch] = useState(initialSearch)
    const [results, setResults] = useState([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(null)
    const [selectedId, setSelectedId] = useState(null)
    const [capped, setCapped] = useState(false)
    const requestRef = useRef(0)

    useEffect(() => {
        const requestId = ++requestRef.current
        const timer = setTimeout(async () => {
            setLoading(true)
            setError(null)
            try {
                const rows = await adminListSchools({ status: 'approved', search: search.trim(), limit: MERGE_LIMIT, offset: 0 })
                if (requestRef.current !== requestId) return
                setCapped(rows.length >= MERGE_LIMIT)
                setResults(rows.filter((r) => r.id !== excludeId))
            } catch (err) {
                if (requestRef.current !== requestId) return
                setError(err?.userFacing ? err.message : LOAD_FAILED)
            } finally {
                if (requestRef.current === requestId) setLoading(false)
            }
        }, search && search !== initialSearch ? SEARCH_DEBOUNCE_MS : 0)
        return () => clearTimeout(timer)
    }, [search, excludeId, initialSearch])

    const selected = results.find((r) => r.id === selectedId) || null
    const searchId = `merge-search-${pickerKey}`

    return (
        <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 sm:p-4">
            <label htmlFor={searchId} className={labelClass}>Search approved schools</label>
            <input
                id={searchId}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Type part of the school name or city"
                className={inputClass}
            />
            <div className="mt-3 min-h-[2rem]" aria-live="polite">
                {loading && <p className="text-sm text-gray-600">Searching...</p>}
                {error && <p role="alert" className="text-sm font-medium text-danger-700">{error}</p>}
                {!loading && !error && results.length === 0 && (
                    <p className="text-sm text-gray-600">No approved schools match.</p>
                )}
                {!error && capped && (
                    <p className="text-xs text-gray-600">Showing the first {MERGE_LIMIT}. Refine your search to see more.</p>
                )}
                {!error && results.length > 0 && (
                    <ul className="space-y-1" role="radiogroup" aria-label="Approved schools">
                        {results.map((r) => (
                            <li key={r.id}>
                                <label className="choice rounded-lg px-2 hover:bg-white">
                                    <input
                                        type="radio"
                                        name={`merge-target-${pickerKey}`}
                                        checked={selectedId === r.id}
                                        onChange={() => setSelectedId(r.id)}
                                        className="radio"
                                    />
                                    <span className="min-w-0 break-words text-sm text-gray-900">
                                        {r.name}
                                        <span className="block text-xs text-gray-600">{r.city}, {r.province}</span>
                                    </span>
                                </label>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={primaryButton} disabled={disabled || !selected} onClick={() => onContinue(selected)}>
                    {actionLabel}
                </button>
                <button type="button" className={quietButton} disabled={disabled} onClick={onCancel}>Cancel</button>
            </div>
        </div>
    )
}

function SchoolRow({ school, tab, busy, error, onAction }) {
    const evidence = useMemo(() => readEvidence(school.evidence), [school.evidence])
    const [draft, setDraft] = useState(null)
    const [merging, setMerging] = useState(false)
    const [matchedNames, setMatchedNames] = useState({})
    const matchedKey = [...new Set(evidence.history.map((h) => h.matchedId).filter(Boolean))].slice(0, 3).join(',')
    useEffect(() => {
        let cancelled = false
        matchedKey.split(',').filter(Boolean).forEach(async (id) => {
            try {
                const found = await getSchool(id)
                if (!cancelled && found?.name) setMatchedNames((m) => ({ ...m, [id]: found.name }))
            } catch {
                // the history still reads fine without the name
            }
        })
        return () => { cancelled = true }
    }, [matchedKey])
    const editable = tab !== 'rejected'
    const locationIncomplete = Boolean(draft) && (!draft.province || !draft.city)
    const levelLabel = LEVELS.find((l) => l.value === school.level)?.label
    const suggestion = evidence.officialName && evidence.officialName !== (draft?.name ?? school.name)
        ? evidence.officialName
        : null
    const idPrefix = `school-${school.id}`

    const patch = (changes) => setDraft((prev) => ({ ...(prev || draftFrom(school)), ...changes }))
    const draftFields = draft && {
        name: draft.name.trim() || null,
        province: draft.province || null,
        city: draft.city || null,
        level: draft.level || null,
    }

    return (
        <li className="rounded-2xl border border-gray-200 bg-white shadow-card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <h3 className="text-base font-semibold text-gray-900 break-words">{school.name}</h3>
                    <p className="text-sm text-gray-600 break-words">
                        {school.city}, {school.province}{levelLabel ? ` · ${levelLabel}` : ''}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <SourceBadge source={school.source} />
                    <span className="text-xs text-gray-600">{profilesLabel(school.linked_profiles)} linked</span>
                </div>
            </div>

            {(evidence.reason || evidence.officialName || evidence.urls.length > 0 || evidence.submittedName || evidence.history.length > 0) && (
                <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700 space-y-1 break-words">
                    {evidence.submittedName && evidence.submittedName !== school.name && (
                        <p>
                            <span className="text-gray-600">Originally submitted as: </span>{evidence.submittedName}
                        </p>
                    )}
                    {evidence.officialName && (
                        <p>
                            <span className="text-gray-600">Checker suggests: </span>{evidence.officialName}
                            {evidence.confidenceText && (
                                <span className="text-gray-600"> ({evidence.confidenceText} confidence)</span>
                            )}
                            {evidence.confidence !== null && (
                                <span className="text-gray-600"> ({Math.round(evidence.confidence * 100)}% confidence)</span>
                            )}
                        </p>
                    )}
                    {evidence.reason && (
                        reasonSentence(evidence.reason)
                            ? (
                                <p>
                                    {reasonSentence(evidence.reason)}{' '}
                                    <span className="text-xs text-gray-600">({evidence.reason})</span>
                                </p>
                            )
                            : <p>{evidence.reason}</p>
                    )}
                    {evidence.urls.length > 0 && (
                        <ul className="space-y-0.5">
                            {evidence.urls.map((url, i) => (
                                <li key={`${i}-${url}`} className="break-all">
                                    {isHttpUrl(url)
                                        ? <a href={url.trim()} target="_blank" rel="noopener noreferrer" className="link">{url}</a>
                                        : <span>{url}</span>}
                                </li>
                            ))}
                        </ul>
                    )}
                    {evidence.history.length > 0 && (
                        <details className="pt-1">
                            <summary className="cursor-pointer text-xs font-medium text-gray-700 rounded-sm">Check history ({evidence.history.length})</summary>
                            <ol className="mt-1 space-y-1 text-xs text-gray-600">
                                {evidence.history.map((h, i) => (
                                    <li key={`${i}-${h.at}`}>
                                        <span className="text-gray-600">{h.at ? h.at.slice(0, 10) : 'Unknown date'}</span>
                                        {' - '}{OUTCOME_LABELS[h.outcome] || h.outcome || 'Checked'}
                                        {h.outcome === 'merged' && matchedNames[h.matchedId]
                                            ? ` into ${matchedNames[h.matchedId]}`
                                            : h.officialName ? ` as ${h.officialName}` : ''}
                                        {h.reason ? `: ${reasonSentence(h.reason) || h.reason}` : ''}
                                        {h.match === 'acronym' ? ' (matched by acronym)' : ''}
                                    </li>
                                ))}
                            </ol>
                        </details>
                    )}
                </div>
            )}

            {draft && (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <LocationFields idPrefix={idPrefix} draft={draft} onChange={patch} disabled={busy} />
                </div>
            )}

            {error && <p role="alert" className="mt-3 text-sm font-medium text-danger-700">{error}</p>}

            {editable && (
                <div className="mt-4 flex flex-wrap gap-2">
                    {suggestion && (
                        <button type="button" className={quietButton} disabled={busy} onClick={() => patch({ name: suggestion })}>
                            Use suggested name
                        </button>
                    )}
                    {tab === 'pending' && (
                        <button
                            type="button"
                            className={primaryButton}
                            disabled={busy || locationIncomplete}
                            onClick={() => onAction(school, { action: 'approve', ...(draftFields || {}) })}
                        >
                            Approve
                        </button>
                    )}
                    {draft ? (
                        <>
                            {tab === 'approved' && (
                                <button
                                    type="button"
                                    className={primaryButton}
                                    disabled={busy || locationIncomplete}
                                    onClick={() => onAction(school, { action: 'update', ...draftFields })}
                                >
                                    Save changes
                                </button>
                            )}
                            <button type="button" className={quietButton} disabled={busy} onClick={() => setDraft(null)}>
                                Discard edits
                            </button>
                        </>
                    ) : (
                        <button type="button" className={quietButton} disabled={busy} onClick={() => setDraft(draftFrom(school))}>
                            Edit details
                        </button>
                    )}
                    <button type="button" className={quietButton} disabled={busy} onClick={() => setMerging((m) => !m)}>
                        Merge
                    </button>
                    <button type="button" className={dangerButton} disabled={busy} onClick={() => onAction(school, { action: 'reject' }, true)}>
                        Reject
                    </button>
                </div>
            )}

            {editable && merging && (
                <ApprovedSchoolPicker
                    pickerKey={school.id}
                    excludeId={school.id}
                    actionLabel="Merge into selected school"
                    disabled={busy}
                    onCancel={() => setMerging(false)}
                    onContinue={(target) => onAction(school, { action: 'merge', mergeInto: target.id }, true, target)}
                />
            )}
        </li>
    )
}

const typedKey = (typedName) => `typed:${typedName}`

function UnlinkedNamesTable({ rows, busy, errors, linkingName, onToggleLink, onChoose }) {
    return (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-card">
            <table className="w-full min-w-[480px] text-sm">
                <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-gray-600 bg-gray-50 border-b border-gray-200">
                        <th scope="col" className="px-4 py-3 font-semibold">Typed name</th>
                        <th scope="col" className="px-4 py-3 font-semibold text-right">Profiles</th>
                        <th scope="col" className="px-4 py-3 font-semibold text-right">Profiles with hires</th>
                        <th scope="col" className="px-4 py-3 font-semibold text-right">Action</th>
                    </tr>
                </thead>
                {rows.map((row, index) => {
                    const open = linkingName === row.typed_name
                    const error = errors[typedKey(row.typed_name)]
                    return (
                        <tbody key={row.typed_name} className="border-b border-gray-200 last:border-b-0 hover:bg-gray-50/60">
                            <tr>
                                <td className="px-4 py-3 text-gray-900 break-words">{row.typed_name}</td>
                                <td className="px-4 py-3 text-gray-700 text-right tabular-nums">{row.profiles}</td>
                                <td className="px-4 py-3 text-gray-700 text-right tabular-nums">{row.hired_profiles}</td>
                                <td className="px-4 py-3 text-right">
                                    <button
                                        type="button"
                                        className={quietButton}
                                        disabled={busy}
                                        aria-expanded={open}
                                        onClick={() => onToggleLink(row.typed_name)}
                                    >
                                        Link to school…
                                    </button>
                                </td>
                            </tr>
                            {(open || error) && (
                                <tr>
                                    <td colSpan={4} className="px-4 pb-4">
                                        {error && <p role="alert" className="text-sm font-medium text-danger-700">{error}</p>}
                                        {open && (
                                            <ApprovedSchoolPicker
                                                pickerKey={`typed-${index}`}
                                                initialSearch={row.typed_name}
                                                actionLabel="Link to selected school"
                                                disabled={busy}
                                                onCancel={() => onToggleLink(row.typed_name)}
                                                onContinue={(target) => onChoose(row, target)}
                                            />
                                        )}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    )
                })}
            </table>
        </div>
    )
}

function AddSchoolForm({ onAdded, onClose }) {
    const [draft, setDraft] = useState({ name: '', province: '', city: '', level: '' })
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState(null)
    const ready = draft.name.trim() && draft.province && draft.city

    const submit = async (event) => {
        event.preventDefault()
        if (!ready || busy) return
        setBusy(true)
        setError(null)
        try {
            await adminAddSchool({
                name: draft.name.trim(),
                province: draft.province,
                city: draft.city,
                level: draft.level || null,
            })
            toast.success('School added to the directory.')
            onAdded()
        } catch (err) {
            setError(err?.userFacing ? err.message : ACTION_FAILED)
            setBusy(false)
        }
    }

    return (
        <form aria-label="Add school" onSubmit={submit} className="mb-6 rounded-2xl border border-gray-200 bg-white shadow-card p-4 sm:p-5">
            <h3 className="text-base font-semibold text-gray-900 mb-1">Add school</h3>
            <p className="text-sm text-gray-600 mb-4">The school is approved immediately and appears for jobseekers right away.</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <LocationFields idPrefix="add-school" draft={draft} onChange={(c) => setDraft((p) => ({ ...p, ...c }))} disabled={busy} />
            </div>
            {error && <p role="alert" className="mt-3 text-sm font-medium text-danger-700">{error}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
                <button type="submit" className={primaryButton} disabled={!ready || busy}>Add to directory</button>
                <button type="button" className={quietButton} disabled={busy} onClick={onClose}>Cancel</button>
            </div>
        </form>
    )
}

const SchoolDirectorySection = ({ onChanged, initialTab = 'pending' }) => {
    const [tab, setTab] = useState(() => (TABS.some((t) => t.id === initialTab) ? initialTab : 'pending'))
    const [searchInput, setSearchInput] = useState('')
    const [search, setSearch] = useState('')
    const [page, setPage] = useState(0)
    const [rows, setRows] = useState([])
    const [total, setTotal] = useState(0)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState(null)
    const [busyId, setBusyId] = useState(null)
    const [rowErrors, setRowErrors] = useState({})
    const [confirm, setConfirm] = useState(null)
    const [showAdd, setShowAdd] = useState(false)
    const [linkingName, setLinkingName] = useState(null)
    const [linkNote, setLinkNote] = useState(null)
    const requestRef = useRef(0)
    const appliedSearchRef = useRef('')

    useEffect(() => {
        const timer = setTimeout(() => {
            const next = searchInput.trim()
            if (next === appliedSearchRef.current) return // unchanged: do not reset the page
            appliedSearchRef.current = next
            setSearch(next)
            setPage(0)
        }, SEARCH_DEBOUNCE_MS)
        return () => clearTimeout(timer)
    }, [searchInput])

    const load = useCallback(async () => {
        const requestId = ++requestRef.current
        setLoading(true)
        setLoadError(null)
        try {
            const data = tab === UNLINKED
                ? await adminListUnlinkedSchoolNames({ search, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
                : await adminListSchools({ status: tab, search, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
            if (requestRef.current !== requestId) return
            if (data.length === 0 && page > 0) {
                // The last row of this page was just handled: step back instead of showing an empty page.
                setPage(page - 1)
                return
            }
            setRows(data)
            setTotal(data[0]?.total_count != null ? Number(data[0].total_count) : data.length)
        } catch (err) {
            if (requestRef.current !== requestId) return
            setRows([])
            setLoadError(err?.userFacing ? err.message : LOAD_FAILED)
        } finally {
            if (requestRef.current === requestId) setLoading(false)
        }
    }, [tab, search, page])

    useEffect(() => { load() }, [load])

    const runAction = async (school, { action, ...fields }, target) => {
        setBusyId(school.id)
        setRowErrors((prev) => ({ ...prev, [school.id]: null }))
        try {
            await adminReviewSchool({ schoolId: school.id, action, ...fields })
            const verb = { approve: 'approved', update: 'updated', merge: `merged into ${target?.name ?? 'the selected school'}`, reject: 'rejected' }[action]
            toast.success(`${school.name} ${verb}.`)
            setConfirm(null)
            await load()
            onChanged?.()
        } catch (err) {
            setConfirm(null)
            setRowErrors((prev) => ({ ...prev, [school.id]: err?.userFacing ? err.message : ACTION_FAILED }))
        } finally {
            setBusyId(null)
        }
    }

    // Link every profile typed exactly as row.typed_name to the chosen approved school.
    const runLink = async (row, target) => {
        const key = typedKey(row.typed_name)
        setBusyId(key)
        setRowErrors((prev) => ({ ...prev, [key]: null }))
        setLinkNote(null)
        try {
            const linked = await adminLinkTypedSchool({ typedName: row.typed_name, schoolId: target.id })
            const note = `Linked ${profilesLabel(linked)} to ${target.name}.`
            toast.success(note)
            setLinkNote(note)
            setConfirm(null)
            setLinkingName(null)
            await load()
            onChanged?.()
        } catch (err) {
            setConfirm(null)
            setRowErrors((prev) => ({ ...prev, [key]: err?.userFacing ? err.message : ACTION_FAILED }))
        } finally {
            setBusyId(null)
        }
    }

    const handleAction = (school, request, needsConfirm = false, target = null) => {
        if (needsConfirm) {
            setConfirm({ school, request, target })
            return
        }
        runAction(school, request, target)
    }

    const switchTab = (id) => {
        if (id === tab) return
        setRows([])
        setTotal(0)
        setLoading(true)
        setTab(id)
        setPage(0)
        setLinkingName(null)
        setLinkNote(null)
        setRowErrors({})
    }
    const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
    const busy = busyId !== null

    return (
        <div className="animate-fade-in">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-xl font-bold text-gray-900 mb-1">School Directory</h2>
                    <p className="text-gray-600 text-sm">Review schools jobseekers submitted and keep the directory accurate.</p>
                </div>
                <button type="button" className={primaryButton} onClick={() => setShowAdd((s) => !s)} aria-expanded={showAdd}>
                    <Plus className="w-4 h-4" aria-hidden="true" />Add school
                </button>
            </div>

            {showAdd && (
                <AddSchoolForm
                    onClose={() => setShowAdd(false)}
                    onAdded={() => { setShowAdd(false); load(); onChanged?.() }}
                />
            )}

            <div className="mb-4 max-w-full">
            <div role="tablist" aria-label="School status" className="tab-list">
                {TABS.map((t) => (
                    <button
                        key={t.id}
                        role="tab"
                        type="button"
                        aria-selected={tab === t.id}
                        onClick={() => switchTab(t.id)}
                        className="tab flex-shrink-0"
                    >
                        {t.label}
                    </button>
                ))}
            </div>
            </div>

            <div className="input-group mb-6">
                <Search className="input-icon" aria-hidden="true" />
                <input
                    type="search"
                    aria-label={tab === UNLINKED ? 'Search typed names' : 'Search schools'}
                    placeholder={tab === UNLINKED ? 'Search typed school names...' : 'Search by school name, city or province...'}
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="input-field pl-10"
                />
            </div>

            {tab === UNLINKED && (
                <div className="mb-4 text-sm text-gray-700 space-y-1">
                    <p>School names jobseekers typed before the school list existed. Link each to the matching school so their hires count under it.</p>
                    <p className="text-gray-600">School not in the list? Add it first with Add school.</p>
                </div>
            )}

            {tab === UNLINKED && linkNote && (
                <p role="status" className="mb-4 alert-success">{linkNote}</p>
            )}

            <div aria-live="polite">
                {loading && rows.length === 0 && !loadError && (
                    <div className="flex items-center gap-2 py-12 justify-center text-gray-600 text-sm">
                        <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> Loading schools...
                    </div>
                )}
                {loadError && (
                    <div role="alert" className="alert-error flex-col sm:flex-row sm:items-center justify-between">
                        <span>{loadError}</span>
                        <button type="button" className={quietButton} onClick={load}>Try again</button>
                    </div>
                )}
                {!loading && !loadError && rows.length === 0 && (
                    <p className="py-12 text-center text-gray-600 text-sm">{tab === 'pending' && search ? 'No pending schools match.' : EMPTY_MESSAGES[tab]}</p>
                )}
            </div>

            {tab === UNLINKED && rows.length > 0 && (
                <UnlinkedNamesTable
                    rows={rows}
                    busy={busy}
                    errors={rowErrors}
                    linkingName={linkingName}
                    onToggleLink={(name) => setLinkingName((current) => (current === name ? null : name))}
                    onChoose={(row, target) => setConfirm({ link: { row, target } })}
                />
            )}

            {tab !== UNLINKED && rows.length > 0 && (
                <ul className="space-y-4">
                    {rows.map((school) => (
                        <SchoolRow
                            key={school.id}
                            school={school}
                            tab={tab}
                            busy={busy}
                            error={rowErrors[school.id]}
                            onAction={handleAction}
                        />
                    ))}
                </ul>
            )}

            {total > PAGE_SIZE && (
                <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-gray-600">
                    <span>Page {page + 1} of {pageCount} ({total} {tab === UNLINKED ? 'names' : 'schools'})</span>
                    <div className="flex gap-2 [&>button]:flex-1 sm:[&>button]:flex-none">
                        <button type="button" className={quietButton} disabled={page === 0 || loading} onClick={() => setPage((p) => p - 1)}>Previous</button>
                        <button type="button" className={quietButton} disabled={page + 1 >= pageCount || loading} onClick={() => setPage((p) => p + 1)}>Next</button>
                    </div>
                </div>
            )}

            {confirm?.link && (
                <ConfirmDialog
                    title="Link these profiles?"
                    confirmLabel="Link profiles"
                    busy={busy}
                    onCancel={() => setConfirm(null)}
                    onConfirm={() => runLink(confirm.link.row, confirm.link.target)}
                >
                    <p>
                        Link {profilesLabel(confirm.link.row.profiles)} typed as “{confirm.link.row.typed_name}” to “{confirm.link.target.name}” ({confirm.link.target.city}, {confirm.link.target.province})?
                        {' '}Their school name will be changed to the official name. This does not ask them to re-verify.
                    </p>
                </ConfirmDialog>
            )}

            {confirm?.request?.action === 'reject' && (
                <ConfirmDialog
                    title="Reject this school?"
                    confirmLabel="Reject school"
                    danger
                    busy={busy}
                    onCancel={() => setConfirm(null)}
                    onConfirm={() => runAction(confirm.school, confirm.request)}
                >
                    <p>
                        {confirm.school.name} will be rejected and removed from the school list. The {profilesLabel(confirm.school.linked_profiles)} linked
                        to it keep the school name they typed but are no longer linked to a school.
                    </p>
                </ConfirmDialog>
            )}

            {confirm?.request?.action === 'merge' && (
                <ConfirmDialog
                    title="Merge these schools?"
                    confirmLabel="Merge schools"
                    danger
                    busy={busy}
                    onCancel={() => setConfirm(null)}
                    onConfirm={() => runAction(confirm.school, confirm.request, confirm.target)}
                >
                    <p>
                        {profilesLabel(confirm.school.linked_profiles)} will be moved from {confirm.school.name} to {confirm.target?.name}, and
                        their school name will change to {confirm.target?.name}. {confirm.school.name} will then be rejected and cannot be
                        approved again.
                    </p>
                </ConfirmDialog>
            )}
        </div>
    )
}

export { SchoolDirectorySection }
export default SchoolDirectorySection
