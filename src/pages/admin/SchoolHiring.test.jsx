import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'

vi.mock('../../services/schoolService', () => ({
  getSchoolHiringStats: vi.fn(),
}))

import { getSchoolHiringStats } from '../../services/schoolService'
import SchoolHiring, { rankSchools, summarize } from './SchoolHiring'

const row = (resident_group, school_id, school_name, hires, extra = {}) => ({
  resident_group,
  school_id,
  school_name,
  school_city: school_id ? 'San Carlos City' : null,
  hires,
  people: hires,
  breakdown: [{ job_title: 'Clerk', employer_name: 'Acme', hires }],
  ...extra,
})

const SAN_CARLOS = 'San Carlos City, Negros Occidental'
const OUTSIDE = 'Outside San Carlos City'

const DATA = [
  row('san_carlos', 'a', 'Alpha College', 5, {
    people: 4,
    breakdown: [
      { job_title: 'Cashier', employer_name: 'Mart', hires: 3 },
      { job_title: null, employer_name: null, hires: 2 },
    ],
  }),
  row('san_carlos', 'b', 'Beta Institute', 3),
  row('san_carlos', null, 'Unverified school', 2),
  row('outside', 'c', 'Gamma University', 4),
]

describe('rankSchools', () => {
  it('orders by hires desc then name, shares ranks on ties, and skips the unverified row', () => {
    const ranked = rankSchools([
      row('g', 'c', 'C', 3),
      row('g', null, 'Unverified school', 9),
      row('g', 'b', 'B', 5),
      row('g', 'a', 'A', 5),
    ])
    expect(ranked.map(r => [r.school_name, r.rank])).toEqual([['A', 1], ['B', 1], ['C', 3]])
  })

  it('handles an empty list and does not mutate its input', () => {
    expect(rankSchools([])).toEqual([])
    const input = [row('g', 'b', 'B', 1), row('g', 'a', 'A', 2)]
    rankSchools(input)
    expect(input.map(r => r.school_name)).toEqual(['B', 'A'])
  })
})

describe('summarize', () => {
  it('totals include unverified hires, schools count verified only', () => {
    expect(summarize([
      row('g', 'a', 'A', 5),
      row('g', 'b', 'B', 3),
      row('g', null, 'Unverified school', 2),
    ])).toEqual({ totalHires: 10, schoolsWithHires: 2, unverifiedHires: 2 })
  })

  it('handles an empty list', () => {
    expect(summarize([])).toEqual({ totalHires: 0, schoolsWithHires: 0, unverifiedHires: 0 })
  })
})

describe('SchoolHiring page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getSchoolHiringStats.mockResolvedValue(DATA)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const renderPage = async (props = {}) => {
    render(<SchoolHiring {...props} />)
    await screen.findByRole('tab', { name: SAN_CARLOS })
  }

  it('shows each group on its own tab with its own total, and nothing is counted twice', async () => {
    await renderPage()
    expect(screen.getByRole('tab', { name: SAN_CARLOS })).toHaveTextContent('10')
    expect(screen.getByRole('tab', { name: OUTSIDE })).toHaveTextContent('4')

    const panel = screen.getByRole('tabpanel')
    expect(within(panel).getByText('Alpha College')).toBeInTheDocument()
    expect(within(panel).queryByText('Gamma University')).not.toBeInTheDocument()
    expect(within(panel).getByText('Total successful hires').previousSibling).toHaveTextContent('10')
    expect(within(panel).getByText('Schools with hires').previousSibling).toHaveTextContent('2')

    fireEvent.click(screen.getByRole('tab', { name: OUTSIDE }))
    const outsidePanel = screen.getByRole('tabpanel')
    expect(within(outsidePanel).getByText('Gamma University')).toBeInTheDocument()
    expect(within(outsidePanel).queryByText('Alpha College')).not.toBeInTheDocument()
    expect(within(outsidePanel).queryByText(/Hires from unverified schools/)).not.toBeInTheDocument()
  })

  it('shows unverified hires on their own line and never in the ranked table', async () => {
    await renderPage()
    expect(screen.getByText('Hires from unverified schools: 2')).toBeInTheDocument()
    const table = screen.getByRole('table')
    expect(within(table).queryByText(/Unverified school/)).not.toBeInTheDocument()
    expect(within(table).getAllByRole('row')).toHaveLength(3) // header + 2 schools
  })

  it('offers a link to Schools only with manage_schools', async () => {
    const onOpenSchools = vi.fn()
    const { unmount } = render(<SchoolHiring canManageSchools onOpenSchools={onOpenSchools} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Review schools' }))
    expect(onOpenSchools).toHaveBeenCalledTimes(1)
    unmount()

    render(<SchoolHiring onOpenSchools={onOpenSchools} />)
    await screen.findByRole('tab', { name: SAN_CARLOS })
    expect(screen.queryByRole('button', { name: 'Review schools' })).not.toBeInTheDocument()
  })

  it('shows true ranks and the people count only when it differs from hires', async () => {
    await renderPage()
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(within(rows[1]).getByText('1')).toBeInTheDocument()
    expect(within(rows[1]).getByText('4 people')).toBeInTheDocument()
    expect(within(rows[2]).getByText('2')).toBeInTheDocument()
    expect(within(rows[2]).queryByText(/people?$/)).not.toBeInTheDocument()
  })

  it('expands a row to show the exact count and breakdown, with fallbacks for null fields', async () => {
    await renderPage()
    const toggle = screen.getByRole('button', { name: /Alpha College/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/Exact hiring count:/)).toHaveTextContent('Exact hiring count: 5')
    expect(screen.getByText(/Cashier/)).toHaveTextContent('Cashier at Mart')
    expect(screen.getByText('3 hires')).toBeInTheDocument()
    expect(screen.getByText(/Untitled position/)).toHaveTextContent('Untitled position at Unknown employer')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/Exact hiring count:/)).not.toBeInTheDocument()
  })

  it('filters by school name without renumbering ranks', async () => {
    await renderPage()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search schools' }), { target: { value: 'beta' } })
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(rows).toHaveLength(2)
    expect(within(rows[1]).getByText('Beta Institute')).toBeInTheDocument()
    expect(within(rows[1]).getByText('2')).toBeInTheDocument() // true rank, not 1
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search schools' }), { target: { value: 'zzz' } })
    expect(screen.getByText('No schools match your search.')).toBeInTheDocument()
  })

  it('moves between tabs with the arrow keys', async () => {
    await renderPage()
    const first = screen.getByRole('tab', { name: SAN_CARLOS })
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    const second = screen.getByRole('tab', { name: OUTSIDE })
    expect(second).toHaveAttribute('aria-selected', 'true')
    expect(second).toHaveFocus()
  })

  it('shows the empty text for a group with no hires', async () => {
    getSchoolHiringStats.mockResolvedValue([row('san_carlos', 'a', 'Alpha College', 1)])
    await renderPage()
    fireEvent.click(screen.getByRole('tab', { name: OUTSIDE }))
    expect(screen.getByText('No hires recorded yet for this group.')).toBeInTheDocument()
  })

  it('re-calls the RPC with graduates only when the box is ticked', async () => {
    await renderPage()
    expect(getSchoolHiringStats).toHaveBeenLastCalledWith({ graduatesOnly: false })
    expect(screen.getByText('Excludes jobseekers who are still studying or did not graduate.')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Graduates only'))
    await waitFor(() => expect(getSchoolHiringStats).toHaveBeenLastCalledWith({ graduatesOnly: true }))
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
  })

  it('keeps old figures while refetching and ignores an out-of-order response', async () => {
    await renderPage()
    let resolveSlow
    getSchoolHiringStats.mockImplementationOnce(() => new Promise(r => { resolveSlow = r }))
    fireEvent.click(screen.getByLabelText('Graduates only')) // slow request for true
    expect(screen.getByRole('status')).toHaveTextContent('Refreshing')
    expect(screen.getByText('Alpha College')).toBeInTheDocument() // old figures still visible

    getSchoolHiringStats.mockResolvedValueOnce([row('san_carlos', 'z', 'Zeta School', 7)])
    fireEvent.click(screen.getByLabelText('Graduates only')) // fast request for false
    await screen.findByText('Zeta School')

    await act(async () => { resolveSlow([row('san_carlos', 'y', 'Stale School', 99)]) })
    expect(screen.queryByText('Stale School')).not.toBeInTheDocument()
    expect(screen.getByText('Zeta School')).toBeInTheDocument()
  })

  it('refetches when Refresh is clicked', async () => {
    await renderPage()
    const before = getSchoolHiringStats.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }))
    await waitFor(() => expect(getSchoolHiringStats.mock.calls.length).toBe(before + 1))
    expect(screen.getByText(/^Last updated/)).toBeInTheDocument()
  })

  it('shows the retry state when the first load fails, and recovers on retry', async () => {
    getSchoolHiringStats.mockRejectedValueOnce(new Error("You don't have permission to view school hiring analytics."))
    render(<SchoolHiring />)
    expect(await screen.findByText("You don't have permission to view school hiring analytics.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }))
    expect(screen.getByLabelText('Loading school hiring')).toBeInTheDocument()
    expect(await screen.findByRole('tab', { name: SAN_CARLOS })).toBeInTheDocument()
  })

  it('gives the tabs their exact names and only wires aria-controls on the selected one', async () => {
    await renderPage()
    const [t1, t2] = screen.getAllByRole('tab')
    expect(t1).toHaveAccessibleName(SAN_CARLOS)
    expect(t2).toHaveAccessibleName(OUTSIDE)
    expect(t1).toHaveAttribute('aria-controls', screen.getByRole('tabpanel').id)
    expect(t2).not.toHaveAttribute('aria-controls')
  })

  it('keeps expansion separate per group for the same school', async () => {
    getSchoolHiringStats.mockResolvedValue([row('san_carlos', 'a', 'Alpha College', 2), row('outside', 'a', 'Alpha College', 1)])
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: /Alpha College/ }))
    expect(screen.getByText(/Exact hiring count:/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: OUTSIDE }))
    expect(screen.getByRole('button', { name: /Alpha College/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('on a failed Graduates-only refetch keeps the old rows, the note and the filter line', async () => {
    await renderPage()
    getSchoolHiringStats.mockRejectedValueOnce(new Error('network'))
    fireEvent.click(screen.getByLabelText('Graduates only'))
    expect(await screen.findByText(/^Could not refresh\. Showing figures from /)).toBeInTheDocument()
    expect(screen.getByText('The figures below are for all hires.')).toBeInTheDocument()
    expect(screen.getByText('Alpha College')).toBeInTheDocument()
  })

  it('keeps the filter line visible while a retry is in flight', async () => {
    await renderPage()
    getSchoolHiringStats.mockRejectedValueOnce(new Error('network'))
    fireEvent.click(screen.getByLabelText('Graduates only'))
    await screen.findByText(/^Could not refresh/)
    getSchoolHiringStats.mockImplementationOnce(() => new Promise(() => {}))
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }))
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByText('The figures below are for all hires.')).toBeInTheDocument()
  })

  it('removes the figures and shows the permission message when a refetch is denied', async () => {
    await renderPage()
    const denied = Object.assign(new Error("You don't have permission to view school hiring analytics."), { code: 'permission_denied' })
    getSchoolHiringStats.mockRejectedValueOnce(denied)
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }))
    expect(await screen.findByText("You don't have permission to view school hiring analytics.")).toBeInTheDocument()
    expect(screen.queryByText('Alpha College')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
  })

  it('stops the timer after a permission failure', async () => {
    vi.useFakeTimers()
    render(<SchoolHiring />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    getSchoolHiringStats.mockRejectedValueOnce(Object.assign(new Error('nope'), { code: 'permission_denied' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    const calls = getSchoolHiringStats.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(180_000) })
    expect(getSchoolHiringStats).toHaveBeenCalledTimes(calls)
  })

  it('removes its visibilitychange listener on unmount', async () => {
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    const { unmount } = render(<SchoolHiring />)
    await screen.findByRole('tab', { name: SAN_CARLOS })
    const handler = add.mock.calls.find(c => c[0] === 'visibilitychange')[1]
    unmount()
    expect(remove).toHaveBeenCalledWith('visibilitychange', handler)
    add.mockRestore()
    remove.mockRestore()
  })

  describe('live updates', () => {
    it('refreshes every 60 s, keeps figures on a failed refresh, and clears the interval on unmount', async () => {
      vi.useFakeTimers()
      const { unmount } = render(<SchoolHiring />)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(getSchoolHiringStats).toHaveBeenCalledTimes(1)
      expect(screen.getByText('Alpha College')).toBeInTheDocument()

      await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
      expect(getSchoolHiringStats).toHaveBeenCalledTimes(2)

      getSchoolHiringStats.mockRejectedValueOnce(new Error('network'))
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
      expect(getSchoolHiringStats).toHaveBeenCalledTimes(3)
      expect(screen.getByText(/^Could not refresh\. Showing figures from /)).toBeInTheDocument()
      expect(screen.getByText('Alpha College')).toBeInTheDocument()

      unmount()
      await act(async () => { await vi.advanceTimersByTimeAsync(180_000) })
      expect(getSchoolHiringStats).toHaveBeenCalledTimes(3)
    })

    it('pauses while the tab is hidden and refreshes when it becomes visible', async () => {
      vi.useFakeTimers()
      let hidden = true
      const spy = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
      render(<SchoolHiring />)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      const initial = getSchoolHiringStats.mock.calls.length

      await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
      expect(getSchoolHiringStats).toHaveBeenCalledTimes(initial)

      hidden = false
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(getSchoolHiringStats).toHaveBeenCalledTimes(initial + 1)
      spy.mockRestore()
    })
  })
})
