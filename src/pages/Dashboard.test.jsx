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

  it('keeps the deadline banner for a legacy user whose KYC attempt was rejected', async () => {
    mockGetMyLatestKyc.mockResolvedValue({ userMessage: 'ID unreadable.', reasonCode: 'x' })
    setup({ verified: true, role: 'user', subtype: 'jobseeker', kyc_status: 'rejected', is_verified: true, kyc_verified_at: null })
    expect(screen.getByText('Verify your identity by Jan 31 to keep access')).toBeInTheDocument()
    expect(await screen.findByText('Verification failed: ID unreadable.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retry' })).toHaveAttribute('href', '/verify-identity')
  })

  it('shows the deadline banner without a verify button while a legacy attempt is under review', () => {
    setup({ verified: true, kyc_status: 'under_review', is_verified: true })
    expect(screen.getByText('Verify your identity by Jan 31 to keep access')).toBeInTheDocument()
    expect(screen.getByText('Under review by PESO staff')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /verify your identity/i })).not.toBeInTheDocument()
  })

  it('shows no deadline banner once KYC has passed', () => {
    setup({ verified: true, kyc_status: 'verified', is_verified: true, kyc_verified_at: '2026-06-01T00:00:00Z' })
    expect(screen.queryByText('Verify your identity by Jan 31 to keep access')).not.toBeInTheDocument()
  })

  it('expired copy points to identity verification, not the PESO office', () => {
    setup({ kyc_status: 'required', employer_status: 'expired' })
    expect(screen.getByText('Annual Verification Expired')).toBeInTheDocument()
    expect(screen.getByText(/verify your identity again to restore full access/i)).toBeInTheDocument()
    expect(screen.queryByText(/PESO office/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Verify your identity' })).toHaveAttribute('href', '/verify-identity')
  })

  it.each(['processing', 'under_review'])('expired with kyc_status %s shows the KYC status instead of the orange panel', (status) => {
    setup({ kyc_status: status, employer_status: 'expired' })
    expect(screen.queryByText('Annual Verification Expired')).not.toBeInTheDocument()
    expect(screen.getByTestId('kyc-status-panel')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /verify your identity/i })).not.toBeInTheDocument()
  })

  it('never prompts homeowners', () => {
    setup({ role: 'user', subtype: 'homeowner', kyc_status: 'exempt' })
    expect(screen.queryByText(/verify your identity/i)).not.toBeInTheDocument()
  })
})
