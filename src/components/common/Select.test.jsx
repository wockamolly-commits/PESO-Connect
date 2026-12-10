import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Select from './Select'

const OPTIONS = [
  { value: 'full-time', label: 'Full-time' },
  { value: 'part-time', label: 'Part-time' },
  { value: 'contract', label: 'Contract' },
]

function Controlled({ onChange = () => {}, ...props }) {
  const [value, setValue] = useState('')
  return (
    <>
      <label htmlFor="job-type">Job type</label>
      <Select
        id="job-type"
        options={OPTIONS}
        value={value}
        onChange={(next) => {
          onChange(next)
          setValue(next)
        }}
        placeholder="Any type"
        {...props}
      />
    </>
  )
}

describe('Select', () => {
  it('takes its accessible name from a paired label', () => {
    render(<Controlled />)
    expect(screen.getByRole('combobox', { name: 'Job type' })).toHaveTextContent('Any type')
  })

  it('falls back to the placeholder as its name when unlabelled', () => {
    render(<Select options={OPTIONS} value="" onChange={() => {}} placeholder="All types" />)
    expect(screen.getByRole('combobox', { name: 'All types' })).toBeInTheDocument()
  })

  it('renders the list outside its container and passes the value to onChange', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const { container } = render(<Controlled onChange={onChange} />)

    await user.click(screen.getByRole('combobox', { name: 'Job type' }))
    const listbox = screen.getByRole('listbox')
    expect(container).not.toContainElement(listbox)

    await user.click(screen.getByRole('option', { name: 'Contract' }))
    expect(onChange).toHaveBeenCalledWith('contract')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Job type' })).toHaveTextContent('Contract')
  })

  it('supports arrow keys, Home/End and Enter', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Controlled onChange={onChange} />)
    const trigger = screen.getByRole('combobox', { name: 'Job type' })

    trigger.focus()
    await user.keyboard('{ArrowDown}')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{End}{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('contract')
    expect(trigger).toHaveFocus()

    await user.keyboard('{ArrowDown}{Home}{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('full-time')
  })

  it('closes when clicking outside', async () => {
    const user = userEvent.setup()
    render(
      <>
        <Controlled />
        <button>Elsewhere</button>
      </>,
    )
    await user.click(screen.getByRole('combobox', { name: 'Job type' }))
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }))
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('marks the invalid state for assistive tech', () => {
    render(<Controlled invalid />)
    expect(screen.getByRole('combobox', { name: 'Job type' })).toHaveAttribute('aria-invalid', 'true')
  })

  it('does not open when disabled', async () => {
    const user = userEvent.setup()
    render(<Controlled disabled />)
    await user.click(screen.getByRole('combobox', { name: 'Job type' }))
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })
})
