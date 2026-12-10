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

describe('KycSubmissionCard review reasons', () => {
    it('renders an old-shape row with provider fields without crashing', () => {
        render(<KycSubmissionCard submission={{
            ...base,
            extracted: { provider: 'didit', liveness: 0.9, provider_warnings: ['X'] },
        }} />)
        expect(screen.queryByText(/Checked by/)).not.toBeInTheDocument()
    })

    it('labels manual review and handles null extracted', () => {
        render(<KycSubmissionCard submission={{ ...base, reason_code: 'manual_review' }} />)
        expect(screen.getByText('Manual review (no automated check)')).toBeInTheDocument()
    })

    it('shows plain labels instead of raw codes, keeping the code as a tooltip', () => {
        render(<KycSubmissionCard submission={{
            ...base,
            status: 'rejected',
            id_type: 'drivers_license',
            reason_code: 'id_not_visible',
            extracted: { id_type_detected: 'drivers_license' },
            checks: {
                id_in_selfie: { pass: false },
                qr_decoded: { pass: false, detail: '0 decoded' },
                legible: { pass: true },
            },
        }} />)
        expect(screen.getByText('ID not visible in the selfie')).toHaveAttribute('title', 'id_not_visible')
        expect(screen.queryByText('id_not_visible')).not.toBeInTheDocument()
        expect(screen.getAllByText("Driver's License")).toHaveLength(2)
        expect(screen.getByText('ID visible in selfie')).toBeInTheDocument()
        expect(screen.getByText('Fail')).toHaveClass('text-danger-700')
        // No QR code on the ID is informational, not a red failure.
        expect(screen.getByText('QR code found')).toBeInTheDocument()
        expect(screen.getByText('None')).toHaveClass('text-gray-600')
        expect(screen.getByText('Photos readable')).toBeInTheDocument()
    })

    it('labels business review', () => {
        render(<KycSubmissionCard submission={{ ...base, role: 'employer', company_name: 'Acme', reason_code: 'business_review' }} />)
        expect(screen.getByText('Business document needs staff review')).toBeInTheDocument()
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
