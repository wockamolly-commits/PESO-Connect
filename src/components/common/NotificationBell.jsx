import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCircle, XCircle, Briefcase, Send } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import {
    subscribeToNotifications,
    getNotifications,
    markAsRead,
    markAllAsRead
} from '../../services/notificationService'

const STATUS_CONFIG = {
    approved: { icon: CheckCircle, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    verified: { icon: CheckCircle, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    shortlisted: { icon: CheckCircle, color: 'text-primary-700', bg: 'bg-primary-50' },
    hired: { icon: Briefcase, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    rejected: { icon: XCircle, color: 'text-danger-600', bg: 'bg-danger-50' },
    new_application: { icon: Send, color: 'text-primary-700', bg: 'bg-primary-50' },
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

export default function NotificationBell() {
    const { currentUser, userData } = useAuth()
    const navigate = useNavigate()
    const [open, setOpen] = useState(false)
    const [notifications, setNotifications] = useState([])
    const [unreadCount, setUnreadCount] = useState(0)
    const [loading, setLoading] = useState(false)
    const dropdownRef = useRef(null)
    const shouldLoadNotifications = !!currentUser && userData?.registration_complete !== false

    // Subscribe to real-time notifications
    useEffect(() => {
        if (!shouldLoadNotifications) {
            setNotifications([])
            setUnreadCount(0)
            return
        }

        const unsubscribe = subscribeToNotifications(
            currentUser.uid,
            (newNotification) => {
                setNotifications(prev => [newNotification, ...prev].slice(0, 20))
            },
            (count) => {
                setUnreadCount(count)
            }
        )

        return () => unsubscribe()
    }, [currentUser, shouldLoadNotifications])

    // Fetch notifications when dropdown opens
    useEffect(() => {
        if (open && shouldLoadNotifications) {
            setLoading(true)
            getNotifications(currentUser.uid, 10).then(data => {
                setNotifications(data)
                setLoading(false)
            })
        }
    }, [open, currentUser, shouldLoadNotifications])

    // Close dropdown on outside click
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

    const handleNotificationClick = async (notification) => {
        if (!notification.is_read) {
            await markAsRead(notification.id)
            setNotifications(prev =>
                prev.map(n => n.id === notification.id ? { ...n, is_read: true } : n)
            )
            setUnreadCount(prev => Math.max(0, prev - 1))
        }
        setOpen(false)

        // Navigate based on notification type
        if (notification.type === 'new_application' && notification.data?.job_id) {
            navigate(`/employer/jobs/${notification.data.job_id}/applicants`)
        } else if (notification.type === 'application_submitted' && notification.data?.job_id) {
            navigate(`/jobs/${notification.data.job_id}`)
        } else if (notification.type === 'application_status_change') {
            navigate('/my-applications')
        }
    }

    const handleMarkAllRead = async () => {
        if (!currentUser) return
        await markAllAsRead(currentUser.uid)
        setNotifications(prev => prev.map(n => ({ ...n, is_read: true })))
        setUnreadCount(0)
    }

    const getNotificationIcon = (notification) => {
        // Check notification type first, then fall back to data.status
        const config = STATUS_CONFIG[notification.type] || STATUS_CONFIG[notification.data?.status]
        if (config) {
            const Icon = config.icon
            return <Icon className={`w-5 h-5 ${config.color}`} aria-hidden="true" />
        }
        return <Bell className="w-5 h-5 text-gray-500" aria-hidden="true" />
    }

    return (
        <div className="relative" ref={dropdownRef}>
            {/* Bell Button */}
            <button
                type="button"
                onClick={() => setOpen(!open)}
                className="btn-icon"
                aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
                aria-expanded={open}
                aria-haspopup="menu"
            >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[1.25rem] h-5 px-1 bg-danger-600 text-white text-xs rounded-full flex items-center justify-center font-semibold ring-2 ring-white" aria-hidden="true">
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                )}
            </button>

            {/* Dropdown */}
            {open && (
                <div className="menu-panel p-0 fixed inset-x-2 top-16 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 mt-2 sm:w-80 z-dropdown overflow-hidden" role="menu" aria-label="Notifications">
                    {/* Header */}
                    <div className="flex items-center justify-between gap-2 pl-4 pr-2 py-2 border-b border-gray-200">
                        <h3 className="text-sm font-semibold text-gray-900">Notifications</h3>
                        {unreadCount > 0 && (
                            <button
                                type="button"
                                onClick={handleMarkAllRead}
                                className="btn-ghost btn-sm"
                            >
                                Mark all as read
                            </button>
                        )}
                    </div>

                    {/* Notification List */}
                    <div className="max-h-[min(24rem,calc(100dvh-10rem))] overflow-y-auto overscroll-contain p-1">
                        {loading ? (
                            <div className="p-3 space-y-3" aria-busy="true">
                                {[1, 2, 3].map(i => (
                                    <div key={i} className="flex gap-3 animate-pulse">
                                        <div className="w-10 h-10 bg-gray-200 rounded-full flex-shrink-0" />
                                        <div className="flex-1">
                                            <div className="h-4 bg-gray-200 rounded w-3/4 mb-2" />
                                            <div className="h-3 bg-gray-200 rounded w-1/2" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : notifications.length === 0 ? (
                            <div className="p-8 text-center">
                                <Bell className="w-8 h-8 text-gray-400 mx-auto mb-2" aria-hidden="true" />
                                <p className="text-sm text-gray-600">No notifications yet</p>
                            </div>
                        ) : (
                            notifications.map(notification => (
                                <button
                                    key={notification.id}
                                    onClick={() => handleNotificationClick(notification)}
                                    role="menuitem"
                                    type="button"
                                    className={`menu-item items-start gap-3 py-2.5 font-normal ${
                                        !notification.is_read ? 'bg-primary-50/60 hover:bg-primary-50' : ''
                                    }`}
                                >
                                    <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                                        (STATUS_CONFIG[notification.type] || STATUS_CONFIG[notification.data?.status])?.bg || 'bg-gray-100'
                                    }`}>
                                        {getNotificationIcon(notification)}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className={`text-sm ${!notification.is_read ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>
                                            {notification.title}
                                        </p>
                                        <p className="text-xs text-gray-600 truncate">
                                            {notification.message}
                                        </p>
                                        <p className="text-xs text-gray-500 mt-1">
                                            {timeAgo(notification.created_at)}
                                        </p>
                                    </div>
                                    {!notification.is_read && (
                                        <div className="w-2 h-2 bg-primary-600 rounded-full mt-2 flex-shrink-0" aria-hidden="true" />
                                    )}
                                </button>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
