import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { GraduationCap, Users, AlertTriangle, Loader2, RefreshCw, Search, ChevronRight, ChevronDown } from 'lucide-react'
import { getSchoolHiringStats } from '../../services/schoolService'

const REFRESH_INTERVAL_MS = 60_000

const GROUPS = [
  { id: 'san_carlos', label: 'San Carlos City, Negros Occidental' },
  { id: 'outside', label: 'Outside San Carlos City' },
]

const EMPTY_GROUP_TEXT = 'No hires recorded yet for this group.'

const isVerified = row => row.school_id != null

/**
 * Verified schools of ONE residence group, most hires first. Ties share a rank
 * (competition ranking: 5, 5, 3 -> 1, 1, 3) and are ordered by school name.
 * The "Unverified school" row (school_id null) is never ranked.
 */
export function rankSchools(rows) {
  const sorted = (rows || [])
    .filter(isVerified)
    .sort((a, b) => b.hires - a.hires || a.school_name.localeCompare(b.school_name))
  const ranked = []
  sorted.forEach((row, index) => {
    const tied = index > 0 && sorted[index - 1].hires === row.hires
    ranked.push({ ...row, rank: tied ? ranked[index - 1].rank : index + 1 })
  })
  return ranked
}

/**
 * Totals for ONE residence group. totalHires includes unverified-school hires;
 * schoolsWithHires counts verified schools only.
 */
export function summarize(rows) {
  let totalHires = 0
  let schoolsWithHires = 0
  let unverifiedHires = 0
  for (const row of rows || []) {
    totalHires += row.hires
    if (isVerified(row)) {
      if (row.hires > 0) schoolsWithHires += 1
    } else {
      unverifiedHires += row.hires
    }
  }
  return { totalHires, schoolsWithHires, unverifiedHires }
}

const formatTime = date => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function StatCard({ icon: Icon, label, value, color, bg }) {
  return (
    <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-4 sm:p-5 flex items-center gap-3 sm:gap-4">
      <div className={`w-12 h-12 ${bg} rounded-xl flex items-center justify-center flex-shrink-0`}>
        <Icon className={`w-6 h-6 ${color}`} />
      </div>
      <div className="min-w-0">
        <p className="text-2xl font-bold text-white">{value.toLocaleString()}</p>
        <p className="text-sm font-medium text-slate-300">{label}</p>
      </div>
    </div>
  )
}

function Breakdown({ school }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-300">
        Exact hiring count: <span className="font-semibold text-white">{school.hires}</span>
        {school.people !== school.hires && (
          <span className="text-slate-400"> ({school.people} {school.people === 1 ? 'person' : 'people'})</span>
        )}
      </p>
      <ul className="space-y-1.5">
        {school.breakdown.map((line, i) => (
          <li key={i} className="flex items-start sm:items-center justify-between gap-3 text-sm bg-slate-800/60 border border-slate-700/50 rounded-lg px-3 py-2">
            <span className="min-w-0 break-words sm:truncate text-slate-200">
              {line.job_title || 'Untitled position'}
              <span className="text-slate-500"> at </span>
              {line.employer_name || 'Unknown employer'}
            </span>
            <span className="flex-shrink-0 text-slate-300 font-semibold">
              {line.hires} {line.hires === 1 ? 'hire' : 'hires'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function SchoolHiring({ canManageSchools = false, onOpenSchools }) {
  const [rows, setRows] = useState([])
  const [shownGraduatesOnly, setShownGraduatesOnly] = useState(false) // filter the figures on screen were computed with
  const [graduatesOnly, setGraduatesOnly] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [fetching, setFetching] = useState(true)
  const [error, setError] = useState(null)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [activeGroup, setActiveGroup] = useState('san_carlos')
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState({})

  const requestSeq = useRef(0)
  const graduatesOnlyRef = useRef(graduatesOnly)
  graduatesOnlyRef.current = graduatesOnly
  const tabRefs = useRef({})
  const stoppedRef = useRef(false) // set after a permission failure: no more background refreshes

  // Only the most recent request may update the page; older (slower) responses are dropped.
  const load = useCallback(async ({ manual = true } = {}) => {
    if (manual) stoppedRef.current = false
    else if (stoppedRef.current) return
    const seq = ++requestSeq.current
    const wanted = graduatesOnlyRef.current
    setFetching(true)
    try {
      const data = await getSchoolHiringStats({ graduatesOnly: wanted })
      if (seq !== requestSeq.current) return
      setRows(data)
      setShownGraduatesOnly(wanted)
      setLoaded(true)
      setError(null)
      setRefreshFailed(false)
      setLastUpdated(new Date())
    } catch (err) {
      if (seq !== requestSeq.current) return
      setError(err.message || 'Failed to load school hiring statistics')
      if (err.code === 'permission_denied') {
        // Access was revoked: do not keep showing figures the admin may no longer see.
        stoppedRef.current = true
        setRows([])
        setLoaded(false)
      }
      setRefreshFailed(true)
    } finally {
      if (seq === requestSeq.current) setFetching(false)
    }
  }, [])

  // Initial load, and a refetch whenever the Graduates-only toggle changes.
  useEffect(() => { load({ manual: false }) }, [load, graduatesOnly])

  // Live updates: every 60 s while the tab is visible, and right away when it becomes visible again.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) load({ manual: false })
    }, REFRESH_INTERVAL_MS)
    const onVisibility = () => {
      if (!document.hidden) load({ manual: false })
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      requestSeq.current += 1 // ignore any response that arrives after unmount
    }
  }, [load])

  const groupRows = useMemo(() => {
    const byGroup = {}
    for (const g of GROUPS) byGroup[g.id] = rows.filter(r => r.resident_group === g.id)
    return byGroup
  }, [rows])

  const summaries = useMemo(() => {
    const out = {}
    for (const g of GROUPS) out[g.id] = summarize(groupRows[g.id])
    return out
  }, [groupRows])

  const ranked = useMemo(() => rankSchools(groupRows[activeGroup]), [groupRows, activeGroup])

  if (!loaded) {
    if (!fetching && error) {
      return (
        <div className="flex flex-col items-center justify-center py-20 sm:py-32 px-4 text-center">
          <AlertTriangle className="w-10 h-10 text-amber-400 mb-3" />
          <p className="text-slate-300 font-semibold mb-1">Could not load school hiring</p>
          <p className="text-slate-500 text-sm mb-4 max-w-sm">{error}</p>
          <button onClick={() => load()} className="flex items-center gap-2 px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-medium transition-colors">
            <RefreshCw className="w-4 h-4" /> Retry
          </button>
        </div>
      )
    }
    return (
      <div className="flex items-center justify-center py-24 sm:py-40">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-400" aria-label="Loading school hiring" />
      </div>
    )
  }

  const summary = summaries[activeGroup]
  const query = search.trim().toLowerCase()
  const visible = query ? ranked.filter(s => s.school_name.toLowerCase().includes(query)) : ranked
  const activeLabel = GROUPS.find(g => g.id === activeGroup).label

  const onTabKeyDown = (event, index) => {
    let next = null
    if (event.key === 'ArrowRight') next = (index + 1) % GROUPS.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + GROUPS.length) % GROUPS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = GROUPS.length - 1
    if (next === null) return
    event.preventDefault()
    const id = GROUPS[next].id
    setActiveGroup(id)
    tabRefs.current[id]?.focus()
  }

  const toggleExpanded = key => setExpanded(prev => ({ ...prev, [key]: !prev[key] }))

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <GraduationCap className="w-6 h-6 text-indigo-400 flex-shrink-0" />
            School Hiring
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            Jobseekers hired, ranked by the school they came from.
          </p>
        </div>
        <div className="flex flex-col items-start sm:items-end gap-1 sm:flex-shrink-0">
          <button
            onClick={() => load()}
            className="flex items-center gap-2 px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm transition-colors border border-slate-700"
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
          <p className="text-xs text-slate-500" aria-live="polite">
            {refreshFailed
              ? `Could not refresh. Showing figures from ${formatTime(lastUpdated)}.`
              : `Last updated ${formatTime(lastUpdated)}`}
          </p>
          {fetching && (
            <p role="status" className="flex items-center gap-1.5 text-xs text-indigo-300">
              <Loader2 className="w-3 h-3 animate-spin" /> Refreshing…
            </p>
          )}
        </div>
      </div>

      {/* Graduates only */}
      <div>
        <label className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={graduatesOnly}
            onChange={e => setGraduatesOnly(e.target.checked)}
            className="w-4 h-4 rounded border-slate-600 bg-slate-800 text-indigo-500"
          />
          Graduates only
        </label>
        <p className="text-xs text-slate-500 mt-1">
          Excludes jobseekers who are still studying or did not graduate.
        </p>
        {shownGraduatesOnly !== graduatesOnly && (
          <p className="text-xs text-amber-300 mt-1">
            The figures below are for {shownGraduatesOnly ? 'graduates only' : 'all hires'}.
          </p>
        )}
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="Residence group" className="-mx-4 px-4 sm:mx-0 sm:px-0 flex flex-nowrap sm:flex-wrap gap-2 border-b border-slate-800 overflow-x-auto">
        {GROUPS.map((group, index) => {
          const selected = group.id === activeGroup
          return (
            <button
              key={group.id}
              ref={el => { tabRefs.current[group.id] = el }}
              role="tab"
              id={`school-hiring-tab-${group.id}`}
              aria-label={group.label}
              aria-selected={selected}
              aria-controls={selected ? `school-hiring-panel-${group.id}` : undefined}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveGroup(group.id)}
              onKeyDown={e => onTabKeyDown(e, index)}
              className={`flex-shrink-0 whitespace-nowrap px-3 sm:px-4 py-3 sm:py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                selected ? 'border-indigo-500 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {group.label}
              <span aria-hidden="true" className="ml-2 px-2 py-0.5 rounded-full bg-slate-800 text-xs text-slate-300">
                {summaries[group.id].totalHires.toLocaleString()}
              </span>
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={`school-hiring-panel-${activeGroup}`}
        aria-labelledby={`school-hiring-tab-${activeGroup}`}
        className="space-y-6"
      >
        {summary.totalHires === 0 ? (
          <p className="text-slate-500 text-sm text-center py-12 bg-slate-900 border border-slate-800 rounded-2xl">
            {EMPTY_GROUP_TEXT}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <StatCard icon={Users} label="Total successful hires" value={summary.totalHires} color="text-emerald-400" bg="bg-emerald-500/10" />
              <StatCard icon={GraduationCap} label="Schools with hires" value={summary.schoolsWithHires} color="text-indigo-400" bg="bg-indigo-500/10" />
            </div>

            {summary.unverifiedHires > 0 && (
              <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-sm text-amber-200">
                <p className="font-semibold">Hires from unverified schools: {summary.unverifiedHires}</p>
                <p className="text-amber-300/80 mt-0.5">
                  These are jobseekers whose school has not been verified yet. They are included in the total above but not in the ranking.
                </p>
                {canManageSchools && onOpenSchools && (
                  <button
                    type="button"
                    onClick={onOpenSchools}
                    className="mt-2 py-2 sm:py-0 text-indigo-300 hover:text-indigo-200 underline underline-offset-2"
                  >
                    Review schools
                  </button>
                )}
              </div>
            )}

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h3 className="text-base font-semibold text-white">Schools ranked by hires</h3>
                <div className="relative w-full sm:w-auto">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Search schools"
                    aria-label="Search schools"
                    className="w-full sm:w-auto pl-9 pr-3 py-2.5 sm:py-2 rounded-xl bg-slate-800 border border-slate-700 text-base sm:text-sm text-slate-200 placeholder-slate-500"
                  />
                </div>
              </div>

              {ranked.length === 0 ? (
                <p className="text-slate-500 text-sm text-center py-8">
                  No hires from verified schools yet in this group.
                </p>
              ) : visible.length === 0 ? (
                <p className="text-slate-500 text-sm text-center py-8">No schools match your search.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <caption className="sr-only">Schools ranked by successful hires, {activeLabel}</caption>
                    <thead>
                      <tr className="text-xs uppercase text-slate-500 border-b border-slate-800">
                        <th scope="col" className="py-2 pr-3 w-12 sm:w-16">Rank</th>
                        <th scope="col" className="py-2 pr-3">School</th>
                        <th scope="col" className="py-2 text-right">Hires</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map(school => {
                        const rowKey = `${activeGroup}:${school.school_id}`
                        const isOpen = Boolean(expanded[rowKey])
                        const detailId = `school-hiring-detail-${rowKey}`
                        return [
                          <tr key={school.school_id} className="border-b border-slate-800/60">
                            <td className="py-3 pr-3 font-bold text-slate-400">{school.rank}</td>
                            <td className="py-3 pr-3">
                              <button
                                type="button"
                                aria-expanded={isOpen}
                                aria-controls={detailId}
                                onClick={() => toggleExpanded(rowKey)}
                                className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 py-1 text-left text-slate-200 hover:text-white"
                              >
                                {isOpen ? <ChevronDown className="w-4 h-4 flex-shrink-0" /> : <ChevronRight className="w-4 h-4 flex-shrink-0" />}
                                <span className="font-medium break-words">{school.school_name}</span>
                                {school.school_city && <span className="text-slate-500">({school.school_city})</span>}
                              </button>
                            </td>
                            <td className="py-3 text-right text-slate-200">
                              <span className="font-semibold">{school.hires}</span>
                              {school.people !== school.hires && (
                                <span className="block text-xs text-slate-500">{school.people} {school.people === 1 ? 'person' : 'people'}</span>
                              )}
                            </td>
                          </tr>,
                          isOpen && (
                            <tr key={`${school.school_id}-detail`} className="border-b border-slate-800/60 bg-slate-950/40">
                              <td />
                              <td id={detailId} colSpan={2} className="py-3 pr-3">
                                <Breakdown school={school} />
                              </td>
                            </tr>
                          ),
                        ]
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
