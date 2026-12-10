import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
    Calendar,
    MapPin,
    Search,
    Bookmark,
    BookmarkCheck,
    Building2,
    CalendarDays,
    Star,
    Loader2,
    AlertCircle
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import JobFairBanner from '../components/jobFairs/JobFairBanner'
import Select from '../components/common/Select'
import {
    listEvents,
    listBookmarks,
    toggleBookmark,
    deriveStatus
} from '../services/jobFairService'

const STATUS_CONFIG = {
    open: { label: 'Open', classes: 'badge-success' },
    upcoming: { label: 'Upcoming', classes: 'badge-warning' },
    closed: { label: 'Closed', classes: 'badge-neutral' },
}

const FILTERS = ['All', 'Upcoming', 'Open', 'Closed', 'Bookmarked']
const SORTS = [
    { value: 'date_asc', label: 'Soonest First' },
    { value: 'date_desc', label: 'Latest First' },
    { value: 'newest', label: 'Recently Added' },
]

function StatusBadge({ status }) {
    const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.closed
    return (
        <span className={`badge self-start ${cfg.classes}`}>
            {cfg.label}
        </span>
    )
}

export default function JobFairs() {
    const { currentUser } = useAuth()
    const navigate = useNavigate()
    const [events, setEvents] = useState([])
    const [bookmarkedIds, setBookmarkedIds] = useState(new Set())
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(null)
    const [searchTerm, setSearchTerm] = useState('')
    const [activeFilter, setActiveFilter] = useState('All')
    const [sort, setSort] = useState('date_asc')
    const [togglingId, setTogglingId] = useState(null)

    useEffect(() => {
        async function load() {
            try {
                const data = await listEvents()
                setEvents(data || [])
            } catch (err) {
                setError('Failed to load job fair events.')
                console.error(err)
            } finally {
                setLoading(false)
            }
        }
        load()
    }, [])

    useEffect(() => {
        if (!currentUser) return
        listBookmarks(currentUser.id).then(setBookmarkedIds).catch(console.error)
    }, [currentUser])

    const handleBookmark = async (e, eventId) => {
        e.preventDefault()
        e.stopPropagation()
        if (!currentUser) {
            navigate('/login')
            return
        }
        setTogglingId(eventId)
        try {
            const { bookmarked } = await toggleBookmark(currentUser.id, eventId)
            setBookmarkedIds(prev => {
                const next = new Set(prev)
                if (bookmarked) next.add(eventId)
                else next.delete(eventId)
                return next
            })
        } catch (err) {
            console.error('Bookmark error:', err)
        } finally {
            setTogglingId(null)
        }
    }

    const enriched = events.map(ev => ({ ...ev, _status: deriveStatus(ev) }))

    const filtered = enriched.filter(ev => {
        const matchesSearch =
            !searchTerm ||
            ev.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
            (ev.location && ev.location.toLowerCase().includes(searchTerm.toLowerCase()))

        const matchesFilter =
            activeFilter === 'All' ||
            (activeFilter === 'Bookmarked' ? bookmarkedIds.has(ev.id) : ev._status === activeFilter.toLowerCase())

        return matchesSearch && matchesFilter
    })

    const sorted = [...filtered].sort((a, b) => {
        if (sort === 'date_asc') return new Date(a.event_date) - new Date(b.event_date)
        if (sort === 'date_desc') return new Date(b.event_date) - new Date(a.event_date)
        return new Date(b.created_at) - new Date(a.created_at)
    })

    return (
        <div className="min-h-screen">
            {/* Header */}
            <div className="bg-white border-b border-gray-200 py-8 sm:py-12">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center gap-3 mb-3">
                        <CalendarDays className="w-7 h-7 sm:w-8 sm:h-8 shrink-0 text-primary-700" aria-hidden="true" />
                        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Job Fair Events</h1>
                    </div>
                    <p className="text-gray-600 text-base sm:text-lg">
                        Discover upcoming job fairs and connect with employers in person.
                    </p>
                </div>
            </div>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
                {/* Search + Sort */}
                <div className="flex flex-col sm:flex-row gap-3 mb-6">
                    <div className="input-group flex-1">
                        <Search className="input-icon" aria-hidden="true" />
                        <input
                            type="search"
                            placeholder="Search by title or location..."
                            aria-label="Search job fairs by title or location"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            className="input-field pl-10"
                        />
                    </div>
                    <Select
                        id="job-fair-sort"
                        ariaLabel="Sort events"
                        options={SORTS}
                        value={sort}
                        onChange={setSort}
                        className="w-full sm:w-56"
                    />
                </div>

                {/* Filter chips */}
                <div className="flex gap-2 flex-wrap mb-6 sm:mb-8" role="group" aria-label="Filter events">
                    {FILTERS.map(f => {
                        const isBookmarked = f === 'Bookmarked'
                        const disabled = isBookmarked && !currentUser
                        return (
                            <button
                                key={f}
                                disabled={disabled}
                                onClick={() => !disabled && setActiveFilter(f)}
                                title={disabled ? 'Log in to view bookmarks' : undefined}
                                aria-pressed={activeFilter === f}
                                className="chip disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:border-gray-300"
                            >
                                {f}
                            </button>
                        )
                    })}
                </div>

                {/* States */}
                {loading && (
                    <div className="flex justify-center items-center py-12 sm:py-20" role="status" aria-label="Loading events">
                        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
                    </div>
                )}

                {!loading && error && (
                    <div className="alert-error" role="alert">
                        <AlertCircle className="w-5 h-5 shrink-0" />
                        <p className="text-sm min-w-0 break-words">{error}</p>
                    </div>
                )}

                {!loading && !error && sorted.length === 0 && (
                    <div className="text-center py-12 sm:py-20 text-gray-600">
                        <CalendarDays className="w-12 h-12 mx-auto mb-3 text-gray-300" aria-hidden="true" />
                        <p className="text-lg font-medium text-gray-900">No events found</p>
                        <p className="text-sm mt-1">Try adjusting your search or filters.</p>
                    </div>
                )}

                {/* Event grid */}
                {!loading && !error && sorted.length > 0 && (
                    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                        {sorted.map(ev => (
                            <EventCard
                                key={ev.id}
                                event={ev}
                                isBookmarked={bookmarkedIds.has(ev.id)}
                                toggling={togglingId === ev.id}
                                onBookmark={handleBookmark}
                            />
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}

function EventCard({ event, isBookmarked, toggling, onBookmark }) {
    const status = event._status
    const dateLabel = new Date(event.event_date).toLocaleDateString('en-PH', {
        weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
    })

    return (
        <Link
            to={`/job-fairs/${event.id}`}
            className="card card-hover relative flex flex-col overflow-hidden p-0 sm:p-0"
        >
            {/* Highlight ribbon */}
            {event.is_highlighted && (
                <div className="absolute top-3 left-0 z-10 bg-accent-400 text-primary-900 text-xs font-semibold px-3 py-0.5 flex items-center gap-1 rounded-r-full shadow-xs">
                    <Star className="w-3 h-3" />
                    Featured
                </div>
            )}

            <JobFairBanner src={event.banner_url} title={event.title} />

            <div className="p-4 flex flex-col gap-3 flex-1">
                <div className="flex items-start justify-between gap-3">
                    <h3 className="min-w-0 font-semibold text-gray-900 text-sm leading-snug line-clamp-2">
                        {event.title}
                    </h3>
                    <button
                        onClick={e => onBookmark(e, event.id)}
                        disabled={toggling}
                        aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark event'}
                        aria-pressed={isBookmarked}
                        className="btn-icon shrink-0 -mr-2 -mt-2 hover:text-primary-700"
                    >
                        {isBookmarked
                            ? <BookmarkCheck className="w-5 h-5 text-primary-700" />
                            : <Bookmark className="w-5 h-5" />
                        }
                    </button>
                </div>

                <StatusBadge status={status} />

                <div className="flex flex-col gap-1.5 text-sm text-gray-600">
                    <span className="flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 shrink-0 text-gray-500" aria-hidden="true" />
                        {dateLabel}
                    </span>
                    {event.location && (
                        <span className="flex items-center gap-1.5">
                            <MapPin className="w-4 h-4 shrink-0 text-gray-500" aria-hidden="true" />
                            {event.location}
                        </span>
                    )}
                </div>

                {event.companies?.length > 0 && (
                    <div className="mt-auto pt-2 border-t border-gray-100">
                        <div className="flex items-center gap-1 mb-1.5">
                            <Building2 className="w-3.5 h-3.5 text-gray-500 shrink-0" aria-hidden="true" />
                            <span className="text-xs font-medium text-gray-600">Companies</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                            {event.companies.slice(0, 3).map(c => (
                                <span key={c} className="badge badge-neutral">
                                    {c}
                                </span>
                            ))}
                            {event.companies.length > 3 && (
                                <span className="badge badge-neutral">
                                    +{event.companies.length - 3} more
                                </span>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </Link>
    )
}
