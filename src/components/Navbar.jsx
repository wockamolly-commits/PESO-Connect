import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import {
    Home,
    Briefcase,
    Users,
    Settings,
    LogOut,
    Menu,
    X,
    User,
    Search,
    Shield,
    MessageSquare,
    Bookmark,
    CalendarDays
} from 'lucide-react'
import { useState, useEffect } from 'react'
import { getTotalUnreadCount } from '../services/messagingService'
import NotificationBell from './common/NotificationBell'
import PendingReverificationBadge from './common/PendingReverificationBadge'

const Navbar = () => {
    const { currentUser, userData, logout, isAdmin, isEmployer, isJobseeker, isHomeowner } = useAuth()
    const navigate = useNavigate()
    const location = useLocation()
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
    const [unreadCount, setUnreadCount] = useState(0)
    const shouldLoadRealtimeCounts = !!currentUser && userData?.registration_complete !== false

    useEffect(() => {
        if (!shouldLoadRealtimeCounts) {
            setUnreadCount(0)
            return
        }
        const unsubscribe = getTotalUnreadCount(currentUser.uid, setUnreadCount)
        return () => unsubscribe()
    }, [currentUser, shouldLoadRealtimeCounts])

    // Close the mobile menu whenever the route changes.
    useEffect(() => {
        setMobileMenuOpen(false)
    }, [location.pathname])

    // Escape closes the mobile menu.
    useEffect(() => {
        if (!mobileMenuOpen) return undefined
        const onKeyDown = (event) => {
            if (event.key === 'Escape') setMobileMenuOpen(false)
        }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
    }, [mobileMenuOpen])

    const handleLogout = async () => {
        try {
            await logout()
            navigate('/login')
        } catch (error) {
            console.error('Logout error:', error)
        }
    }

    const navLinks = [
        { path: '/', label: 'Home', icon: Home, public: true },
        { path: '/jobs', label: 'Job Listings', icon: Briefcase, public: true },
        { path: '/job-fairs', label: 'Job Fairs', icon: CalendarDays, public: true },
        { path: '/diagnostic', label: 'Find Workers', icon: Search, public: true },
    ]

    const protectedLinks = [
        ...(isJobseeker() ? [
            { path: '/my-applications', label: 'My Applications', icon: Users },
            { path: '/saved-jobs', label: 'Saved Jobs', icon: Bookmark },
        ] : []),
        ...(isEmployer() ? [
            { path: '/post-job', label: 'Post Job', icon: Briefcase },
            { path: '/my-listings', label: 'My Listings', icon: Users },
        ] : []),
        ...(isAdmin() ? [
            { path: '/admin', label: 'Admin Panel', icon: Shield },
        ] : []),
    ]

    const isActive = (path) => location.pathname === path

    const desktopLinkClass = (path) =>
        `inline-flex items-center min-h-[2.5rem] px-3 xl:px-4 rounded-lg text-sm font-medium whitespace-nowrap transition-colors duration-150 ${isActive(path)
            ? 'bg-primary-50 text-primary-800 font-semibold'
            : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
        }`

    const mobileLinkClass = (path) =>
        `menu-item ${isActive(path) ? 'bg-primary-50 text-primary-800 font-semibold hover:bg-primary-50 hover:text-primary-800' : ''}`

    const mobileIconClass = (path) =>
        `w-5 h-5 ${isActive(path) ? 'text-primary-700' : 'text-gray-500'}`

    return (
        <nav className="bg-white border-b border-gray-200 sticky top-0 z-50">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="flex justify-between items-center h-16 gap-2">
                    {/* Logo */}
                    <div className="flex items-center min-w-0">
                        <Link to="/" aria-label="PESO Connect home" className="flex items-center gap-3 min-w-[44px] min-h-[44px]">
                            <img
                                src="/peso-logo.png"
                                alt="PESO Connect"
                                className="h-9 sm:h-10 w-auto flex-shrink-0"
                            />
                            <span className="text-xl font-bold text-primary-800 hidden xl:block whitespace-nowrap">PESO Connect</span>
                        </Link>
                    </div>

                    {/* Desktop Navigation */}
                    <div className="hidden lg:flex items-center gap-1 min-w-0">
                        {navLinks.map((link) => (
                            <Link
                                key={link.path}
                                to={link.path}
                                aria-current={isActive(link.path) ? 'page' : undefined}
                                className={desktopLinkClass(link.path)}
                            >
                                {link.label}
                            </Link>
                        ))}
                        {currentUser && protectedLinks.map((link) => (
                            <Link
                                key={link.path}
                                to={link.path}
                                aria-current={isActive(link.path) ? 'page' : undefined}
                                className={desktopLinkClass(link.path)}
                            >
                                {link.label}
                            </Link>
                        ))}
                    </div>

                    {/* Right side */}
                    <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
                        {currentUser ? (
                            <>
                                {/* Messages */}
                                <Link to="/messages" aria-label={unreadCount > 0 ? `Messages, ${unreadCount} unread` : 'Messages'} className="btn-icon">
                                    <MessageSquare className="w-5 h-5" />
                                    {unreadCount > 0 && (
                                        <span className="absolute -top-0.5 -right-0.5 min-w-[1.25rem] h-5 px-1 bg-danger-600 text-white text-xs rounded-full flex items-center justify-center font-semibold ring-2 ring-white" aria-hidden="true">
                                            {unreadCount > 9 ? '9+' : unreadCount}
                                        </span>
                                    )}
                                </Link>

                                {/* Notification Bell */}
                                {shouldLoadRealtimeCounts && <NotificationBell />}

                                {/* User Menu */}
                                <div className="flex items-center gap-1 sm:gap-3">
                                    <div className="hidden xl:block text-right max-w-[10rem]">
                                        <p className="text-sm font-semibold text-gray-900 truncate">{userData?.display_name || userData?.full_name || userData?.name || 'User'}</p>
                                        <div className="text-xs text-gray-600 capitalize flex items-center justify-end gap-1 flex-wrap">
                                            {userData?.subtype || userData?.role}
                                            {userData?.is_verified && (
                                                userData?.profile_modified_since_verification
                                                    ? <PendingReverificationBadge variant="compact" />
                                                    : <span className="inline-block w-2 h-2 bg-emerald-500 rounded-full" title="Verified"></span>
                                            )}
                                        </div>
                                    </div>
                                    <Link
                                        to="/dashboard"
                                        aria-label="Dashboard"
                                        className="w-10 h-10 flex-shrink-0 rounded-full flex items-center justify-center overflow-hidden ring-1 ring-gray-200 hover:ring-primary-300 transition-shadow duration-150"
                                    >
                                        {userData?.profile_photo ? (
                                            <img
                                                src={userData.profile_photo}
                                                alt="Profile"
                                                className="w-10 h-10 rounded-full object-cover"
                                            />
                                        ) : (
                                            <div className="w-10 h-10 bg-primary-700 rounded-full flex items-center justify-center text-white font-semibold">
                                                {(userData?.display_name || userData?.full_name || userData?.name)?.charAt(0).toUpperCase() || 'U'}
                                            </div>
                                        )}
                                    </Link>
                                    <Link
                                        to="/settings"
                                        aria-label="Settings"
                                        className="btn-icon hidden lg:inline-flex"
                                        title="Settings"
                                    >
                                        <Settings className="w-5 h-5" />
                                    </Link>
                                    <button
                                        onClick={handleLogout}
                                        aria-label="Logout"
                                        className="btn-icon hidden lg:inline-flex hover:text-danger-700 hover:bg-danger-50"
                                        title="Logout"
                                    >
                                        <LogOut className="w-5 h-5" />
                                    </button>
                                </div>
                            </>
                        ) : (
                            <div className="flex items-center gap-2">
                                <Link to="/login" className="btn-secondary">
                                    Sign In
                                </Link>
                                <Link to="/register" className="btn-primary hidden min-[340px]:inline-flex">
                                    Register
                                </Link>
                            </div>
                        )}

                        {/* Mobile menu button */}
                        <button
                            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
                            aria-expanded={mobileMenuOpen}
                            aria-controls="mobile-nav"
                            className="btn-icon lg:hidden"
                        >
                            {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
                        </button>
                    </div>
                </div>

                {/* Mobile Navigation */}
                {mobileMenuOpen && (
                    <div id="mobile-nav" className="lg:hidden py-3 border-t border-gray-200 max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain animate-fade-in">
                        {currentUser && (
                            <div className="flex items-center gap-3 px-3 py-3 mb-2 rounded-xl bg-gray-50 border border-gray-200">
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-gray-900 truncate">{userData?.display_name || userData?.full_name || userData?.name || 'User'}</p>
                                    <p className="text-xs text-gray-600 capitalize">{userData?.subtype || userData?.role}</p>
                                </div>
                                {userData?.is_verified && (
                                    userData?.profile_modified_since_verification
                                        ? <PendingReverificationBadge variant="compact" />
                                        : <span className="badge badge-success">Verified</span>
                                )}
                            </div>
                        )}
                        <div className="space-y-0.5">
                            {navLinks.map((link) => (
                                <Link
                                    key={link.path}
                                    to={link.path}
                                    onClick={() => setMobileMenuOpen(false)}
                                    aria-current={isActive(link.path) ? 'page' : undefined}
                                    className={mobileLinkClass(link.path)}
                                >
                                    <link.icon className={mobileIconClass(link.path)} />
                                    {link.label}
                                </Link>
                            ))}
                            {currentUser && protectedLinks.map((link) => (
                                <Link
                                    key={link.path}
                                    to={link.path}
                                    onClick={() => setMobileMenuOpen(false)}
                                    aria-current={isActive(link.path) ? 'page' : undefined}
                                    className={mobileLinkClass(link.path)}
                                >
                                    <link.icon className={mobileIconClass(link.path)} />
                                    {link.label}
                                </Link>
                            ))}
                            {!currentUser && (
                                <Link
                                    to="/register"
                                    className="menu-item text-primary-700 hover:bg-primary-50 hover:text-primary-800 min-[340px]:hidden"
                                >
                                    <User className="w-5 h-5 text-primary-700" />
                                    Register
                                </Link>
                            )}
                        </div>
                        {currentUser && (
                            <div className="mt-2 pt-2 border-t border-gray-200 space-y-0.5">
                                <Link
                                    to="/dashboard"
                                    aria-current={isActive('/dashboard') ? 'page' : undefined}
                                    className={mobileLinkClass('/dashboard')}
                                >
                                    <User className={mobileIconClass('/dashboard')} />
                                    Dashboard
                                </Link>
                                <Link
                                    to="/settings"
                                    aria-current={isActive('/settings') ? 'page' : undefined}
                                    className={mobileLinkClass('/settings')}
                                >
                                    <Settings className={mobileIconClass('/settings')} />
                                    Settings
                                </Link>
                                <button
                                    type="button"
                                    onClick={handleLogout}
                                    className="menu-item-danger"
                                >
                                    <LogOut className="w-5 h-5" />
                                    Logout
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </nav>
    )
}

export default Navbar
