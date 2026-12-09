import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useState } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../services/schoolService', () => ({
  listSchools: vi.fn(),
  getSchool: vi.fn(),
  submitSchool: vi.fn(),
  requestSchoolVerification: vi.fn(),
}))

import { listSchools, getSchool, submitSchool, requestSchoolVerification } from '../../services/schoolService'
import { SchoolPicker } from './SchoolPicker'

const SCHOOLS = [
  { id: 's1', name: 'Negros Occidental High School', level: 'secondary' },
  { id: 's2', name: 'Carlos Hilado Memorial State University', level: 'tertiary' },
]

function renderPicker(props = {}) {
  const onChange = vi.fn()
  const utils = render(
    <SchoolPicker
      value={{ school_id: null, school_name: '' }}
      defaultProvince="Negros Occidental"
      defaultCity="San Carlos City"
      onChange={onChange}
      {...props}
    />
  )
  return { onChange, ...utils }
}

beforeEach(() => {
  vi.resetAllMocks()
  listSchools.mockResolvedValue(SCHOOLS)
  requestSchoolVerification.mockResolvedValue(undefined)
})

describe('SchoolPicker', () => {
  it('strips the appended province from a legacy city and loads that city', async () => {
    renderPicker({ defaultCity: 'San Carlos City, Negros Occidental' })
    expect(screen.getByLabelText(/city/i)).toHaveValue('San Carlos City')
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
    expect(listSchools).toHaveBeenCalledWith('Negros Occidental', 'San Carlos City')
  })

  it('leaves the city unselected when it is unknown', async () => {
    renderPicker({ defaultCity: 'Atlantis' })
    expect(screen.getByLabelText(/city/i)).toHaveValue('')
    expect(listSchools).not.toHaveBeenCalled()
  })

  it('reloads the list when the city changes', async () => {
    const user = userEvent.setup()
    renderPicker()
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
    await user.selectOptions(screen.getByLabelText(/city/i), 'Bacolod City')
    await waitFor(() => expect(listSchools).toHaveBeenLastCalledWith('Negros Occidental', 'Bacolod City'))
  })

  it('ignores out-of-order responses', async () => {
    const user = userEvent.setup()
    let resolveFirst
    listSchools
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r }))
      .mockResolvedValueOnce([{ id: 's9', name: 'Bacolod School', level: 'secondary' }])
    renderPicker()
    await user.selectOptions(screen.getByLabelText(/city/i), 'Bacolod City')
    await screen.findByRole('option', { name: 'Bacolod School' })
    await act(async () => { resolveFirst(SCHOOLS) })
    expect(screen.queryByRole('option', { name: 'Negros Occidental High School' })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Bacolod School' })).toBeInTheDocument()
  })

  it('filters the list as the user types, case-insensitively', async () => {
    const user = userEvent.setup()
    renderPicker()
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
    await user.type(screen.getByLabelText(/search schools/i), 'HILADO')
    expect(screen.queryByRole('option', { name: 'Negros Occidental High School' })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Carlos Hilado Memorial State University' })).toBeInTheDocument()
  })

  it('emits the official id and name when a school is chosen', async () => {
    const user = userEvent.setup()
    const { onChange } = renderPicker()
    await user.click(await screen.findByRole('option', { name: 'Carlos Hilado Memorial State University' }))
    expect(onChange).toHaveBeenCalledWith({
      school_id: 's2',
      school_name: 'Carlos Hilado Memorial State University',
    })
  })

  it('submits a typed school and emits the returned row', async () => {
    const user = userEvent.setup()
    submitSchool.mockResolvedValue({ id: 'new1', name: 'Tanon College', status: 'pending' })
    const { onChange } = renderPicker()
    await user.click(await screen.findByRole('button', { name: /my school isn't listed/i }))
    await user.type(screen.getByLabelText(/name of your school/i), 'tanon college')
    await user.click(screen.getByRole('button', { name: /confirm/i }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ school_id: 'new1', school_name: 'Tanon College' }))
    expect(submitSchool).toHaveBeenCalledWith({
      name: 'tanon college',
      province: 'Negros Occidental',
      city: 'San Carlos City',
    })
    expect(requestSchoolVerification).toHaveBeenCalledWith('new1')
    expect(await screen.findByText("We're checking this school. You can continue.")).toBeInTheDocument()
  })

  it('treats an already approved result as a normal pick', async () => {
    const user = userEvent.setup()
    submitSchool.mockResolvedValue({ id: 's1', name: 'Negros Occidental High School', status: 'approved' })
    const { onChange } = renderPicker()
    await user.click(await screen.findByRole('button', { name: /my school isn't listed/i }))
    await user.type(screen.getByLabelText(/name of your school/i), 'negros occidental high school')
    await user.click(screen.getByRole('button', { name: /confirm/i }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({
      school_id: 's1',
      school_name: 'Negros Occidental High School',
    }))
    expect(requestSchoolVerification).not.toHaveBeenCalled()
    expect(screen.queryByText(/we're checking this school/i)).not.toBeInTheDocument()
  })

  it('shows the submit error and leaves the previous value', async () => {
    const user = userEvent.setup()
    submitSchool.mockRejectedValue(Object.assign(new Error('That school name is too long.'), { userFacing: true }))
    const { onChange } = renderPicker({ value: { school_id: 's1', school_name: 'Negros Occidental High School' } })
    await user.click(await screen.findByRole('button', { name: /my school isn't listed/i }))
    await user.type(screen.getByLabelText(/name of your school/i), 'Something')
    await user.click(screen.getByRole('button', { name: /confirm/i }))
    expect(await screen.findByText('That school name is too long.')).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    expect(requestSchoolVerification).not.toHaveBeenCalled()
  })

  it('reports a failed submission with the typed name via onSubmitError', async () => {
    const user = userEvent.setup()
    submitSchool.mockRejectedValue(new TypeError('network down'))
    const onSubmitError = vi.fn()
    const { onChange } = renderPicker({ onSubmitError })
    await user.click(await screen.findByRole('button', { name: /my school isn't listed/i }))
    await user.type(screen.getByLabelText(/name of your school/i), '  Tanon College  ')
    await user.click(screen.getByRole('button', { name: /confirm/i }))
    await waitFor(() => expect(onSubmitError).toHaveBeenCalledWith('Tanon College'))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('does not call onSubmitError for a user-facing validation error or a success', async () => {
    const user = userEvent.setup()
    const onSubmitError = vi.fn()
    submitSchool.mockRejectedValueOnce(Object.assign(new Error('That school name is too long.'), { userFacing: true }))
    submitSchool.mockResolvedValueOnce({ id: 'new1', name: 'Tanon College', status: 'pending' })
    const { onChange } = renderPicker({ onSubmitError })
    await user.click(await screen.findByRole('button', { name: /my school isn't listed/i }))
    await user.type(screen.getByLabelText(/name of your school/i), 'Tanon College')
    await user.click(screen.getByRole('button', { name: /confirm/i }))
    expect(await screen.findByText('That school name is too long.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /confirm/i }))
    await waitFor(() => expect(onChange).toHaveBeenCalled())
    expect(onSubmitError).not.toHaveBeenCalled()
  })

  it("loads the school's own city via getSchool when only school_id is given", async () => {
    getSchool.mockResolvedValue({
      id: 's1', name: 'Negros Occidental High School', province: 'Negros Occidental', city: 'Bacolod City', status: 'approved',
    })
    renderPicker({
      value: { school_id: 's1', school_name: 'Negros Occidental High School' },
      defaultProvince: undefined,
      defaultCity: undefined,
    })
    await waitFor(() => expect(screen.getByLabelText(/city/i)).toHaveValue('Bacolod City'))
    expect(getSchool).toHaveBeenCalledWith('s1')
    await waitFor(() => expect(listSchools).toHaveBeenCalledWith('Negros Occidental', 'Bacolod City'))
  })

  it('asks a legacy value to be re-selected and keeps the old text visible', async () => {
    renderPicker({ value: { school_id: null, school_name: 'Old Typed School' } })
    expect(screen.getByText('Please select your school from the list')).toBeInTheDocument()
    expect(screen.getByText('Old Typed School')).toBeInTheDocument()
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
  })

  it('shows a failure message with retry, and still offers the fallback', async () => {
    const user = userEvent.setup()
    listSchools.mockRejectedValueOnce(new Error('x'))
    renderPicker()
    expect(await screen.findByText("We couldn't load schools for this city.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /my school isn't listed/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /retry/i }))
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
    expect(listSchools).toHaveBeenCalledTimes(2)
  })

  it('associates the error text with the school field', async () => {
    renderPicker({ error: 'School is required' })
    const list = await screen.findByRole('listbox')
    const err = screen.getByText('School is required')
    expect(list.getAttribute('aria-describedby')).toContain(err.id)
    expect(within(document.body).getByLabelText(/search schools/i)).toBeInTheDocument()
  })

  it('keeps the chosen province when a saved school exists, without another lookup', async () => {
    const user = userEvent.setup()
    renderPicker({ value: { school_id: 's1', school_name: 'Negros Occidental High School' } })
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
    await user.selectOptions(screen.getByLabelText(/province/i), 'Cebu')
    expect(screen.getByLabelText(/province/i)).toHaveValue('Cebu')
    expect(screen.getByLabelText(/city/i)).toHaveValue('')
    await user.selectOptions(screen.getByLabelText(/province/i), 'Negros Occidental')
    await user.selectOptions(screen.getByLabelText(/city/i), '')
    expect(screen.getByLabelText(/city/i)).toHaveValue('')
    expect(getSchool).not.toHaveBeenCalled()
  })

  it('follows defaults that arrive after mount until the user interacts', async () => {
    const user = userEvent.setup()
    const { rerender, onChange } = renderPicker({ defaultProvince: undefined, defaultCity: undefined })
    expect(screen.getByLabelText(/city/i)).toHaveValue('')
    rerender(<SchoolPicker value={{ school_id: null, school_name: '' }} defaultProvince="Negros Occidental" defaultCity="Bacolod City" onChange={onChange} />)
    await waitFor(() => expect(screen.getByLabelText(/city/i)).toHaveValue('Bacolod City'))
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
    await user.selectOptions(screen.getByLabelText(/city/i), 'San Carlos City')
    rerender(<SchoolPicker value={{ school_id: null, school_name: '' }} defaultProvince="Negros Occidental" defaultCity="Bago City" onChange={onChange} />)
    expect(screen.getByLabelText(/city/i)).toHaveValue('San Carlos City')
  })

  it('looks up the location of a school_id that arrives after mount', async () => {
    getSchool.mockResolvedValue({ id: 's1', name: 'X', province: 'Negros Occidental', city: 'Bacolod City', status: 'approved' })
    const { rerender, onChange } = renderPicker({ defaultProvince: undefined, defaultCity: undefined })
    expect(getSchool).not.toHaveBeenCalled()
    rerender(<SchoolPicker value={{ school_id: 's1', school_name: 'X' }} onChange={onChange} />)
    await waitFor(() => expect(screen.getByLabelText(/city/i)).toHaveValue('Bacolod City'))
    expect(getSchool).toHaveBeenCalledTimes(1)
  })

  it('offers the not-listed button while loading', async () => {
    listSchools.mockImplementation(() => new Promise(() => {}))
    renderPicker()
    expect(await screen.findByText(/loading schools/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /my school isn't listed/i })).toBeInTheDocument()
  })

  it('supports keyboard navigation and selection in the list', async () => {
    const user = userEvent.setup()
    const { onChange } = renderPicker()
    const first = await screen.findByRole('option', { name: 'Negros Occidental High School' })
    const second = screen.getByRole('option', { name: 'Carlos Hilado Memorial State University' })
    expect(first).toHaveAttribute('tabindex', '0')
    expect(second).toHaveAttribute('tabindex', '-1')
    first.focus()
    await user.keyboard('{ArrowDown}')
    expect(second).toHaveFocus()
    await user.keyboard('{Home}')
    expect(first).toHaveFocus()
    await user.keyboard('{End}')
    expect(second).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledWith({ school_id: 's2', school_name: 'Carlos Hilado Memorial State University' })
  })

  it('opens the not-listed form from the keyboard', async () => {
    const user = userEvent.setup()
    renderPicker()
    const button = await screen.findByRole('button', { name: /my school isn't listed/i })
    button.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByLabelText(/name of your school/i)).toBeInTheDocument()
  })

  it('does not submit a surrounding form on Enter, and Enter confirms the typed school', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn((e) => e.preventDefault())
    submitSchool.mockResolvedValue({ id: 'new1', name: 'Tanon College', status: 'pending' })
    const onChange = vi.fn()
    render(
      <form onSubmit={onSubmit}>
        <SchoolPicker value={{ school_id: null, school_name: '' }} defaultProvince="Negros Occidental" defaultCity="San Carlos City" onChange={onChange} />
      </form>
    )
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
    await user.type(screen.getByLabelText(/search schools/i), 'hilado{Enter}')
    expect(onChange).toHaveBeenCalledWith({ school_id: 's2', school_name: 'Carlos Hilado Memorial State University' })
    await user.click(screen.getByRole('button', { name: /my school isn't listed/i }))
    await user.type(screen.getByLabelText(/name of your school/i), 'Tanon College{Enter}')
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ school_id: 'new1', school_name: 'Tanon College' }))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('does nothing on Enter in search when several schools match', async () => {
    const user = userEvent.setup()
    const { onChange } = renderPicker()
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
    await user.type(screen.getByLabelText(/search schools/i), 'o{Enter}')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('ignores picks while a submission is in flight', async () => {
    const user = userEvent.setup()
    let resolveSubmit
    submitSchool.mockImplementation(() => new Promise((r) => { resolveSubmit = r }))
    const { onChange } = renderPicker()
    await user.click(await screen.findByRole('button', { name: /my school isn't listed/i }))
    await user.type(screen.getByLabelText(/name of your school/i), 'Tanon College')
    await user.click(screen.getByRole('button', { name: /confirm/i }))
    await user.click(screen.getByRole('option', { name: 'Carlos Hilado Memorial State University' }))
    expect(onChange).not.toHaveBeenCalled()
    await act(async () => { resolveSubmit({ id: 'new1', name: 'Tanon College', status: 'pending' }) })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ school_id: 'new1', school_name: 'Tanon College' })
  })

  it('shows a generic message for non-service errors', async () => {
    const user = userEvent.setup()
    submitSchool.mockRejectedValue(new TypeError('x is undefined'))
    renderPicker()
    await user.click(await screen.findByRole('button', { name: /my school isn't listed/i }))
    await user.type(screen.getByLabelText(/name of your school/i), 'Tanon College')
    await user.click(screen.getByRole('button', { name: /confirm/i }))
    expect(await screen.findByText("We couldn't save your school right now. Please try again.")).toBeInTheDocument()
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument()
  })

  it('associates the error with the city select when no city is chosen', () => {
    renderPicker({ defaultCity: undefined, error: 'School is required' })
    const err = screen.getByText('School is required')
    expect(screen.getByLabelText(/city/i).getAttribute('aria-describedby')).toContain(err.id)
  })

  it('derives the location from getSchool exactly once under StrictMode', async () => {
    getSchool.mockResolvedValue({ id: 's1', name: 'X', province: 'Negros Occidental', city: 'Bacolod City', status: 'approved' })
    render(
      <StrictMode>
        <SchoolPicker value={{ school_id: 's1', school_name: 'X' }} onChange={vi.fn()} />
      </StrictMode>
    )
    await waitFor(() => expect(screen.getByLabelText(/city/i)).toHaveValue('Bacolod City'))
    expect(screen.getByLabelText(/province/i)).toHaveValue('Negros Occidental')
    expect(getSchool).toHaveBeenCalledTimes(1)
  })

  it('ignores a lookup that settles after the user touched the selectors', async () => {
    const user = userEvent.setup()
    let resolveLookup
    getSchool.mockImplementation(() => new Promise((r) => { resolveLookup = r }))
    renderPicker({ value: { school_id: 's1', school_name: 'X' }, defaultProvince: undefined, defaultCity: undefined })
    await user.selectOptions(screen.getByLabelText(/province/i), 'Cebu')
    await act(async () => {
      resolveLookup({ id: 's1', name: 'X', province: 'Negros Occidental', city: 'Bacolod City', status: 'approved' })
    })
    expect(screen.getByLabelText(/province/i)).toHaveValue('Cebu')
  })

  it('re-enables following the parent when a different school_id is swapped in', async () => {
    const user = userEvent.setup()
    getSchool.mockResolvedValue({ id: 's7', name: 'Y', province: 'Negros Occidental', city: 'Bacolod City', status: 'approved' })
    const onChange = vi.fn()
    const { rerender } = render(
      <SchoolPicker value={{ school_id: 's1', school_name: 'X' }} defaultProvince="Negros Occidental" defaultCity="San Carlos City" onChange={onChange} />
    )
    await screen.findByRole('option', { name: 'Negros Occidental High School' })
    await user.selectOptions(screen.getByLabelText(/city/i), 'Bacolod City')
    expect(screen.getByLabelText(/city/i)).toHaveValue('Bacolod City')
    rerender(
      <SchoolPicker value={{ school_id: 's7', school_name: 'Y' }} defaultProvince="Negros Occidental" defaultCity="Bago City" onChange={onChange} />
    )
    await waitFor(() => expect(screen.getByLabelText(/city/i)).toHaveValue('Bago City'))
  })

  it('does not treat a school_id the picker just emitted as a parent swap', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const { rerender } = render(
      <SchoolPicker value={{ school_id: null, school_name: '' }} defaultProvince="Negros Occidental" defaultCity="San Carlos City" onChange={onChange} />
    )
    await user.selectOptions(screen.getByLabelText(/city/i), 'Bacolod City')
    await user.click(await screen.findByRole('option', { name: 'Carlos Hilado Memorial State University' }))
    rerender(
      <SchoolPicker value={{ school_id: 's2', school_name: 'Carlos Hilado Memorial State University' }} defaultProvince="Negros Occidental" defaultCity="San Carlos City" onChange={onChange} />
    )
    expect(screen.getByLabelText(/city/i)).toHaveValue('Bacolod City')
    expect(getSchool).not.toHaveBeenCalled()
  })

  describe('after the school check settles', () => {
    // A parent that stores what the picker emits, like the real forms do.
    function Harness({ onChange, initial = { school_id: null, school_name: '' } }) {
      const [value, setValue] = useState(initial)
      return (
        <>
          <SchoolPicker
            value={value}
            defaultProvince="Negros Occidental"
            defaultCity="San Carlos City"
            onChange={(next) => { onChange(next); setValue(next) }}
          />
          <button type="button" onClick={() => setValue({ school_id: null, school_name: '' })}>clear value</button>
        </>
      )
    }

    async function submitTyped(user, typed = 'st. zzyzx academy') {
      await user.click(await screen.findByRole('button', { name: /my school isn't listed/i }))
      await user.type(screen.getByLabelText(/name of your school/i), typed)
      await user.click(screen.getByRole('button', { name: /confirm/i }))
    }

    function deferredVerification() {
      let settle
      requestSchoolVerification.mockReturnValue(new Promise((resolve) => { settle = resolve }))
      return () => act(async () => { settle() })
    }

    it('re-emits the official name when the checker approved and renamed the school', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      submitSchool.mockResolvedValue({ id: 'new1', name: 'St. Zzyzx Academy', status: 'pending' })
      const settle = deferredVerification()
      getSchool.mockResolvedValue({ id: 'new1', name: 'Saint Zzyzx Academy', province: 'Negros Occidental', city: 'San Carlos City', status: 'approved' })
      render(<Harness onChange={onChange} />)
      await submitTyped(user)
      await waitFor(() => expect(onChange).toHaveBeenCalledWith({ school_id: 'new1', school_name: 'St. Zzyzx Academy' }))
      expect(screen.getByText("We're checking this school. You can continue.")).toBeInTheDocument()
      expect(getSchool).not.toHaveBeenCalled()

      await settle()
      await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ school_id: 'new1', school_name: 'Saint Zzyzx Academy' }))
      expect(getSchool).toHaveBeenCalledWith('new1')
      expect(onChange).toHaveBeenCalledTimes(2)
      expect(screen.getByText('Saint Zzyzx Academy')).toBeInTheDocument()
      expect(screen.queryByText(/we're checking this school/i)).not.toBeInTheDocument()
    })

    it('re-emits the surviving school when the typed one was merged into it', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      submitSchool.mockResolvedValue({ id: 'new1', name: 'Zzyzx Tech', status: 'pending' })
      const settle = deferredVerification()
      getSchool.mockResolvedValue({ id: 'survivor', name: 'Zzyzx Technical Institute', province: 'Negros Occidental', city: 'San Carlos City', status: 'approved' })
      render(<Harness onChange={onChange} />)
      await submitTyped(user, 'zzyzx tech')
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
      await settle()
      await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ school_id: 'survivor', school_name: 'Zzyzx Technical Institute' }))
      expect(screen.queryByText(/we're checking this school/i)).not.toBeInTheDocument()
      // the id the picker emitted itself is not looked up again as a parent swap
      expect(getSchool).toHaveBeenCalledTimes(1)
      expect(screen.getByLabelText(/city/i)).toHaveValue('San Carlos City')
    })

    it('clears the notice without emitting again when the school was approved under the same name', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      submitSchool.mockResolvedValue({ id: 'new1', name: 'St. Zzyzx Academy', status: 'pending' })
      const settle = deferredVerification()
      getSchool.mockResolvedValue({ id: 'new1', name: 'St. Zzyzx Academy', province: 'Negros Occidental', city: 'San Carlos City', status: 'approved' })
      render(<Harness onChange={onChange} />)
      await submitTyped(user)
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
      await settle()
      await waitFor(() => expect(screen.queryByText(/we're checking this school/i)).not.toBeInTheDocument())
      expect(onChange).toHaveBeenCalledTimes(1)
    })

    it('keeps the notice and the value while the school is still pending', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      submitSchool.mockResolvedValue({ id: 'new1', name: 'St. Zzyzx Academy', status: 'pending' })
      const settle = deferredVerification()
      getSchool.mockResolvedValue({ id: 'new1', name: 'St. Zzyzx Academy', province: 'Negros Occidental', city: 'San Carlos City', status: 'pending' })
      render(<Harness onChange={onChange} />)
      await submitTyped(user)
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
      await settle()
      await waitFor(() => expect(getSchool).toHaveBeenCalledWith('new1'))
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(screen.getByText("We're checking this school. You can continue.")).toBeInTheDocument()
    })

    it('does not overwrite a different school the user picked in the meantime', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      submitSchool.mockResolvedValue({ id: 'new1', name: 'St. Zzyzx Academy', status: 'pending' })
      const settle = deferredVerification()
      getSchool.mockResolvedValue({ id: 'new1', name: 'Saint Zzyzx Academy', province: 'Negros Occidental', city: 'San Carlos City', status: 'approved' })
      render(<Harness onChange={onChange} />)
      await submitTyped(user)
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
      await user.click(screen.getByRole('option', { name: 'Negros Occidental High School' }))
      expect(onChange).toHaveBeenLastCalledWith({ school_id: 's1', school_name: 'Negros Occidental High School' })
      await settle()
      await waitFor(() => expect(getSchool).toHaveBeenCalledWith('new1'))
      expect(onChange).toHaveBeenCalledTimes(2)
      expect(onChange).toHaveBeenLastCalledWith({ school_id: 's1', school_name: 'Negros Occidental High School' })
    })

    it('does not emit when the parent cleared the value in the meantime', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      submitSchool.mockResolvedValue({ id: 'new1', name: 'St. Zzyzx Academy', status: 'pending' })
      const settle = deferredVerification()
      getSchool.mockResolvedValue({ id: 'new1', name: 'Saint Zzyzx Academy', province: 'Negros Occidental', city: 'San Carlos City', status: 'approved' })
      render(<Harness onChange={onChange} />)
      await submitTyped(user)
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
      await user.click(screen.getByRole('button', { name: 'clear value' }))
      await settle()
      await waitFor(() => expect(getSchool).toHaveBeenCalledWith('new1'))
      expect(onChange).toHaveBeenCalledTimes(1)
    })

    it('leaves everything as it is when the re-read fails', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      submitSchool.mockResolvedValue({ id: 'new1', name: 'St. Zzyzx Academy', status: 'pending' })
      const settle = deferredVerification()
      getSchool.mockRejectedValue(new Error('network'))
      render(<Harness onChange={onChange} />)
      await submitTyped(user)
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
      await settle()
      await waitFor(() => expect(getSchool).toHaveBeenCalledWith('new1'))
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(screen.getByText("We're checking this school. You can continue.")).toBeInTheDocument()
    })

    it('does nothing after the picker is unmounted', async () => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      submitSchool.mockResolvedValue({ id: 'new1', name: 'St. Zzyzx Academy', status: 'pending' })
      const settle = deferredVerification()
      getSchool.mockResolvedValue({ id: 'new1', name: 'Saint Zzyzx Academy', province: 'Negros Occidental', city: 'San Carlos City', status: 'approved' })
      const { unmount } = render(<Harness onChange={onChange} />)
      await submitTyped(user)
      await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
      unmount()
      await settle()
      await act(async () => {})
      expect(onChange).toHaveBeenCalledTimes(1)
    })
  })
})
