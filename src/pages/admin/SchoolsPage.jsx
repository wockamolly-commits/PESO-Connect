import { useState } from 'react'
import { BarChart3, School } from 'lucide-react'
import SchoolHiring from './SchoolHiring'
import SchoolDirectorySection from '../../components/admin/SchoolDirectorySection'

const HIRING = 'hiring'
const DIRECTORY = 'directory'

/**
 * The admin Schools page: hiring analytics and the school directory in one place.
 * Each tab appears only for an admin with its permission (view_school_hiring,
 * manage_schools); the server enforces both regardless of what is shown here.
 */
export default function SchoolsPage({
    canViewHiring = false,
    canManageSchools = false,
    initialView,
    pendingCount = 0,
    onChanged,
}) {
    const views = [
        canViewHiring && { id: HIRING, label: 'Hiring Analytics', icon: BarChart3 },
        canManageSchools && { id: DIRECTORY, label: 'Directory', icon: School },
    ].filter(Boolean)

    const [view, setView] = useState(() =>
        views.some((v) => v.id === initialView) ? initialView : views[0]?.id
    )
    const [directoryTab, setDirectoryTab] = useState('pending')

    if (views.length === 0) return null
    const active = views.some((v) => v.id === view) ? view : views[0].id

    const openView = (id) => {
        if (id === DIRECTORY && active !== DIRECTORY) setDirectoryTab('pending')
        setView(id)
    }

    // "Review schools" on the analytics: unverified hires come from pending schools,
    // or, with nothing pending, from typed names that are linked to no school.
    const openDirectoryForReview = () => {
        setDirectoryTab(pendingCount > 0 ? 'pending' : 'unlinked')
        setView(DIRECTORY)
    }

    return (
        <div className="animate-fade-in">
            <div className="mb-5">
                <h2 className="text-xl sm:text-2xl font-bold text-white mb-1">Schools</h2>
                <p className="text-slate-400 text-sm">
                    Where hired jobseekers studied, and the school list they choose from.
                </p>
            </div>

            {views.length > 1 && (
                <div role="tablist" aria-label="Schools sections" className="-mx-4 px-4 sm:mx-0 sm:px-0 mb-6 flex items-center gap-2 border-b border-slate-800 overflow-x-auto">
                    {views.map(({ id, label, icon: Icon }) => {
                        const selected = active === id
                        return (
                            <button
                                key={id}
                                type="button"
                                role="tab"
                                id={`schools-tab-${id}`}
                                aria-selected={selected}
                                aria-controls={`schools-panel-${id}`}
                                onClick={() => openView(id)}
                                className={`-mb-px flex flex-shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 sm:px-4 py-3 sm:py-2.5 text-sm font-medium transition-colors ${selected
                                    ? 'border-indigo-400 text-indigo-300'
                                    : 'border-transparent text-slate-400 hover:text-slate-200'
                                    }`}
                            >
                                <Icon className="h-4 w-4" aria-hidden="true" />
                                {label}
                                {id === DIRECTORY && pendingCount > 0 && (
                                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300">
                                        {pendingCount}
                                        <span className="sr-only"> pending</span>
                                    </span>
                                )}
                            </button>
                        )
                    })}
                </div>
            )}

            <div
                role={views.length > 1 ? 'tabpanel' : undefined}
                id={`schools-panel-${active}`}
                aria-labelledby={views.length > 1 ? `schools-tab-${active}` : undefined}
            >
                {active === HIRING ? (
                    <SchoolHiring
                        canManageSchools={canManageSchools}
                        onOpenSchools={canManageSchools ? openDirectoryForReview : undefined}
                    />
                ) : (
                    <SchoolDirectorySection key={directoryTab} initialTab={directoryTab} onChanged={onChanged} />
                )}
            </div>
        </div>
    )
}
