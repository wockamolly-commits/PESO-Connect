import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../../services/adminKycService', () => ({ getKycFiles: vi.fn() }))

import { KycSubmissionCard } from './KycSubmissionCard'

const base = {
    id: 'sub-1',
    role: 'jobseeker',
    status: 'needs_review',
    email: 'a@b.com',
    first_name: 'Juan',
    surname: 'Dela Cruz',
    id_type: 'philsys',
    checks: {},
    extracted: null,
    reason_code: null,
}

describe('KycSubmissionCard provider details', () => {
    it('shows the provider, liveness score and provider warnings', () => {
        render(<KycSubmissionCard submission={{
            ...base,
            extracted: { full_name: 'JUAN DELA CRUZ', provider: 'gemini', liveness: 0.82, provider_warnings: ['glare on ID', 'low light'] },
        }} />)
        expect(screen.getByText(/Checked by Gemini/)).toBeInTheDocument()
        expect(screen.getByText(/Liveness: 0\.82/)).toBeInTheDocument()
        expect(screen.getByText('glare on ID')).toBeInTheDocument()
        expect(screen.getByText('low light')).toBeInTheDocument()
    })

    it('omits liveness when it is null', () => {
        render(<KycSubmissionCard submission={{ ...base, extracted: { provider: 'gemini', liveness: null } }} />)
        expect(screen.queryByText(/Liveness/)).not.toBeInTheDocument()
    })

    it('labels manual review and handles null extracted', () => {
        render(<KycSubmissionCard submission={{ ...base, reason_code: 'manual_review' }} />)
        expect(screen.getByText('Manual review (no automated check)')).toBeInTheDocument()
        expect(screen.queryByText(/Checked by/)).not.toBeInTheDocument()
    })

    it('labels business review', () => {
        render(<KycSubmissionCard submission={{ ...base, role: 'employer', company_name: 'Acme', reason_code: 'business_review' }} />)
        expect(screen.getByText('Business document needs staff review')).toBeInTheDocument()
    })
})

describe('KycSubmissionCard provider warnings', () => {
    it('renders only string warnings, duplicates included', () => {
        render(<KycSubmissionCard submission={{
            ...base,
            extracted: { provider: 'gemini', provider_warnings: ['glare', 'glare', { bad: 1 }, 42, null] },
        }} />)
        expect(screen.getAllByText('glare')).toHaveLength(2)
        expect(screen.getAllByRole('listitem')).toHaveLength(2)
    })
})

describe('KycSubmissionCard ID expiry on approve', () => {
    const manual = { ...base, id_type: 'drivers_license', reason_code: 'manual_review', extracted: null }

    it('requires an expiry date when none was read and the ID type expires', () => {
        const onApprove = vi.fn()
        render(<KycSubmissionCard submission={manual} onApprove={onApprove} />)
        const input = screen.getByLabelText(/ID expiry date/)
        expect(input).toBeRequired()
        const approve = screen.getByRole('button', { name: /Approve/ })
        expect(approve).toBeDisabled()

        fireEvent.change(input, { target: { value: '2000-01-01' } })
        expect(approve).toBeDisabled()

        fireEvent.change(input, { target: { value: '2099-05-06' } })
        expect(approve).not.toBeDisabled()
        fireEvent.click(approve)
        expect(onApprove).toHaveBeenCalledWith(manual, { idExpiresOn: '2099-05-06' })
    })

    it('asks for no date for a no-expiry ID type', () => {
        const onApprove = vi.fn()
        const sub = { ...manual, id_type: 'philsys' }
        render(<KycSubmissionCard submission={sub} onApprove={onApprove} />)
        expect(screen.queryByLabelText(/ID expiry date/)).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: /Approve/ }))
        expect(onApprove).toHaveBeenCalledWith(sub, undefined)
    })

    it('asks for no date when the checker read one', () => {
        render(<KycSubmissionCard submission={{ ...manual, extracted: { expiry_date: '2030-01-01' } }} />)
        expect(screen.queryByLabelText(/ID expiry date/)).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Approve/ })).not.toBeDisabled()
    })

    it('shows no date input on decided rows', () => {
        render(<KycSubmissionCard submission={{ ...manual, status: 'approved' }} />)
        expect(screen.queryByLabelText(/ID expiry date/)).not.toBeInTheDocument()
    })
})
