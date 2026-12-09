import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }))

vi.mock('../contexts/AuthContext', () => ({ useAuth: () => mockUseAuth() }))
vi.mock('../services/emailService', () => ({ sendEmployerRegistrationEmail: vi.fn() }))

import EmployerRegistration from './EmployerRegistration'

function renderWith(userData) {
    mockUseAuth.mockReturnValue({
        createAccount: vi.fn(),
        saveRegistrationStep: vi.fn(),
        completeRegistration: vi.fn(),
        currentUser: { uid: 'e1' },
        userData,
    })
    return render(
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <EmployerRegistration />
        </MemoryRouter>,
    )
}

beforeEach(() => vi.clearAllMocks())

describe('EmployerRegistration', () => {
    it('no longer renders Verification Documents, even for a saved step past the new end', async () => {
        renderWith({ role: 'employer', registration_complete: false, registration_step: 5, email: 'e@x.com' })
        expect(await screen.findByText(/Agreements/)).toBeInTheDocument()
        expect(screen.queryByText(/Verification Documents/)).toBeNull()
        expect(screen.queryByText(/Government-Issued ID/)).toBeNull()
        expect(screen.queryByText(/Business Permit or Registration Certificate/)).toBeNull()
    })
})
