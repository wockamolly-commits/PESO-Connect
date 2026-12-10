import { Clock, CheckCircle, XCircle, Building2, Users, AlertTriangle, Loader2, LayoutGrid, Table2 } from 'lucide-react'
import { useState } from 'react'
import { StatusTabs } from './StatusTabs'
import { SearchAndFilters } from './SearchAndFilters'
import { EmployerCard } from './EmployerCard'
import { RoleUserTable } from './RoleUserTable'

const EmployerVerificationSection = ({
    filteredEmployers,
    totalCount,
    hasMore,
    isFetching,
    isLoadingMore,
    onLoadMore,
    employerCounts,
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
    actionLoading,
    onApprove,
    onReject,
    canApprove = true,
    canReject = true,
    canDelete = false,
    onDelete,
}) => {
    const [viewMode, setViewMode] = useState('cards') // 'cards' | 'table'
    const tabs = [
        { id: 'pending', label: 'Pending', count: employerCounts.pending, icon: Clock },
        { id: 'approved', label: 'Approved', count: employerCounts.approved, icon: CheckCircle },
        { id: 'expired', label: 'Expired', count: employerCounts.expired, icon: AlertTriangle },
        { id: 'rejected', label: 'Rejected', count: employerCounts.rejected, icon: XCircle },
        { id: 'all', label: 'All', count: employerCounts.total, icon: Building2 },
    ]

    return (
        <div className="animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                <div className="min-w-0">
                    <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1">Employer Verification</h2>
                    <p className="text-gray-600 text-sm">Review and manage employer registration requests</p>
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
                searchPlaceholder="Search by company, representative, or email..."
                showFilters={showFilters}
                setShowFilters={setShowFilters}
                filters={filters}
                setFilters={setFilters}
                sortOrder={sortOrder}
                setSortOrder={setSortOrder}
                filterType="employer"
            />

            <div className="mb-4 flex flex-col min-[400px]:flex-row min-[400px]:items-center justify-between gap-1 text-xs text-gray-600">
                <p>Showing {filteredEmployers.length} of {totalCount} employers</p>
                <p>Sorted by Created Date {sortOrder === 'desc' ? '(latest first)' : '(oldest first)'}</p>
            </div>

            {viewMode === 'table' ? (
                <RoleUserTable
                    users={filteredEmployers}
                    role="employer"
                    canDelete={canDelete}
                    onDelete={onDelete}
                    searchQuery={searchQuery}
                />
            ) : (
                <>
                    {/* Employer cards */}
                    <div className="space-y-3">
                        {!isLoadingMore && isFetching && filteredEmployers.length === 0 ? (
                            <div className="text-center py-16 text-gray-600" role="status">Loading employers...</div>
                        ) : filteredEmployers.length === 0 ? (
                            <div className="text-center py-16">
                                <Users className="w-12 h-12 text-gray-400 mx-auto mb-3" aria-hidden="true" />
                                <p className="text-gray-600 font-medium">No {activeTab !== 'all' ? activeTab : ''} employers found.</p>
                            </div>
                        ) : (
                            filteredEmployers.map(employer => (
                                <EmployerCard
                                    key={employer.id}
                                    employer={employer}
                                    expandedId={expandedId}
                                    setExpandedId={setExpandedId}
                                    actionLoading={actionLoading}
                                    onApprove={onApprove}
                                    onReject={onReject}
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
                                {isLoadingMore ? 'Loading more...' : 'Load more employers'}
                            </button>
                        </div>
                    )}
                </>
            )}
        </div>
    )
}

export { EmployerVerificationSection }
export default EmployerVerificationSection
