import { useId } from 'react'
import { ArrowDownAZ, ArrowUpZA, Filter, Search } from 'lucide-react'
import Select from '../common/Select'

const EMPTY_FILTERS = {
    education: '',
    skill: '',
    location: '',
    dateFrom: '',
    dateTo: '',
    verificationStatus: 'all',
    role: 'all',
}

const EDUCATION_OPTIONS = [
    { value: '', label: 'All Levels' },
    { value: 'Elementary Graduate', label: 'Elementary Graduate' },
    { value: 'High School Graduate', label: 'High School Graduate' },
    { value: 'Senior High School Graduate', label: 'Senior High School Graduate' },
    { value: 'Vocational/Technical Graduate', label: 'Vocational/Technical' },
    { value: 'College Undergraduate', label: 'College Undergraduate' },
    { value: 'College Graduate', label: 'College Graduate' },
    { value: 'Masteral Degree', label: 'Masteral Degree' },
    { value: 'Doctoral Degree', label: 'Doctoral Degree' },
]

const SearchAndFilters = ({
    searchQuery,
    setSearchQuery,
    searchPlaceholder,
    showFilters,
    setShowFilters,
    filters,
    setFilters,
    filterType = 'employer',
    sortOrder = 'desc',
    setSortOrder,
    showRoleFilter = false,
    showVerificationFilter = true,
}) => {
    const activeFilterCount = Object.values(filters).filter(v => v && v !== 'all').length
    const sortLabel = sortOrder === 'asc' ? 'Oldest -> Latest' : 'Latest -> Oldest'
    const baseId = useId()
    const panelId = `${baseId}-filters`

    return (
        <div className="mb-6 space-y-4">
            <div className="flex flex-col gap-3 lg:flex-row">
                <div className="input-group flex-1">
                    <Search className="input-icon" aria-hidden="true" />
                    <input
                        type="search"
                        placeholder={searchPlaceholder}
                        aria-label={searchPlaceholder || 'Search'}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="input-field pl-10"
                    />
                </div>
                <div className="flex flex-wrap sm:flex-nowrap gap-3">
                    {setSortOrder && (
                        <button
                            type="button"
                            onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
                            className="btn-secondary flex-1 sm:flex-none"
                        >
                            {sortOrder === 'asc'
                                ? <ArrowDownAZ className="w-4 h-4" aria-hidden="true" />
                                : <ArrowUpZA className="w-4 h-4" aria-hidden="true" />
                            }
                            {sortLabel}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setShowFilters(!showFilters)}
                        aria-expanded={showFilters}
                        aria-controls={panelId}
                        className={`btn-secondary flex-1 sm:flex-none ${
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
            </div>

            {/* Advanced Filters Panel */}
            {showFilters && (
                <div id={panelId} className="bg-white border border-gray-200 rounded-xl shadow-xs p-3 sm:p-4 animate-fade-in">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {showVerificationFilter && (
                            <div>
                                <label htmlFor={`${baseId}-status`} className="label">Verification Status</label>
                                <Select
                                    id={`${baseId}-status`}
                                    value={filters.verificationStatus}
                                    onChange={(nextValue) => setFilters(prev => ({ ...prev, verificationStatus: nextValue }))}
                                    options={[
                                        { value: 'all', label: 'All Statuses', description: 'See every verification state in one list' },
                                        { value: 'pending', label: 'Pending', description: 'Focus on accounts waiting for review' },
                                        { value: 'approved', label: 'Approved', description: 'Show accounts already cleared by admins' },
                                        { value: 'rejected', label: 'Rejected', description: 'Review denied registrations and reasons' },
                                        { value: 'expired', label: 'Expired', description: 'Find users needing renewed verification' },
                                    ]}
                                />
                            </div>
                        )}

                        {showRoleFilter && (
                            <div>
                                <label htmlFor={`${baseId}-role`} className="label">Role</label>
                                <Select
                                    id={`${baseId}-role`}
                                    value={filters.role}
                                    onChange={(nextValue) => setFilters(prev => ({ ...prev, role: nextValue }))}
                                    options={[
                                        { value: 'all', label: 'All Roles', description: 'Search across employers and jobseekers' },
                                        { value: 'employer', label: 'Employer', description: 'Limit results to hiring organizations' },
                                        { value: 'jobseeker', label: 'Jobseeker', description: 'Focus on candidate registrations' },
                                    ]}
                                />
                            </div>
                        )}

                        {filterType === 'jobseeker' && (
                            <>
                                <div>
                                    <label htmlFor={`${baseId}-education`} className="label">Education Level</label>
                                    <Select
                                        id={`${baseId}-education`}
                                        value={filters.education}
                                        onChange={(nextValue) => setFilters(prev => ({ ...prev, education: nextValue }))}
                                        options={EDUCATION_OPTIONS}
                                        placeholder="All Levels"
                                    />
                                </div>

                                <div>
                                    <label htmlFor={`${baseId}-skill`} className="label">Skill</label>
                                    <input
                                        id={`${baseId}-skill`}
                                        type="text"
                                        value={filters.skill}
                                        onChange={(e) => setFilters(prev => ({ ...prev, skill: e.target.value }))}
                                        placeholder="e.g. Microsoft Excel"
                                        className="input-field"
                                    />
                                </div>
                            </>
                        )}

                        <div>
                            <label htmlFor={`${baseId}-location`} className="label">Location</label>
                            <input
                                id={`${baseId}-location`}
                                type="text"
                                value={filters.location}
                                onChange={(e) => setFilters(prev => ({ ...prev, location: e.target.value }))}
                                placeholder={filterType === 'employer' ? 'City, Province, or Address' : 'City or Province'}
                                className="input-field"
                            />
                        </div>

                        <div>
                            <label htmlFor={`${baseId}-from`} className="label">Registered From</label>
                            <input
                                id={`${baseId}-from`}
                                type="date"
                                value={filters.dateFrom}
                                onChange={(e) => setFilters(prev => ({ ...prev, dateFrom: e.target.value }))}
                                className="input-field"
                            />
                        </div>

                        <div>
                            <label htmlFor={`${baseId}-to`} className="label">Registered To</label>
                            <input
                                id={`${baseId}-to`}
                                type="date"
                                value={filters.dateTo}
                                onChange={(e) => setFilters(prev => ({ ...prev, dateTo: e.target.value }))}
                                className="input-field"
                            />
                        </div>

                        <div className="flex items-end">
                            <button
                                type="button"
                                onClick={() => setFilters(EMPTY_FILTERS)}
                                className="btn-secondary w-full"
                            >
                                Clear Filters
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

export { SearchAndFilters, EMPTY_FILTERS }
export default SearchAndFilters
