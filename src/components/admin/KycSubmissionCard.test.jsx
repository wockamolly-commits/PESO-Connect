import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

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
