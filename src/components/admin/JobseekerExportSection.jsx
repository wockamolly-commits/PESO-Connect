import { useState, useMemo, useId } from 'react'
import { Download, Search, Filter, X, AlertTriangle, FileText, Info } from 'lucide-react'
import {
    generateCsv,
    downloadCsv,
    buildExportFilename,
} from '../../utils/jobseekerCsvExport'
import { supabase } from '../../config/supabase'
import Select from '../common/Select'

// Switch to the server-side edge function above this row count to avoid
// serialising a very large dataset in the browser.
const LARGE_EXPORT_THRESHOLD = 5000

const EDUCATION_OPTIONS = [
    'Elementary Graduate',
    'High School Graduate',
    'Senior High School Graduate',
    'Vocational/Technical Graduate',
    'College Undergraduate',
    'College Graduate',
    'Masteral Degree',
    'Doctoral Degree',
]

const VERIFICATION_OPTIONS = [
    { value: 'all',      label: 'All Statuses' },
    { value: 'pending',  label: 'Pending' },
    { value: 'verified', label: 'Verified' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'expired',  label: 'Expired' },
]

const EMPTY_EXPORT_FILTERS = {
    keyword:            '',
    location:           '',
    education:          '',
    verificationStatus: 'all',
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

const textIncludes = (field, query) =>
    (field || '').toLowerCase().includes(query)

const matchesKeyword = (jobseeker, query) => {
    if (!query) return true
    const q = query.toLowerCase()

    const buildDisplayName = (js) => {
        const parts = [js.first_name, js.middle_name, js.surname]
            .map(v => (typeof v === 'string' ? v.trim() : ''))
            .filter(Boolean)
            .join(' ')
        return parts || js.display_name || js.full_name || js.name || ''
    }

    if (textIncludes(buildDisplayName(jobseeker), q)) return true
    if (textIncludes(jobseeker.email, q)) return true

    const skills = [
        ...(Array.isArray(jobseeker.predefined_skills) ? jobseeker.predefined_skills : []),
        ...(Array.isArray(jobseeker.skills) ? jobseeker.skills : []),
    ]
    if (skills.some(s => textIncludes(s, q))) return true

    if (textIncludes(jobseeker.course_or_field, q)) return true

    if (Array.isArray(jobseeker.preferred_occupations)) {
        if (jobseeker.preferred_occupations.some(o => textIncludes(o, q))) return true
    }

    return false
}

const matchesLocation = (jobseeker, location) => {
    if (!location) return true
    const loc = location.toLowerCase()
    return (
        textIncludes(jobseeker.city, loc) ||
        textIncludes(jobseeker.province, loc) ||
        textIncludes(jobseeker.barangay, loc)
    )
}

const matchesEducation = (jobseeker, education) => {
    if (!education) return true
    return jobseeker.highest_education === education
}

const matchesVerification = (jobseeker, status) => {
    if (!status || status === 'all') return true
    const actual = jobseeker.jobseeker_status || (jobseeker.is_verified ? 'verified' : 'pending')
    return actual === status
}

const applyExportFilters = (jobseekers, filters) =>
    jobseekers.filter(
        js =>
            matchesKeyword(js, filters.keyword) &&
            matchesLocation(js, filters.location) &&
            matchesEducation(js, filters.education) &&
            matchesVerification(js, filters.verificationStatus)
    )

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const EDUCATION_SELECT_OPTIONS = [
    { value: '', label: 'All Levels' },
    ...EDUCATION_OPTIONS.map(opt => ({ value: opt, label: opt })),
]

const FilterInput = ({ id, label, placeholder, value, onChange, icon: Icon }) => (
    <div>
        <label htmlFor={id} className="label">{label}</label>
        <div className="input-group">
            {Icon && <Icon className="input-icon" aria-hidden="true" />}
            <input
                id={id}
                type="text"
                value={value}
                onChange={e => onChange(e.target.value)}
                placeholder={placeholder}
                className={`input-field ${Icon ? 'pl-10' : ''}`}
            />
        </div>
    </div>
)

const JobseekerExportSection = ({ jobseekers = [], adminId }) => {
    const [filters, setFilters] = useState(EMPTY_EXPORT_FILTERS)
    const [showFilters, setShowFilters] = useState(false)
    const [exporting, setExporting] = useState(false)
    const baseId = useId()

    const update = (key, value) => setFilters(prev => ({ ...prev, [key]: value }))

    const filtered = useMemo(
        () => applyExportFilters(jobseekers, filters),
        [jobseekers, filters]
    )

    const activeFilterCount = Object.entries(filters).filter(
        ([k, v]) => k !== 'verificationStatus' ? !!v : v !== 'all'
    ).length

    const handleClearFilters = () => setFilters(EMPTY_EXPORT_FILTERS)

    // Whitelist + clamp so a tampered filters object cannot write huge
    // blobs into admin_export_logs.filter_state. The DB trigger
    // trg_admin_export_logs_sanitize_filter_state provides the server-side
    // backstop; this keeps the payload small on the wire.
    const sanitizeFilterStateForAudit = (state) => {
        const clamp = (v, max = 200) =>
            typeof v === 'string' ? v.slice(0, max) : ''
        return {
            keyword: clamp(state?.keyword),
            location: clamp(state?.location),
            education: clamp(state?.education, 100),
            verificationStatus: clamp(state?.verificationStatus, 40) || 'all',
        }
    }

    const writeAuditLog = (rowCount) => {
        if (!adminId) return
        supabase.from('admin_export_logs').insert({
            admin_id: adminId,
            filter_state: sanitizeFilterStateForAudit(filters),
            row_count: rowCount,
        }).then(({ error }) => {
            if (error) console.warn('[export] audit log failed:', error.message)
        })
    }

    // Audit logging for large exports happens inside the edge function
    // (see supabase/functions/export-jobseekers-csv/index.ts) using its
    // service-role client + sanitized filters. Do NOT add a duplicate
    // writeAuditLog call here — the server record is the source of truth
    // for row_count (it reflects the actually-streamed rows).
    const handleExportLarge = async () => {
        const { data: { session } } = await supabase.auth.getSession()
        if (!session) throw new Error('Not authenticated')

        const res = await supabase.functions.invoke('export-jobseekers-csv', {
            body: { filter_state: filters },
            headers: { Authorization: `Bearer ${session.access_token}` },
        })
        if (res.error) throw res.error

        const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' })
        const filename = buildExportFilename({ keyword: filters.keyword, location: filters.location })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
    }

    const handleExport = async () => {
        if (filtered.length === 0) return
        setExporting(true)
        try {
            if (filtered.length > LARGE_EXPORT_THRESHOLD) {
                await handleExportLarge()
            } else {
                const csv = generateCsv(filtered)
                const filename = buildExportFilename({
                    keyword: filters.keyword,
                    location: filters.location,
                })
                downloadCsv(csv, filename)
                writeAuditLog(filtered.length)
            }
        } catch (err) {
            console.error('[export] failed:', err)
        } finally {
            setExporting(false)
        }
    }

    return (
        <div className="animate-fade-in">
            {/* Section header */}
            <div className="mb-6">
                <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1">Jobseeker Export</h2>
                <p className="text-gray-600 text-sm">
                    Generate a CSV of filtered jobseeker records for walk-in employers.
                </p>
            </div>

            {/* Data disclaimer */}
            <div className="mb-6 alert-warning">
                <Info className="w-5 h-5 text-amber-700 flex-shrink-0" aria-hidden="true" />
                <p>
                    The exported file contains personal data. Handle it in accordance with the
                    organization&apos;s data privacy policy and share only with authorized recipients.
                    Highly sensitive fields such as date of birth, full address, and government IDs
                    are excluded.
                </p>
            </div>

            {/* Search bar + filter toggle */}
            <div className="mb-4 space-y-4">
                <div className="flex flex-col gap-3 lg:flex-row">
                    <div className="input-group flex-1">
                        <Search className="input-icon" aria-hidden="true" />
                        <input
                            type="search"
                            aria-label="Search jobseekers"
                            placeholder="Search by name, skill, course, or occupation..."
                            value={filters.keyword}
                            onChange={e => update('keyword', e.target.value)}
                            className="input-field pl-10"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={() => setShowFilters(prev => !prev)}
                        aria-expanded={showFilters}
                        aria-controls={`${baseId}-filters`}
                        className={`btn-secondary ${
                            showFilters || activeFilterCount > 0
                                ? 'border-primary-300 bg-primary-50 text-primary-800 hover:bg-primary-50 hover:border-primary-400 hover:text-primary-900'
                                : ''
                        }`}
                    >
                        <Filter className="w-4 h-4" aria-hidden="true" />
                        Filters
                        {activeFilterCount > 0 && (
                            <span className="bg-primary-700 text-white text-xs tabular px-1.5 py-0.5 rounded-full">
                                {activeFilterCount}
                            </span>
                        )}
                    </button>
                </div>

                {/* Advanced filter panel */}
                {showFilters && (
                    <div id={`${baseId}-filters`} className="bg-white border border-gray-200 rounded-xl shadow-xs p-3 sm:p-4 animate-fade-in">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            <FilterInput
                                id={`${baseId}-location`}
                                label="Location"
                                placeholder="City or Province"
                                value={filters.location}
                                onChange={v => update('location', v)}
                            />

                            <div>
                                <label htmlFor={`${baseId}-education`} className="label">
                                    Education Level
                                </label>
                                <Select
                                    id={`${baseId}-education`}
                                    value={filters.education}
                                    onChange={v => update('education', v)}
                                    options={EDUCATION_SELECT_OPTIONS}
                                    placeholder="All Levels"
                                />
                            </div>

                            <div>
                                <label htmlFor={`${baseId}-status`} className="label">
                                    Verification Status
                                </label>
                                <Select
                                    id={`${baseId}-status`}
                                    value={filters.verificationStatus}
                                    onChange={v => update('verificationStatus', v)}
                                    options={VERIFICATION_OPTIONS}
                                />
                            </div>

                            <div className="flex items-end">
                                <button
                                    type="button"
                                    onClick={handleClearFilters}
                                    className="btn-secondary w-full"
                                >
                                    <X className="w-4 h-4" aria-hidden="true" />
                                    Clear Filters
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Result count + export button */}
            <div className="bg-white border border-gray-200 rounded-2xl shadow-card p-4 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 bg-primary-50 rounded-xl flex items-center justify-center flex-shrink-0">
                            <FileText className="w-5 h-5 text-primary-700" aria-hidden="true" />
                        </div>
                        <div>
                            <p className="text-gray-900 font-semibold text-base sm:text-lg tabular">
                                {filtered.length.toLocaleString()}{' '}
                                {filtered.length === 1 ? 'jobseeker' : 'jobseekers'} matched
                            </p>
                            <p className="text-gray-600 text-sm">
                                {jobseekers.length.toLocaleString()} total in database
                            </p>
                        </div>
                    </div>

                    <button
                        onClick={handleExport}
                        type="button"
                        disabled={filtered.length === 0 || exporting}
                        aria-busy={exporting}
                        className="btn-primary w-full sm:w-auto flex-shrink-0"
                    >
                        <Download className="w-4 h-4" aria-hidden="true" />
                        {exporting ? 'Generating...' : `Export ${filtered.length.toLocaleString()} to CSV`}
                    </button>
                </div>

                {/* Zero-result warning */}
                {filtered.length === 0 && (jobseekers.length > 0 || activeFilterCount > 0) && (
                    <div className="mt-4 alert-warning">
                        <AlertTriangle className="w-5 h-5 text-amber-700 flex-shrink-0" aria-hidden="true" />
                        <p>
                            No jobseekers match the current filters. Adjust or clear the filters to
                            include more records.
                        </p>
                    </div>
                )}
            </div>

            {/* Quick-pick occupation shortcuts */}
            <div className="mt-6">
                <p className="text-xs text-gray-600 mb-3 uppercase tracking-wide font-semibold">
                    Quick filters for common walk-in requests
                </p>
                <div className="flex flex-wrap gap-2">
                    {['IT', 'Virtual Assistant', 'Customer Service', 'Accounting', 'Nursing', 'Engineering'].map(tag => (
                        <button
                            key={tag}
                            type="button"
                            onClick={() => update('keyword', filters.keyword === tag ? '' : tag)}
                            aria-pressed={filters.keyword === tag}
                            className="chip"
                        >
                            {tag}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    )
}

export { JobseekerExportSection }
export default JobseekerExportSection
