import { Clock, CheckCircle, XCircle, Users, AlertTriangle, Loader2, LayoutGrid, Table2 } from 'lucide-react'
import { useState } from 'react'
import { StatusTabs } from './StatusTabs'
import { SearchAndFilters } from './SearchAndFilters'
import { JobseekerCard } from './JobseekerCard'
import { RoleUserTable } from './RoleUserTable'

const JobseekerVerificationSection = ({
    jobseekers,
    totalCount,
    hasMore,
    isFetching,
    isLoadingMore,
    onLoadMore,
    jobseekerCounts,
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    showFilters,
    setShowFilters,
    filters,
    setFilters,
    sortOrder,
    setSortOrder,
    expandedId,
    setExpandedId,
    onReviewed,
    onViewDocument,
    canApprove = true,
    canReject = true,
    canDelete = false,
    onDelete,
}) => {
    const [viewMode, setViewMode] = useState('cards') // 'cards' | 'table'
    const tabs = [
        { id: 'pending', label: 'Pending', count: jobseekerCounts.pending, icon: Clock },
        { id: 'verified', label: 'Verified', count: jobseekerCounts.verified, icon: CheckCircle },
        { id: 'expired', label: 'Expired', count: jobseekerCounts.expired, icon: AlertTriangle },
        { id: 'rejected', label: 'Rejected', count: jobseekerCounts.rejected, icon: XCircle },
        { id: 'all', label: 'All', count: jobseekerCounts.total, icon: Users },
    ]

    const filteredJobseekers = jobseekers.filter(j => {
        if (filters.education) {
            if (j.highest_education !== filters.education) return false
        }
        if (filters.skill) {
            const matchesSkill = j.skills?.some(s => s.toLowerCase().includes(filters.skill.toLowerCase()))
            if (!matchesSkill) return false
        }
        if (filters.location) {
            const loc = filters.location.toLowerCase()
            const matchesLocation =
                (j.city || '').toLowerCase().includes(loc) ||
                (j.province || '').toLowerCase().includes(loc) ||
                (j.barangay || '').toLowerCase().includes(loc)
            if (!matchesLocation) return false
        }
        if (filters.dateFrom) {
            const createdDate = j.created_at ? new Date(j.created_at) : null
            if (!(createdDate && createdDate >= new Date(filters.dateFrom))) return false
        }
        if (filters.dateTo) {
            const createdDate = j.created_at ? new Date(j.created_at) : null
            if (!(createdDate && createdDate <= new Date(filters.dateTo + 'T23:59:59'))) return false
        }
        return true
    })

    return (
        <div className="animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                <div className="min-w-0">
                    <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1">Jobseeker Credentials</h2>
                    <p className="text-gray-600 text-sm">Review jobseekers&apos; education, licenses and certificates. Identity is checked in Identity Verification.</p>
                </div>
                {canDelete && (
                    <div role="tablist" aria-label="View" className="tab-list self-start sm:self-auto flex-shrink-0">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'cards'}
                            onClick={() => setViewMode('cards')}
                            className="tab"
                        >
                            <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                            Cards
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'table'}
                            onClick={() => setViewMode('table')}
                            className="tab"
                        >
                            <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Table
                        </button>
                    </div>
                )}
            </div>

            <StatusTabs tabs={tabs} activeTab={activeTab} setActiveTab={setActiveTab} />

            <SearchAndFilters
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                searchPlaceholder="Search by name or email..."
                showFilters={showFilters}
                setShowFilters={setShowFilters}
                filters={filters}
                setFilters={setFilters}
                sortOrder={sortOrder}
                setSortOrder={setSortOrder}
                filterType="jobseeker"
            />

            <div className="mb-4 flex flex-col min-[400px]:flex-row min-[400px]:items-center justify-between gap-1 text-xs text-gray-600">
                <p>Showing {filteredJobseekers.length} of {totalCount} jobseekers</p>
                <p>Sorted by Created Date {sortOrder === 'desc' ? '(latest first)' : '(oldest first)'}</p>
            </div>

            {viewMode === 'table' ? (
                <RoleUserTable
                    users={filteredJobseekers}
                    role="jobseeker"
                    canDelete={canDelete}
                    onDelete={onDelete}
                    searchQuery={searchQuery}
                />
            ) : (
                <>
                    {/* Jobseeker cards */}
                    <div className="space-y-3">
                        {!isLoadingMore && isFetching && filteredJobseekers.length === 0 ? (
                            <div className="text-center py-16 text-gray-600" role="status">Loading jobseekers...</div>
                        ) : filteredJobseekers.length === 0 ? (
                            <div className="text-center py-16">
                                <Users className="w-12 h-12 text-gray-400 mx-auto mb-3" aria-hidden="true" />
                                <p className="text-gray-600 font-medium">No {activeTab !== 'all' ? activeTab : ''} jobseekers found.</p>
                            </div>
                        ) : (
                            filteredJobseekers.map(jobseeker => (
                                <JobseekerCard
                                    key={jobseeker.id}
                                    jobseeker={jobseeker}
                                    expandedId={expandedId}
                                    setExpandedId={setExpandedId}
                                    onReviewed={onReviewed}
                                    onViewDocument={onViewDocument}
                                    canApprove={canApprove}
                                    canReject={canReject}
                                    canDelete={canDelete}
                                    onDelete={onDelete}
                                />
                            ))
                        )}
                    </div>

                    {hasMore && (
                        <div className="mt-6 flex justify-center">
                            <button
                                onClick={onLoadMore}
                                disabled={isLoadingMore}
                                aria-busy={isLoadingMore}
                                className="btn-secondary w-full sm:w-auto"
                            >
                                {isLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                                {isLoadingMore ? 'Loading more...' : 'Load more jobseekers'}
                            </button>
                        </div>
                    )}
                </>
            )}
        </div>
    )
}

export { JobseekerVerificationSection }
export default JobseekerVerificationSection
