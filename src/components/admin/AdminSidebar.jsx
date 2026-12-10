import {
    User, LogOut, ChevronRight, X,
    LayoutDashboard, ClipboardList, ScanFace, Users, UserCog, Settings, Download, RefreshCw, Sparkles, CalendarDays, GraduationCap
} from 'lucide-react'
import { getVisibleAdminSections, isSuperAdmin } from '../../utils/adminPermissions'

const ALL_NAV_ITEMS = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'kyc', label: 'Identity Verification', icon: ScanFace },
    { id: 'jobseekers', label: 'Jobseeker Credentials', icon: Users },
    { id: 'reverification', label: 'Re-verification', icon: RefreshCw },
    { id: 'users', label: 'All Users', icon: ClipboardList },
    { id: 'jobseeker_export', label: 'Jobseeker Export', icon: Download },
    { id: 'skill_insights', label: 'Skill Insights', icon: Sparkles },
    { id: 'schools', label: 'Schools', icon: GraduationCap },
    { id: 'job_fairs', label: 'Job Fairs', icon: CalendarDays },
    { id: 'admin_management', label: 'Admin Management', icon: UserCog },
]

const AdminSidebar = ({ activeSection, sidebarOpen, setSidebarOpen, userData, adminAccess, onLogout, onSectionChange, sectionBadges = {}, mobileOpen = false, onCloseMobile }) => {
    // Below lg the sidebar is an off-canvas drawer that is always full width;
    // the collapsed (icon-only) rail only applies from lg up.
    const hideWhenCollapsed = sidebarOpen ? '' : 'lg:hidden'
    const visibleSectionIds = getVisibleAdminSections(adminAccess)
    const navItems = ALL_NAV_ITEMS.filter(item => visibleSectionIds.includes(item.id))
    const isSuper = isSuperAdmin(adminAccess)

    return (
        <>
        {mobileOpen && (
            <div
                className="fixed inset-0 z-40 bg-gray-950/50 animate-fade-in lg:hidden"
                onClick={onCloseMobile}
                aria-hidden="true"
            />
        )}
        <aside
            id="admin-sidebar"
            className={`w-72 ${sidebarOpen ? 'lg:w-72' : 'lg:w-20'} bg-white border-r border-gray-200 flex flex-col transition-[width,transform] duration-200 ease-out-quart fixed inset-y-0 left-0 z-50 lg:z-40 ${mobileOpen ? 'translate-x-0 shadow-overlay lg:shadow-none' : '-translate-x-full'} lg:translate-x-0`}
        >
            {/* Brand */}
            <div className="p-5 border-b border-gray-200">
                <div className="flex items-center gap-3">
                    <img
                        src="/peso-logo.png"
                        alt="PESO Connect"
                        className="w-12 h-12 flex-shrink-0 object-contain"
                    />
                    <div className={`animate-fade-in flex-1 min-w-0 ${hideWhenCollapsed}`}>
                        <h1 className="font-bold text-gray-900 text-sm tracking-wide">PESO CONNECT</h1>
                        <p className="text-[11px] text-primary-700 font-semibold tracking-widest uppercase">Admin Panel</p>
                    </div>
                    <button
                        type="button"
                        onClick={onCloseMobile}
                        className="btn-icon lg:hidden -mr-2"
                        aria-label="Close menu"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>
            </div>

            {/* Navigation */}
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto overscroll-contain">
                {navItems.map(item => (
                    <button
                        key={item.id}
                        type="button"
                        title={sidebarOpen ? undefined : item.label}
                        onClick={() => onSectionChange(item.id)}
                        aria-current={activeSection === item.id ? 'page' : undefined}
                        className={`w-full flex items-center gap-3 px-3 min-h-[2.75rem] py-2 rounded-control transition-colors duration-150 group ${activeSection === item.id
                                ? 'bg-primary-50 text-primary-800 font-semibold'
                                : 'text-gray-700 font-medium hover:text-gray-900 hover:bg-gray-100 active:bg-gray-200'
                            }`}
                    >
                        <item.icon aria-hidden="true" className={`w-5 h-5 flex-shrink-0 ${activeSection === item.id ? 'text-primary-700' : 'text-gray-500 group-hover:text-gray-700'
                            }`} />
                        <span className={`text-sm text-left ${hideWhenCollapsed}`}>{item.label}</span>
                        {sectionBadges[item.id] > 0 && (
                            <span className={`ml-auto badge badge-warning font-semibold tabular ${hideWhenCollapsed}`}>
                                {sectionBadges[item.id]}
                            </span>
                        )}
                        {activeSection === item.id && !sectionBadges[item.id] && (
                            <ChevronRight aria-hidden="true" className={`w-4 h-4 ml-auto text-primary-700 ${hideWhenCollapsed}`} />
                        )}
                    </button>
                ))}

                {navItems.length === 0 && (
                    <p className={`${hideWhenCollapsed} px-3 py-4 text-sm text-gray-600 text-center`}>No sections accessible</p>
                )}

                <div className="mt-auto pt-2 border-t border-gray-200">
                    <button
                        type="button"
                        title={sidebarOpen ? undefined : 'Account Settings'}
                        onClick={() => onSectionChange('account_settings')}
                        aria-current={activeSection === 'account_settings' ? 'page' : undefined}
                        className={`w-full flex items-center gap-3 px-3 min-h-[2.75rem] py-2 rounded-control transition-colors duration-150 group ${activeSection === 'account_settings'
                                ? 'bg-primary-50 text-primary-800 font-semibold'
                                : 'text-gray-700 font-medium hover:text-gray-900 hover:bg-gray-100 active:bg-gray-200'
                            }`}
                    >
                        <Settings aria-hidden="true" className={`w-5 h-5 flex-shrink-0 ${activeSection === 'account_settings' ? 'text-primary-700' : 'text-gray-500 group-hover:text-gray-700'
                            }`} />
                        <span className={`text-sm ${hideWhenCollapsed}`}>Account Settings</span>
                        {activeSection === 'account_settings' && (
                            <ChevronRight aria-hidden="true" className={`w-4 h-4 ml-auto text-primary-700 ${hideWhenCollapsed}`} />
                        )}
                    </button>
                </div>
            </nav>

            {/* Sidebar toggle */}
            <div className="hidden lg:block p-3 border-t border-gray-200">
                <button
                    type="button"
                    onClick={() => setSidebarOpen(!sidebarOpen)}
                    aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
                    aria-expanded={sidebarOpen}
                    className="btn-ghost btn-sm w-full text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                >
                    {sidebarOpen ? '\u2190 Collapse' : '\u2192'}
                </button>
            </div>

            {/* Admin info & logout */}
            <div className="p-4 border-t border-gray-200">
                <div className={`flex items-center gap-3 ${hideWhenCollapsed}`}>
                        <div className="w-9 h-9 bg-primary-50 rounded-lg flex items-center justify-center flex-shrink-0">
                            <User className="w-4 h-4 text-primary-700" aria-hidden="true" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-gray-900 truncate">{userData?.name || 'Admin'}</p>
                            <p className="text-xs text-gray-600 truncate">
                                {isSuper ? 'Super Admin' : (adminAccess ? 'Sub Admin' : 'Admin')}
                            </p>
                        </div>
                        <button type="button" onClick={onLogout} className="btn-icon hover:text-danger-700 hover:bg-danger-50" title="Logout" aria-label="Logout">
                            <LogOut className="w-4 h-4" />
                        </button>
                </div>
                {!sidebarOpen && (
                    <button type="button" onClick={onLogout} aria-label="Logout" className="btn-icon hidden lg:flex w-full hover:text-danger-700 hover:bg-danger-50" title="Logout">
                        <LogOut className="w-4 h-4" />
                    </button>
                )}
            </div>
        </aside>
        </>
    )
}

export { AdminSidebar }
export default AdminSidebar
