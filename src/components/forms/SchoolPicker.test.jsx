import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
    resolveFirst(SCHOOLS)
    await Promise.resolve()
    expect(screen.queryByRole('option', { name: 'Negros Occidental High School' })).not.toBeInTheDocument()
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
    await user.click(await screen.findByRole('option', { name: /my school isn't listed/i }))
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
    await user.click(await screen.findByRole('option', { name: /my school isn't listed/i }))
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
    submitSchool.mockRejectedValue(new Error('That school name is too long.'))
    const { onChange } = renderPicker({ value: { school_id: 's1', school_name: 'Negros Occidental High School' } })
    await user.click(await screen.findByRole('option', { name: /my school isn't listed/i }))
    await user.type(screen.getByLabelText(/name of your school/i), 'Something')
    await user.click(screen.getByRole('button', { name: /confirm/i }))
    expect(await screen.findByText('That school name is too long.')).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    expect(requestSchoolVerification).not.toHaveBeenCalled()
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
    expect(screen.getByRole('option', { name: /my school isn't listed/i })).toBeInTheDocument()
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
})
