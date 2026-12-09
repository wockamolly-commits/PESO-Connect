import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const mockUseAuth = vi.fn()
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => mockUseAuth() }))

const mockGetMyLatestKyc = vi.fn()
vi.mock('../services/kycService', () => ({
  getMyLatestKyc: (...a) => mockGetMyLatestKyc(...a),
}))

vi.mock('../config/supabase', () => {
  const chain = {}
  chain.select = () => chain
  chain.eq = () => chain
  chain.in = () => chain
  chain.then = (res) => res({ data: [], count: 0, error: null })
  return { supabase: { from: () => chain } }
})

import Dashboard from './Dashboard'

const setup = ({ verified = false, role = 'employer', subtype, ...userData }) => {
  mockUseAuth.mockReturnValue({
    userData: { role, subtype, registration_complete: true, ...userData },
    currentUser: { uid: 'u1', email: 'a@b.c' },
    fetchUserData: vi.fn(),
    isVerified: () => verified,
    isEmailVerified: () => true,
    isEmployer: () => role === 'employer',
    isJobseeker: () => subtype === 'jobseeker',
    isAdmin: () => false,
    isHomeowner: () => subtype === 'homeowner',
  })
  return render(<MemoryRouter><Dashboard /></MemoryRouter>)
}

describe('Dashboard KYC banners', () => {
  beforeEach(() => {
    mockUseAuth.mockReset()
    mockGetMyLatestKyc.mockReset()
    mockGetMyLatestKyc.mockResolvedValue(null)
  })

  it('shows legacy deadline banner', () => {
    setup({ verified: true, kyc_status: 'legacy', is_verified: true })
    expect(screen.getByText('Verify your identity by Jan 31 to keep access')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /verify your identity/i })).toHaveAttribute('href', '/verify-identity')
  })

  it('shows the verify prompt for kyc_status none', () => {
    setup({ kyc_status: 'none' })
    expect(screen.getByRole('link', { name: 'Verify your identity' })).toHaveAttribute('href', '/verify-identity')
  })

  it('shows no retry for under_review', () => {
    setup({ kyc_status: 'under_review' })
    expect(screen.getByText('Under review by PESO staff')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('shows rejected message and Retry', async () => {
    mockGetMyLatestKyc.mockResolvedValue({ userMessage: 'ID unreadable.', reasonCode: 'x' })
    setup({ kyc_status: 'rejected' })
    expect(await screen.findByText('Verification failed: ID unreadable.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retry' })).toHaveAttribute('href', '/verify-identity')
  })

  it('never prompts homeowners', () => {
    setup({ role: 'user', subtype: 'homeowner', kyc_status: 'exempt' })
    expect(screen.queryByText(/verify your identity/i)).not.toBeInTheDocument()
  })
})
