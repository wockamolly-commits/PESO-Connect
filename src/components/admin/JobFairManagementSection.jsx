import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import {
    CalendarDays, Plus, Pencil, Trash2, Loader2,
    Star, CheckCircle, XCircle
} from 'lucide-react'
import { listEvents, deleteEvent, updateEvent, deriveStatus } from '../../services/jobFairService'
import { JobFairFormModal } from './JobFairFormModal'

const STATUS_CONFIG = {
    open: { label: 'Open', classes: 'badge-success' },
    upcoming: { label: 'Upcoming', classes: 'badge-warning' },
    closed: { label: 'Closed', classes: 'badge-neutral' },
}

function formatDate(iso) {
    if (!iso) return '—'
    return new Date(iso).toLocaleDateString('en-PH', {
        month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit'
    })
}

export function JobFairManagementSection() {
    const [events, setEvents] = useState([])
    const [loading, setLoading] = useState(true)
    const [modalEvent, setModalEvent] = useState(undefined)
    const [showModal, setShowModal] = useState(false)
    const [deletingId, setDeletingId] = useState(null)
    const [confirmDeleteId, setConfirmDeleteId] = useState(null)
    const [togglingId, setTogglingId] = useState(null)

    const fetchEvents = useCallback(async () => {
        try {
            const data = await listEvents()
            setEvents(data || [])
        } catch (err) {
            console.error(err)
            toast.error('Failed to load events.')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        fetchEvents()
    }, [fetchEvents])

    const handleNew = () => {
        setModalEvent(undefined)
        setShowModal(true)
    }

    const handleEdit = (ev) => {
        setModalEvent(ev)
        setShowModal(true)
    }

    const handleSaved = (saved) => {
        setShowModal(false)
        setEvents(prev => {
            const idx = prev.findIndex(e => e.id === saved.id)
            if (idx >= 0) {
                const next = [...prev]
                next[idx] = saved
                return next
            }
            return [saved, ...prev]
        })
    }

    const handleDeleteConfirm = async (id) => {
        setDeletingId(id)
        try {
            await deleteEvent(id)
            setEvents(prev => prev.filter(e => e.id !== id))
            toast.success('Event deleted.')
        } catch (err) {
            console.error(err)
            toast.error('Failed to delete event.')
        } finally {
            setDeletingId(null)
            setConfirmDeleteId(null)
        }
    }

    const handleToggle = async (ev, field) => {
        setTogglingId(`${ev.id}-${field}`)
        try {
            const updated = await updateEvent(ev.id, { [field]: !ev[field] })
            setEvents(prev => prev.map(e => e.id === updated.id ? updated : e))
        } catch (err) {
            console.error(err)
            toast.error('Failed to update event.')
        } finally {
            setTogglingId(null)
        }
    }

    const renderRegistrationIcon = (ev, isToggling) => (isToggling
        ? <Loader2 className="w-4 h-4 animate-spin text-gray-500" aria-hidden="true" />
        : ev.is_registration_open
            ? <CheckCircle className="w-5 h-5 text-emerald-600" aria-hidden="true" />
            : <XCircle className="w-5 h-5 text-gray-400" aria-hidden="true" />)

    const renderFeaturedIcon = (ev, isToggling) => (isToggling
        ? <Loader2 className="w-4 h-4 animate-spin text-gray-500" aria-hidden="true" />
        : <Star className={`w-5 h-5 ${ev.is_highlighted ? 'text-accent-500 fill-accent-400' : 'text-gray-400'}`} aria-hidden="true" />)

    const renderDeleteConfirm = (ev) => (
        <div className="flex items-center gap-1" role="group" aria-label={`Delete ${ev.title}?`}>
            <span className="text-sm font-medium text-danger-700">Delete?</span>
            <button
                type="button"
                onClick={() => handleDeleteConfirm(ev.id)}
                disabled={deletingId === ev.id}
                aria-busy={deletingId === ev.id}
                className="btn-danger btn-sm"
            >
                {deletingId === ev.id ? '...' : 'Yes'}
            </button>
            <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="btn-secondary btn-sm"
            >
                No
            </button>
        </div>
    )

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 bg-primary-50 rounded-lg flex-shrink-0">
                        <CalendarDays className="w-5 h-5 text-primary-700" aria-hidden="true" />
                    </div>
                    <div>
                        <h2 className="text-lg font-semibold text-gray-900">Job Fair Events</h2>
                        <p className="text-sm text-gray-600">{events.length} total events</p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={handleNew}
                    className="btn-primary w-full sm:w-auto"
                >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    New Event
                </button>
            </div>

            {/* Table */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-card overflow-hidden">
                {loading ? (
                    <div className="flex justify-center items-center py-16" role="status" aria-label="Loading events">
                        <Loader2 className="w-6 h-6 animate-spin text-primary-700" aria-hidden="true" />
                    </div>
                ) : events.length === 0 ? (
                    <div className="text-center py-16 px-4 text-gray-600">
                        <CalendarDays className="w-10 h-10 mx-auto mb-3 text-gray-400" aria-hidden="true" />
                        <p>No events yet. Create one to get started.</p>
                    </div>
                ) : (
                    <>
                    {/* Mobile: stacked cards (same handlers as the table below) */}
                    <ul className="md:hidden divide-y divide-gray-200">
                        {events.map(ev => {
                            const status = deriveStatus(ev)
                            const statusCfg = STATUS_CONFIG[status] || STATUS_CONFIG.closed
                            const isTogglingReg = togglingId === `${ev.id}-is_registration_open`
                            const isTogglingHL = togglingId === `${ev.id}-is_highlighted`

                            return (
                                <li key={ev.id} className="p-4 space-y-3">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="font-medium text-gray-900 break-words">{ev.title}</div>
                                            {ev.location && (
                                                <div className="text-sm text-gray-600 mt-0.5 break-words">{ev.location}</div>
                                            )}
                                            <div className="text-sm text-gray-600 mt-1 tabular">{formatDate(ev.event_date)}</div>
                                        </div>
                                        <span className={`badge flex-shrink-0 ${statusCfg.classes}`}>
                                            {statusCfg.label}
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleToggle(ev, 'is_registration_open')}
                                            disabled={isTogglingReg}
                                            aria-pressed={Boolean(ev.is_registration_open)}
                                            title={ev.is_registration_open ? 'Click to close registration' : 'Click to open registration'}
                                            className="btn-secondary btn-sm"
                                        >
                                            {renderRegistrationIcon(ev, isTogglingReg)}
                                            Registration
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleToggle(ev, 'is_highlighted')}
                                            disabled={isTogglingHL}
                                            aria-pressed={Boolean(ev.is_highlighted)}
                                            title={ev.is_highlighted ? 'Remove featured status' : 'Mark as featured'}
                                            className="btn-secondary btn-sm"
                                        >
                                            {renderFeaturedIcon(ev, isTogglingHL)}
                                            Featured
                                        </button>
                                        <div className="ml-auto flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => handleEdit(ev)}
                                                title="Edit event"
                                                aria-label={`Edit ${ev.title}`}
                                                className="btn-icon hover:text-primary-700"
                                            >
                                                <Pencil className="w-4 h-4" aria-hidden="true" />
                                            </button>
                                            {confirmDeleteId === ev.id ? renderDeleteConfirm(ev) : (
                                                <button
                                                    type="button"
                                                    onClick={() => setConfirmDeleteId(ev.id)}
                                                    title="Delete event"
                                                    aria-label={`Delete ${ev.title}`}
                                                    className="btn-icon hover:text-danger-700 hover:bg-danger-50"
                                                >
                                                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </li>
                            )
                        })}
                    </ul>
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-gray-50">
                                <tr className="border-b border-gray-200 text-gray-600 text-xs font-semibold uppercase tracking-wide">
                                    <th scope="col" className="px-4 py-3 text-left">Event</th>
                                    <th scope="col" className="px-4 py-3 text-left">Date</th>
                                    <th scope="col" className="px-4 py-3 text-left">Status</th>
                                    <th scope="col" className="px-4 py-3 text-center">Registration</th>
                                    <th scope="col" className="px-4 py-3 text-center">Featured</th>
                                    <th scope="col" className="px-4 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200">
                                {events.map(ev => {
                                    const status = deriveStatus(ev)
                                    const statusCfg = STATUS_CONFIG[status] || STATUS_CONFIG.closed
                                    const isTogglingReg = togglingId === `${ev.id}-is_registration_open`
                                    const isTogglingHL = togglingId === `${ev.id}-is_highlighted`

                                    return (
                                        <tr key={ev.id} className="hover:bg-gray-50 transition-colors duration-100">
                                            <td className="px-4 py-3">
                                                <div className="font-medium text-gray-900 max-w-xs truncate">
                                                    {ev.title}
                                                </div>
                                                {ev.location && (
                                                    <div className="text-sm text-gray-600 mt-0.5">{ev.location}</div>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                                                {formatDate(ev.event_date)}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`badge ${statusCfg.classes}`}>
                                                    {statusCfg.label}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggle(ev, 'is_registration_open')}
                                                    disabled={isTogglingReg}
                                                    aria-pressed={Boolean(ev.is_registration_open)}
                                                    aria-label={`Registration open for ${ev.title}`}
                                                    title={ev.is_registration_open ? 'Click to close registration' : 'Click to open registration'}
                                                    className="btn-icon"
                                                >
                                                    {renderRegistrationIcon(ev, isTogglingReg)}
                                                </button>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggle(ev, 'is_highlighted')}
                                                    disabled={isTogglingHL}
                                                    aria-pressed={Boolean(ev.is_highlighted)}
                                                    aria-label={`Featured: ${ev.title}`}
                                                    title={ev.is_highlighted ? 'Remove featured status' : 'Mark as featured'}
                                                    className="btn-icon"
                                                >
                                                    {renderFeaturedIcon(ev, isTogglingHL)}
                                                </button>
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="flex items-center justify-end gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleEdit(ev)}
                                                        title="Edit event"
                                                        aria-label={`Edit ${ev.title}`}
                                                        className="btn-icon-sm hover:text-primary-700"
                                                    >
                                                        <Pencil className="w-4 h-4" aria-hidden="true" />
                                                    </button>
                                                    {confirmDeleteId === ev.id ? renderDeleteConfirm(ev) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => setConfirmDeleteId(ev.id)}
                                                            title="Delete event"
                                                            aria-label={`Delete ${ev.title}`}
                                                            className="btn-icon-sm hover:text-danger-700 hover:bg-danger-50"
                                                        >
                                                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                    </>
                )}
            </div>

            {/* Form modal */}
            {showModal && (
                <JobFairFormModal
                    event={modalEvent}
                    onClose={() => setShowModal(false)}
                    onSaved={handleSaved}
                />
            )}
        </div>
    )
}

export default JobFairManagementSection
