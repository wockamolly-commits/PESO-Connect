// XSS posture: notification title/message are rendered as React text
// children ({n.title}, {n.message}) so any HTML in the payload is
// escaped. Do NOT introduce dangerouslySetInnerHTML here or accept a
// "rich content" field without a sanitizer (DOMPurify) — admin
// notifications carry fields authored by triggers that interpolate
// user-supplied values (company names, rejection reasons, etc.) and
// are a prime XSS sink.
import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
    Bell, CheckCheck, Building2, Users, AlertTriangle,
    ShieldAlert, Flag, UserCog, Loader2,
} from 'lucide-react'

const CATEGORY_CONFIG = {
    user_verification_pending: { icon: Users, color: 'text-amber-700', bg: 'bg-amber-50' },
    job_posting_approval: { icon: Building2, color: 'text-primary-700', bg: 'bg-primary-50' },
    system_alert: { icon: AlertTriangle, color: 'text-danger-700', bg: 'bg-danger-50' },
    user_report: { icon: Flag, color: 'text-orange-700', bg: 'bg-orange-50' },
    application_flagged: { icon: ShieldAlert, color: 'text-rose-700', bg: 'bg-rose-50' },
    admin_account_event: { icon: UserCog, color: 'text-primary-700', bg: 'bg-primary-50' },
}

// Priority is shown as a ring on the category icon (plus screen-reader text)
// rather than a coloured side stripe.
const PRIORITY_STYLE = {
    critical: { ring: 'ring-2 ring-danger-500', label: 'Critical priority' },
    high: { ring: 'ring-2 ring-amber-500', label: 'High priority' },
    medium: { ring: '', label: '' },
    low: { ring: '', label: '' },
}

function timeAgo(dateString) {
    const now = new Date()
    const date = new Date(dateString)
    const seconds = Math.floor((now - date) / 1000)
    if (seconds < 60) return 'just now'
    const minutes = Math.floor(seconds / 60)
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 7) return `${days}d ago`
    return date.toLocaleDateString()
}

const AdminNotificationBell = ({
    notifications = [],
    unreadCount = 0,
    loading,
    onMarkAsRead,
    onMarkAllAsRead,
    onNavigate,
}) => {
    const [open, setOpen] = useState(false)
    const dropdownRef = useRef(null)
    const navigate = useNavigate()

    // Close on outside click or Escape
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
                setOpen(false)
            }
        }
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') setOpen(false)
        }
        if (open) {
            document.addEventListener('mousedown', handleClickOutside)
            document.addEventListener('keydown', handleKeyDown)
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside)
            document.removeEventListener('keydown', handleKeyDown)
        }
    }, [open])

    const handleClick = async (notification) => {
        if (!notification.is_read) {
            await onMarkAsRead(notification.id)
        }
        setOpen(false)

        // Use reference_link for navigation
        if (notification.reference_link) {
            // reference_link is a relative path like /admin?section=employers&tab=pending
            // Parse query params to drive the admin dashboard section/tab
            if (onNavigate) {
                onNavigate(notification)
            } else {
                navigate(notification.reference_link)
            }
        }
    }

    const getIcon = (type) => {
        const config = CATEGORY_CONFIG[type]
        if (!config) return <Bell className="w-4 h-4 text-gray-500" aria-hidden="true" />
        const Icon = config.icon
        return <Icon className={`w-4 h-4 ${config.color}`} aria-hidden="true" />
    }

    return (
        <div className="relative" ref={dropdownRef}>
            {/* Bell button */}
            <button
                type="button"
                onClick={() => setOpen(!open)}
                className={`btn-icon ${open ? 'bg-gray-100 text-gray-900' : ''}`}
                aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
                aria-expanded={open}
                aria-haspopup="true"
            >
                <Bell className="w-5 h-5" aria-hidden="true" />
                {unreadCount > 0 && (
                    <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 bg-danger-600 text-white text-[10px] rounded-full ring-2 ring-white flex items-center justify-center font-bold leading-none tabular" aria-hidden="true">
                        {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                )}
            </button>

            {/* Dropdown */}
            {open && (
                <div
                    className="menu-panel p-0 fixed inset-x-2 top-16 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 mt-2 sm:w-96 z-dropdown overflow-hidden"
                    role="menu"
                    aria-label="Admin notifications"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-gray-200">
                        <h3 className="text-sm font-semibold text-gray-900">Notifications</h3>
                        {unreadCount > 0 && (
                            <button
                                type="button"
                                onClick={() => { onMarkAllAsRead(); }}
                                className="btn-ghost btn-sm -mr-2"
                            >
                                <CheckCheck className="w-4 h-4" aria-hidden="true" />
                                Mark all as read
                            </button>
                        )}
                    </div>

                    {/* List */}
                    <div className="max-h-[min(420px,calc(100dvh-10rem))] overflow-y-auto overscroll-contain">
                        {loading ? (
                            <div className="flex items-center justify-center py-12">
                                <Loader2 className="w-5 h-5 animate-spin text-primary-700" aria-label="Loading notifications" />
                            </div>
                        ) : notifications.length === 0 ? (
                            <div className="py-12 text-center">
                                <Bell className="w-8 h-8 text-gray-400 mx-auto mb-2" aria-hidden="true" />
                                <p className="text-sm text-gray-600">No notifications yet</p>
                            </div>
                        ) : (
                            notifications.map(n => {
                                const config = CATEGORY_CONFIG[n.type]
                                const priority = PRIORITY_STYLE[n.priority] || PRIORITY_STYLE.medium
                                return (
                                    <button
                                        key={n.id}
                                        type="button"
                                        onClick={() => handleClick(n)}
                                        role="menuitem"
                                        className={`w-full text-left px-4 py-3 flex gap-3 border-b border-gray-100 last:border-b-0 transition-colors duration-100 focus-visible:outline-none focus-visible:bg-gray-100 ${
                                            !n.is_read
                                                ? 'bg-primary-50/60 hover:bg-primary-50'
                                                : 'hover:bg-gray-50'
                                        }`}
                                    >
                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${config?.bg || 'bg-gray-100'} ${priority.ring}`}>
                                            {getIcon(n.type)}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            {priority.label && <span className="sr-only">{priority.label}: </span>}
                                            <p className={`text-sm leading-tight ${!n.is_read ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>
                                                {n.title}
                                            </p>
                                            <p className="text-xs text-gray-600 truncate mt-0.5">
                                                {n.message}
                                            </p>
                                            <p className="text-xs text-gray-500 mt-1">
                                                {timeAgo(n.created_at)}
                                            </p>
                                        </div>
                                        {!n.is_read && (
                                            <div className="w-2 h-2 bg-primary-600 rounded-full mt-1.5 flex-shrink-0" aria-hidden="true" />
                                        )}
                                    </button>
                                )
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}

export { AdminNotificationBell }
export default AdminNotificationBell
