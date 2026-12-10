import { Menu, Shield } from 'lucide-react'
import { isSuperAdmin } from '../../utils/adminPermissions'
import { AdminNotificationBell } from './AdminNotificationBell'

const AdminTopbar = ({
    userData,
    adminAccess,
    notifications,
    unreadCount,
    notificationsLoading,
    onMarkAsRead,
    onMarkAllAsRead,
    onNotificationNavigate,
    onOpenMobileNav,
    mobileNavOpen = false,
}) => {
    const isSuper = isSuperAdmin(adminAccess)

    return (
        <header className="sticky top-0 z-30 flex items-center justify-between px-4 sm:px-6 py-3 bg-white border-b border-gray-200">
            <div className="flex items-center gap-3 min-w-0">
                {onOpenMobileNav && (
                    <button
                        type="button"
                        onClick={onOpenMobileNav}
                        className="btn-icon lg:hidden -ml-2"
                        aria-label="Open menu"
                        aria-controls="admin-sidebar"
                        aria-expanded={mobileNavOpen}
                    >
                        <Menu className="w-5 h-5" />
                    </button>
                )}
                <div className="flex items-center gap-2 lg:hidden min-w-0">
                    <img src="/peso-logo.png" alt="" className="w-8 h-8 object-contain flex-shrink-0" />
                    <span className="font-bold text-gray-900 text-sm tracking-wide truncate">Admin Panel</span>
                </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-4">
                <AdminNotificationBell
                    notifications={notifications}
                    unreadCount={unreadCount}
                    loading={notificationsLoading}
                    onMarkAsRead={onMarkAsRead}
                    onMarkAllAsRead={onMarkAllAsRead}
                    onNavigate={onNotificationNavigate}
                />

                <div
                    className="flex items-center gap-2 pl-3 border-l border-gray-200"
                    role="group"
                    aria-label={`Signed in as ${userData?.name || 'Admin'}, ${isSuper ? 'Super Admin' : 'Sub Admin'}`}
                >
                    <div className="w-8 h-8 bg-primary-50 rounded-lg flex items-center justify-center" aria-hidden="true">
                        <Shield className="w-4 h-4 text-primary-700" />
                    </div>
                    <div className="hidden sm:block">
                        <p className="text-sm font-medium text-gray-900 leading-tight">
                            {userData?.name || 'Admin'}
                        </p>
                        <p className="text-xs text-gray-600 leading-tight">
                            {isSuper ? 'Super Admin' : 'Sub Admin'}
                        </p>
                    </div>
                </div>
            </div>
        </header>
    )
}

export { AdminTopbar }
export default AdminTopbar
