import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../config/supabase'
import {
    Search,
    MapPin,
    Briefcase,
    Clock,
    Sparkles,
    AlertCircle,
    Bookmark,
    SlidersHorizontal
} from 'lucide-react'
import { JobListingSkeleton } from '../components/LoadingSkeletons'
import EmployerAvatar from '../components/EmployerAvatar'
import Select from '../components/common/Select'
import { useAuth } from '../contexts/AuthContext'
import { useJobListingsMatches } from '../hooks/useJobMatching'
import { calculateCompletion } from '../utils/profileCompletion'
import { getEmployerDisplayName } from '../utils/employerBranding'

const JobListings = () => {
    const { currentUser, userData, isJobseeker } = useAuth()
    const [jobs, setJobs] = useState([])
    const [loading, setLoading] = useState(true)
    const [fetchError, setFetchError] = useState('')
    const [loadingMore, setLoadingMore] = useState(false)
    const [hasMore, setHasMore] = useState(true)
    const [searchTerm, setSearchTerm] = useState('')
    const [categoryFilter, setCategoryFilter] = useState('')
    const [typeFilter, setTypeFilter] = useState('')
    const [sortByMatch, setSortByMatch] = useState(false)
    const [appliedJobIds, setAppliedJobIds] = useState(new Set())
    const [locationFilter, setLocationFilter] = useState('')
    const [salaryMin, setSalaryMin] = useState('')
    const [salaryMax, setSalaryMax] = useState('')
    // Phones only: the five filters fold away behind a toggle so results
    // are visible without scrolling. From sm up they are always shown.
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
    const activeFilterCount = [categoryFilter, typeFilter, locationFilter, salaryMin, salaryMax].filter(Boolean).length
    const [savedJobIds, setSavedJobIds] = useState(new Set())
    const PAGE_SIZE = 20

    const { matchScores, loadingMatchScores } = useJobListingsMatches({
        jobs,
        currentUser,
        userData,
        isJobseeker,
        filters: {
            category: categoryFilter || undefined,
            location: locationFilter || undefined,
            type: typeFilter || undefined,
            salaryMin: salaryMin || undefined,
            salaryMax: salaryMax || undefined,
        },
    })

    // Calculate profile completeness for jobseekers (shared utility)
    const profileCompleteness = (() => {
        if (!currentUser || !isJobseeker() || !userData) return 100
        return calculateCompletion(userData).percentage
    })()

    const categories = [
        'Agriculture',
        'Energy & Utilities',
        'Retail & Service',
        'Information Technology',
        'Skilled Trades',
        'Hospitality'
    ]

    const jobTypes = ['full-time', 'part-time', 'contract', 'temporary']

    // Fetch user's applied job IDs
    useEffect(() => {
        if (!currentUser) return
        const fetchAppliedJobs = async () => {
            const { data } = await supabase
                .from('applications')
                .select('job_id')
                .eq('user_id', currentUser.uid)
                .neq('status', 'withdrawn')
            if (data) setAppliedJobIds(new Set(data.map(a => a.job_id)))
        }
        fetchAppliedJobs()
    }, [currentUser])

    // Fetch user's saved job IDs
    useEffect(() => {
        if (!currentUser || !isJobseeker()) return
        const fetchSavedJobs = async () => {
            const { data } = await supabase
                .from('saved_jobs')
                .select('job_id')
                .eq('user_id', currentUser.uid)
            if (data) setSavedJobIds(new Set(data.map(s => s.job_id)))
        }
        fetchSavedJobs()
    }, [currentUser])

    const toggleSaveJob = async (e, jobId) => {
        e.preventDefault()
        e.stopPropagation()
        if (!currentUser) return
        if (savedJobIds.has(jobId)) {
            setSavedJobIds(prev => { const next = new Set(prev); next.delete(jobId); return next })
            await supabase.from('saved_jobs').delete().eq('user_id', currentUser.uid).eq('job_id', jobId)
        } else {
            setSavedJobIds(prev => new Set(prev).add(jobId))
            await supabase.from('saved_jobs').insert({ user_id: currentUser.uid, job_id: jobId })
        }
    }

    const escapeSearchTerm = (value) => value
        .trim()
        .replace(/[%_,]/g, ' ')
        .replace(/\s+/g, ' ')

    const fetchJobs = useCallback(async (loadMore = false) => {
        try {
            setFetchError('')
            const from = loadMore ? jobs.length : 0
            const to = from + PAGE_SIZE - 1
            const today = new Date().toISOString().split('T')[0]
            const normalizedSearch = escapeSearchTerm(searchTerm)
            const minSalary = Number(salaryMin)
            const maxSalary = Number(salaryMax)

            let query = supabase
                .from('job_postings')
                .select(`
                    *,
                    employer:users!job_postings_employer_id_fkey (
                        id,
                        name,
                        profile_photo,
                        employer_profiles (
                            company_name,
                            company_logo
                        )
                    )
                `)
                .eq('status', 'open')
                .gt('vacancies', 0)
                .or(`deadline.is.null,deadline.gte.${today}`)

            if (normalizedSearch) {
                query = query.or(`title.ilike.%${normalizedSearch}%,description.ilike.%${normalizedSearch}%`)
            }

            if (categoryFilter) {
                query = query.eq('category', categoryFilter)
            }

            if (typeFilter) {
                query = query.eq('type', typeFilter)
            }

            if (locationFilter) {
                query = query.eq('location', locationFilter)
            }

            if (salaryMin && Number.isFinite(minSalary)) {
                query = query.gte('salary_max', minSalary)
            }

            if (salaryMax && Number.isFinite(maxSalary)) {
                query = query.lte('salary_min', maxSalary)
            }

            const { data: jobsData, error } = await query
                .order('created_at', { ascending: false })
                .range(from, to)

            if (error) throw error
            const newJobs = jobsData || []
            setJobs(prev => loadMore ? [...prev, ...newJobs] : newJobs)
            setHasMore(newJobs.length === PAGE_SIZE)
        } catch (error) {
            console.error('Error fetching jobs:', error)
            setFetchError('Job listings could not be loaded. Please try again.')
            if (!loadMore) {
                setJobs([])
                setHasMore(false)
            }
        } finally {
            setLoading(false)
            setLoadingMore(false)
        }
    }, [categoryFilter, jobs.length, locationFilter, salaryMax, salaryMin, searchTerm, typeFilter])

    useEffect(() => {
        setLoading(true)
        setHasMore(true)
        const refreshTimer = window.setTimeout(() => {
            fetchJobs(false)
        }, 250)

        return () => window.clearTimeout(refreshTimer)
    }, [fetchJobs])

    const loadMore = () => {
        setLoadingMore(true)
        fetchJobs(true)
    }

    const locations = [...new Set(jobs.map(j => j.location).filter(Boolean))].sort()

    const displayedJobs = [...jobs].sort((a, b) => {
        if (!sortByMatch) return 0
        const scoreA = matchScores[a.id]?.matchScore || 0
        const scoreB = matchScores[b.id]?.matchScore || 0
        return scoreB - scoreA
    })

    const formatSalary = (min, max) => {
        if (!min && !max) return 'Negotiable'
        return `₱${Number(min).toLocaleString()} - ₱${Number(max).toLocaleString()}`
    }

    const formatDate = (dateString) => {
        if (!dateString) return ''
        const date = new Date(dateString)
        const now = new Date()
        const diffDays = Math.floor((now - date) / (1000 * 60 * 60 * 24))

        if (diffDays === 0) return 'Today'
        if (diffDays === 1) return 'Yesterday'
        if (diffDays < 7) return `${diffDays} days ago`
        return date.toLocaleDateString()
    }

    return (
        <div className="min-h-screen py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
            <div className="max-w-6xl mx-auto">
                {/* Header */}
                <div className="text-center mb-6 sm:mb-8">
                    <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-gray-900 mb-2">Job Listings</h1>
                    <p className="text-gray-600">Find your perfect job opportunity in San Carlos City</p>
                </div>

                {/* Search & Filters */}
                <div className="card p-3 sm:p-4 mb-6 sm:mb-8" role="search" aria-label="Search and filter jobs">
                    <div className="flex gap-2 sm:gap-3">
                        {/* Search */}
                        <div className="input-group flex-1 min-w-0">
                            <Search className="input-icon" aria-hidden="true" />
                            <input
                                type="search"
                                placeholder="Search jobs..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="input-field pl-10"
                                aria-label="Search jobs by title or description"
                            />
                        </div>

                        <button
                            type="button"
                            onClick={() => setMobileFiltersOpen(open => !open)}
                            aria-expanded={mobileFiltersOpen}
                            aria-controls="job-filters"
                            className="btn-secondary sm:hidden shrink-0"
                        >
                            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                            {mobileFiltersOpen ? 'Hide filters' : 'Filters'}
                            {activeFilterCount > 0 && (
                                <span className="rounded-full bg-primary-700 px-2 py-0.5 text-xs font-semibold leading-4 text-white">
                                    {activeFilterCount}
                                </span>
                            )}
                        </button>
                    </div>

                    {/* Filters: category, type, location, salary range */}
                    <div id="job-filters" className={`${mobileFiltersOpen ? 'grid' : 'hidden sm:grid'} grid-cols-1 sm:grid-cols-6 lg:grid-cols-12 gap-2 sm:gap-3 mt-3 pt-3 border-t border-gray-100`}>
                        {/* Category Filter */}
                        <Select
                            className="sm:col-span-2 lg:col-span-3"
                            options={[{ value: '', label: 'All Categories' }, ...categories.map(cat => ({ value: cat, label: cat }))]}
                            value={categoryFilter}
                            onChange={setCategoryFilter}
                            placeholder="All Categories"
                            ariaLabel="Filter by job category"
                        />

                        {/* Type Filter */}
                        <Select
                            className="sm:col-span-2 lg:col-span-2"
                            options={[{ value: '', label: 'All Types' }, ...jobTypes.map(type => ({ value: type, label: type.replace('-', ' ') }))]}
                            value={typeFilter}
                            onChange={setTypeFilter}
                            placeholder="All Types"
                            ariaLabel="Filter by job type"
                        />

                        <Select
                            options={[{ value: '', label: 'All Locations' }, ...locations.map(loc => ({ value: loc, label: loc }))]}
                            value={locationFilter}
                            onChange={setLocationFilter}
                            placeholder="All Locations"
                            ariaLabel="Filter by location"
                            className="sm:col-span-2 lg:col-span-3"
                        />
                        <div className="input-group sm:col-span-3 lg:col-span-2">
                            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-600" aria-hidden="true">₱ Min</span>
                            <input
                                type="number"
                                inputMode="numeric"
                                placeholder="0"
                                value={salaryMin}
                                onChange={(e) => setSalaryMin(e.target.value)}
                                className="input-field pl-16"
                                aria-label="Minimum salary"
                                min="0"
                            />
                        </div>
                        <div className="input-group sm:col-span-3 lg:col-span-2">
                            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-600" aria-hidden="true">₱ Max</span>
                            <input
                                type="number"
                                inputMode="numeric"
                                placeholder="0"
                                value={salaryMax}
                                onChange={(e) => setSalaryMax(e.target.value)}
                                className="input-field pl-16"
                                aria-label="Maximum salary"
                                min="0"
                            />
                        </div>
                    </div>
                </div>

                {/* Results Count & Sort */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <p className="text-gray-600">
                        Showing <span className="font-semibold text-gray-900">{displayedJobs.length}</span>{hasMore ? '+' : ''} jobs
                    </p>
                    {currentUser && isJobseeker() && [...(userData?.predefined_skills || []), ...(userData?.skills || [])].length > 0 && !loadingMatchScores && Object.keys(matchScores).length > 0 && (
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setSortByMatch(!sortByMatch)}
                                className="chip"
                                aria-label={sortByMatch ? 'Disable sort by match score' : 'Sort jobs by match score'}
                                aria-pressed={sortByMatch}
                            >
                                <Sparkles className="w-4 h-4" aria-hidden="true" />
                                {sortByMatch ? 'Sorted by Match' : 'Sort by Match'}
                            </button>
                        </div>
                    )}
                </div>

                {/* Profile Completeness Nudge */}
                {currentUser && isJobseeker() && profileCompleteness < 80 && (
                    <Link
                        to="/profile/edit"
                        className="alert-warning items-center mb-4 hover:bg-amber-100 transition-colors duration-150"
                    >
                        <AlertCircle className="w-5 h-5 text-amber-700 flex-shrink-0" aria-hidden="true" />
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-amber-800">
                                Your profile is {profileCompleteness}% complete
                            </p>
                            <p className="text-xs text-amber-800">
                                Complete your profile to improve your match scores and stand out to employers.
                            </p>
                        </div>
                        <div className="w-16 h-2 bg-amber-200 rounded-full overflow-hidden flex-shrink-0">
                            <div
                                className="h-full bg-amber-600 rounded-full"
                                style={{ width: `${profileCompleteness}%` }}
                            />
                        </div>
                    </Link>
                )}

                {/* Recommended Jobs */}
                {currentUser && isJobseeker() && !loadingMatchScores && Object.keys(matchScores).length > 0 && !searchTerm && !categoryFilter && !typeFilter && !locationFilter && !salaryMin && !salaryMax && (() => {
                    const recommended = jobs
                        .filter(j => matchScores[j.id]?.matchScore >= 30 && !appliedJobIds.has(j.id))
                        .sort((a, b) => (matchScores[b.id]?.matchScore || 0) - (matchScores[a.id]?.matchScore || 0))
                        .slice(0, 5)
                    if (recommended.length === 0) return null
                    return (
                        <div className="mb-6">
                            <h2 className="text-lg font-bold text-gray-900 mb-3 flex items-center gap-2">
                                <Sparkles className="w-5 h-5 text-primary-700" aria-hidden="true" />
                                Recommended for You
                            </h2>
                            <div className="grid gap-3">
                                {recommended.map(job => (
                                    <Link
                                        key={`rec-${job.id}`}
                                        to={`/jobs/${job.id}`}
                                        className="card card-hover flex items-center gap-3 sm:gap-4 p-3 sm:p-4"
                                    >
                                        <EmployerAvatar
                                            job={job}
                                            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                                            fallbackClassName="bg-primary-50 text-primary-700 ring-1 ring-inset ring-primary-100 font-bold"
                                            textClassName="text-sm"
                                        />
                                        <div className="flex-1 min-w-0">
                                            <h3 className="font-semibold text-gray-900 truncate">{job.title}</h3>
                                            <p className="text-sm text-gray-600 truncate">{getEmployerDisplayName(job)} · {job.location}</p>
                                        </div>
                                        <div className={`badge font-semibold flex-shrink-0 ${
                                            matchScores[job.id].matchScore >= 80
                                                ? 'badge-success'
                                                : matchScores[job.id].matchScore >= 60
                                                    ? 'badge-info'
                                                    : 'badge-warning'
                                        }`}>
                                            {matchScores[job.id].matchScore}% Match
                                        </div>
                                    </Link>
                                ))}
                            </div>
                        </div>
                    )
                })()}

                {/* Job Cards */}
                {loading ? (
                    <JobListingSkeleton count={4} />
                ) : fetchError ? (
                    <div className="card text-center py-10 sm:py-12" role="alert">
                        <AlertCircle className="w-12 h-12 text-danger-400 mx-auto mb-4" aria-hidden="true" />
                        <p className="text-gray-700 font-medium">{fetchError}</p>
                        <button
                            type="button"
                            onClick={() => {
                                setLoading(true)
                                fetchJobs(false)
                            }}
                            className="btn-secondary mt-4"
                        >
                            Try Again
                        </button>
                    </div>
                ) : displayedJobs.length === 0 ? (
                    <div className="card text-center py-10 sm:py-12">
                        <Briefcase className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                        {searchTerm || categoryFilter || typeFilter || locationFilter || salaryMin || salaryMax ? (
                            <p className="text-gray-600">No jobs found matching your criteria</p>
                        ) : (
                            <>
                                <p className="text-gray-700 font-medium">No jobs are open for applications right now</p>
                                <p className="text-sm text-gray-600 mt-1">
                                    Postings are hidden once their application deadline passes. Please check back soon.
                                </p>
                            </>
                        )}
                    </div>
                ) : (
                    <div className="grid gap-4" role="list" aria-label="Job listings">
                        {displayedJobs.map((job) => (
                            <Link
                                key={job.id}
                                to={`/jobs/${job.id}`}
                                className="card card-hover block"
                            >
                                <div className="flex flex-col md:flex-row md:items-center gap-3 sm:gap-4">
                                    <EmployerAvatar
                                        job={job}
                                        className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center flex-shrink-0"
                                        fallbackClassName="bg-primary-50 text-primary-700 ring-1 ring-inset ring-primary-100"
                                        textClassName="text-xl font-bold"
                                    />

                                    <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-center gap-2 mb-1">
                                            <h3 className="text-base sm:text-lg font-semibold text-gray-900 break-words min-w-0">{job.title}</h3>
                                            <span className={`badge ${job.filter_mode === 'strict'
                                                ? 'badge-warning'
                                                : 'badge-neutral'
                                                }`}>
                                                {job.filter_mode === 'strict' ? 'Strict' : 'Flexible'}
                                            </span>
                                            {appliedJobIds.has(job.id) && (
                                                <span className="badge badge-success">
                                                    Applied
                                                </span>
                                            )}
                                            {job.deadline && new Date(job.deadline) < new Date(new Date().toDateString()) && (
                                                <span className="badge badge-error">
                                                    Deadline Passed
                                                </span>
                                            )}

                                            {/* Match Badge */}
                                            {isJobseeker() && matchScores[job.id] && (
                                                <div className={`badge font-semibold ml-auto md:ml-0 ${matchScores[job.id].matchScore >= 80 ? 'badge-success' :
                                                        matchScores[job.id].matchScore >= 60 ? 'badge-info' :
                                                            matchScores[job.id].matchScore >= 40 ? 'badge-warning' :
                                                                'badge-neutral'
                                                    }`} title={`Strong matches: ${(matchScores[job.id]?.matchingSkills || []).join(', ') || 'None'} | Transferable: ${(matchScores[job.id]?.relatedSkills || []).join(', ') || 'None'}`}>
                                                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                                                    {matchScores[job.id].matchScore}% Match
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-gray-600">
                                            <span className="font-medium text-gray-700">
                                                {getEmployerDisplayName(job)}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <MapPin className="w-4 h-4" />
                                                {job.location}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <Briefcase className="w-4 h-4" />
                                                <span className="capitalize">{job.type?.replace('-', ' ')}</span>
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <span className="w-4 h-4 flex items-center justify-center text-sm font-bold">₱</span>
                                                {formatSalary(job.salary_min, job.salary_max)}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <Clock className="w-4 h-4" />
                                                {formatDate(job.created_at)}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between md:justify-start gap-2 flex-shrink-0">
                                        <span className="badge badge-info capitalize">{job.category}</span>
                                        {currentUser && isJobseeker() && (
                                            <button
                                                type="button"
                                                onClick={(e) => toggleSaveJob(e, job.id)}
                                                className={`btn-icon ${
                                                    savedJobIds.has(job.id)
                                                        ? 'text-primary-700 bg-primary-50 hover:bg-primary-100 hover:text-primary-800'
                                                        : 'hover:text-primary-700 hover:bg-primary-50'
                                                }`}
                                                title={savedJobIds.has(job.id) ? 'Remove from saved' : 'Save job'}
                                                aria-label={savedJobIds.has(job.id) ? 'Remove from saved' : 'Save job'}
                                            >
                                                <Bookmark className={`w-4 h-4 ${savedJobIds.has(job.id) ? 'fill-current' : ''}`} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </Link>
                        ))}
                    </div>
                )}

                {/* Load More */}
                {!loading && hasMore && displayedJobs.length > 0 && (
                    <div className="text-center mt-6">
                        <button
                            onClick={loadMore}
                            type="button"
                            disabled={loadingMore}
                            aria-busy={loadingMore}
                            className="btn-secondary w-full sm:w-auto sm:px-8"
                        >
                            {loadingMore ? 'Loading...' : 'Load More Jobs'}
                        </button>
                    </div>
                )}
            </div>
        </div>
    )
}

export default JobListings
