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
        { id: 'pending', label: 'Pending', count: jobseekerCounts.pending, icon: Clock, activeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
        { id: 'verified', label: 'Verified', count: jobseekerCounts.verified, icon: CheckCircle, activeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
        { id: 'expired', label: 'Expired', count: jobseekerCounts.expired, icon: AlertTriangle, activeClass: 'bg-orange-500/15 text-orange-400 border-orange-500/30' },
        { id: 'rejected', label: 'Rejected', count: jobseekerCounts.rejected, icon: XCircle, activeClass: 'bg-red-500/15 text-red-400 border-red-500/30' },
        { id: 'all', label: 'All', count: jobseekerCounts.total, icon: Users, activeClass: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30' },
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
                    <h2 className="text-xl sm:text-2xl font-bold text-white mb-1">Jobseeker Credentials</h2>
                    <p className="text-slate-400 text-sm">Review jobseekers&apos; education, licenses and certificates. Identity is checked in Identity Verification.</p>
                </div>
                {canDelete && (
                    <div className="flex items-center gap-1 bg-slate-800/60 rounded-lg p-1 self-start sm:self-auto flex-shrink-0">
                        <button
                            onClick={() => setViewMode('cards')}
                            className={`flex items-center gap-1.5 px-3 py-2.5 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-md text-xs font-medium transition-colors ${
                                viewMode === 'cards' ? 'bg-indigo-500/20 text-indigo-400' : 'text-slate-500 hover:text-slate-300'
                            }`}
                        >
                            <LayoutGrid className="w-3.5 h-3.5" />
                            Cards
                        </button>
                        <button
                            onClick={() => setViewMode('table')}
                            className={`flex items-center gap-1.5 px-3 py-2.5 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-md text-xs font-medium transition-colors ${
                                viewMode === 'table' ? 'bg-indigo-500/20 text-indigo-400' : 'text-slate-500 hover:text-slate-300'
                            }`}
                        >
                            <Table2 className="w-3.5 h-3.5" />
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

            <div className="mb-4 flex flex-col min-[400px]:flex-row min-[400px]:items-center justify-between gap-1 text-xs text-slate-500">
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
                            <div className="text-center py-16 text-slate-500">Loading jobseekers...</div>
                        ) : filteredJobseekers.length === 0 ? (
                            <div className="text-center py-16">
                                <Users className="w-12 h-12 text-slate-700 mx-auto mb-3" />
                                <p className="text-slate-500 font-medium">No {activeTab !== 'all' ? activeTab : ''} jobseekers found.</p>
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
                                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-3 sm:py-2.5 rounded-xl border border-slate-800 bg-slate-900/80 text-slate-300 text-sm font-medium hover:bg-slate-800/60 disabled:opacity-60 transition-colors"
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
