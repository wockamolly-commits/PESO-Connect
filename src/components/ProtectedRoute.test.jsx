import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import ProtectedRoute from './ProtectedRoute'

// Mock useAuth - we'll change return values per test
const mockUseAuth = vi.fn()
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}))

const mockGetMyLatestKyc = vi.fn()
vi.mock('../services/kycService', () => ({
  getMyLatestKyc: (...a) => mockGetMyLatestKyc(...a),
}))

function renderProtected({
  requireVerified = false,
  allowedRoles = [],
  initialRoute = '/protected',
} = {}) {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <Routes>
        <Route
          path="/protected"
          element={
            <ProtectedRoute requireVerified={requireVerified} allowedRoles={allowedRoles}>
              <div>Protected Content</div>
            </ProtectedRoute>
          }
        />
        <Route path="/login" element={<div>Login Page</div>} />
        <Route path="/unauthorized" element={<div>Unauthorized Page</div>} />
      </Routes>
    </MemoryRouter>
  )
}

describe('ProtectedRoute', () => {
  beforeEach(() => {
    mockUseAuth.mockReset()
  })

  it('shows loading spinner when auth is loading', () => {
    mockUseAuth.mockReturnValue({
      currentUser: null,
      userData: null,
      loading: true,
      isVerified: () => false,
    })

    renderProtected()

    expect(screen.getByText('Loading...')).toBeInTheDocument()
  })

  it('redirects to /login when user is not authenticated', () => {
    mockUseAuth.mockReturnValue({
      currentUser: null,
      userData: null,
      loading: false,
      isVerified: () => false,
    })

    renderProtected()

    expect(screen.getByText('Login Page')).toBeInTheDocument()
  })

  it('renders children when user is authenticated', () => {
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'user-1' },
      userData: { role: 'jobseeker' },
      loading: false,
      isVerified: () => true,
      isEmailVerified: () => true,
    })

    renderProtected()

    expect(screen.getByText('Protected Content')).toBeInTheDocument()
  })

  it('redirects to /unauthorized when user role is not in allowedRoles', () => {
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'user-1' },
      userData: { role: 'jobseeker' },
      loading: false,
      isVerified: () => false,
      isEmailVerified: () => true,
    })

    renderProtected({ allowedRoles: ['admin'] })

    expect(screen.getByText('Unauthorized Page')).toBeInTheDocument()
  })

  it('allows access when user role is in allowedRoles', () => {
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'emp-1' },
      userData: { role: 'employer' },
      loading: false,
      isVerified: () => true,
      isEmailVerified: () => true,
    })

    renderProtected({ allowedRoles: ['employer', 'admin'] })

    expect(screen.getByText('Protected Content')).toBeInTheDocument()
  })

  it('shows pending verification message when requireVerified and not verified', () => {
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'emp-1' },
      userData: { role: 'employer', employer_status: 'pending' },
      loading: false,
      isVerified: () => false,
      isEmailVerified: () => true,
    })

    renderProtected({ requireVerified: true })

    expect(screen.getByText('Account Pending Verification')).toBeInTheDocument()
  })

  it('shows rejection message with reason when employer is rejected', () => {
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'emp-1' },
      userData: {
        role: 'employer',
        employer_status: 'rejected',
        rejection_reason: 'Invalid business permit',
      },
      loading: false,
      isVerified: () => false,
      isEmailVerified: () => true,
    })

    renderProtected({ requireVerified: true })

    expect(screen.getByText('Registration Rejected')).toBeInTheDocument()
    expect(screen.getByText(/invalid business permit/i)).toBeInTheDocument()
  })

  it('shows expired verification message when employer_status is expired', () => {
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'emp-1' },
      userData: { role: 'employer', employer_status: 'expired' },
      loading: false,
      isVerified: () => false,
      isEmailVerified: () => true,
    })

    renderProtected({ requireVerified: true })

    expect(screen.getByText('Annual Verification Expired')).toBeInTheDocument()
    expect(screen.getByText(/verify your identity again to restore full access/i)).toBeInTheDocument()
    expect(screen.queryByText(/PESO office/i)).not.toBeInTheDocument()
  })

  it('shows expired verification message when jobseeker_status is expired', () => {
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'js-1' },
      userData: { role: 'user', subtype: 'jobseeker', jobseeker_status: 'expired' },
      loading: false,
      isVerified: () => false,
      isEmailVerified: () => true,
    })

    renderProtected({ requireVerified: true })

    expect(screen.getByText('Annual Verification Expired')).toBeInTheDocument()
  })

  it('does not show expired message for pending status', () => {
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'js-1' },
      userData: { role: 'user', subtype: 'jobseeker', jobseeker_status: 'pending' },
      loading: false,
      isVerified: () => false,
      isEmailVerified: () => true,
    })

    renderProtected({ requireVerified: true })

    expect(screen.queryByText('Annual Verification Expired')).not.toBeInTheDocument()
    expect(screen.getByText('Account Pending Verification')).toBeInTheDocument()
  })

  it('renders children when requireVerified and user is verified', () => {
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'emp-1' },
      userData: { role: 'employer', is_verified: true },
      loading: false,
      isVerified: () => true,
      isEmailVerified: () => true,
    })

    renderProtected({ requireVerified: true, allowedRoles: ['employer'] })

    expect(screen.getByText('Protected Content')).toBeInTheDocument()
  })

  it('shows expired verification message when verified_for_year is stale', () => {
    // Employer whose DB flag still says is_verified=true but whose
    // verified_for_year is in a past year — before the annual cron has
    // run. isVerified() in AuthContext already returns false for this
    // case; ProtectedRoute's expiry branch must still render the
    // "Annual Verification Expired" panel rather than the generic
    // pending state.
    mockUseAuth.mockReturnValue({
      currentUser: { uid: 'emp-1' },
      userData: {
        role: 'employer',
        is_verified: true,
        employer_status: 'approved',
        verified_for_year: 2020,
      },
      loading: false,
      isVerified: () => false,
      isEmailVerified: () => true,
    })

    renderProtected({ requireVerified: true })

    expect(screen.getByText('Annual Verification Expired')).toBeInTheDocument()
    expect(screen.queryByText('Account Pending Verification')).not.toBeInTheDocument()
  })
})

describe('ProtectedRoute KYC status', () => {
  beforeEach(() => {
    mockUseAuth.mockReset()
    mockGetMyLatestKyc.mockReset()
    mockGetMyLatestKyc.mockResolvedValue(null)
  })

  const auth = (userData) => mockUseAuth.mockReturnValue({
    currentUser: { uid: 'u1' },
    userData: { role: 'employer', ...userData },
    loading: false,
    isVerified: () => false,
    isEmailVerified: () => true,
  })

  it('requireVerified with kyc_status none links to /verify-identity', () => {
    auth({ kyc_status: 'none' })
    renderProtected({ requireVerified: true })
    expect(screen.getByRole('link', { name: 'Verify your identity' })).toHaveAttribute('href', '/verify-identity')
  })

  it('under_review shows no retry or verify button', () => {
    auth({ kyc_status: 'under_review' })
    renderProtected({ requireVerified: true })
    expect(screen.getByText('Under review by PESO staff')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /retry|verify your identity/i })).not.toBeInTheDocument()
  })

  it('processing shows the checking copy', () => {
    auth({ kyc_status: 'processing' })
    renderProtected({ requireVerified: true })
    expect(screen.getByText('Checking your documents…')).toBeInTheDocument()
  })

  it('rejected shows the latest user message with a Retry link', async () => {
    mockGetMyLatestKyc.mockResolvedValue({ userMessage: 'The photo was blurry.', reasonCode: 'blurry' })
    auth({ kyc_status: 'rejected' })
    renderProtected({ requireVerified: true })
    expect(await screen.findByText('Verification failed: The photo was blurry.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Retry' })).toHaveAttribute('href', '/verify-identity')
  })

  it('required after a name change shows the extra line', async () => {
    mockGetMyLatestKyc.mockResolvedValue({ userMessage: null, reasonCode: 'name_changed' })
    auth({ kyc_status: 'required' })
    renderProtected({ requireVerified: true })
    expect(await screen.findByText('You changed your name, so we need to check your ID again.')).toBeInTheDocument()
  })

  it('required without a reason shows only the generic copy', async () => {
    auth({ kyc_status: 'required' })
    renderProtected({ requireVerified: true })
    expect(screen.getByRole('link', { name: 'Verify your identity' })).toBeInTheDocument()
    expect(screen.queryByText(/changed your name/)).not.toBeInTheDocument()
  })

  it('expired keeps the orange panel and links to /verify-identity', () => {
    auth({ kyc_status: 'required', employer_status: 'expired' })
    renderProtected({ requireVerified: true })
    expect(screen.getByText('Annual Verification Expired')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Verify your identity' })).toBeInTheDocument()
  })

  it.each(['processing', 'under_review'])('expired with kyc_status %s shows the KYC status, not the orange panel', (status) => {
    auth({ kyc_status: status, employer_status: 'expired' })
    renderProtected({ requireVerified: true })
    expect(screen.queryByText('Annual Verification Expired')).not.toBeInTheDocument()
    expect(screen.getByTestId('kyc-status-panel')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Verify your identity' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /retry|verify your identity/i })).not.toBeInTheDocument()
  })

  it('expired copy never sends users to the PESO office', () => {
    auth({ kyc_status: 'required', employer_status: 'expired' })
    renderProtected({ requireVerified: true })
    expect(screen.getByText(/verify your identity again to restore full access/i)).toBeInTheDocument()
    expect(screen.queryByText(/PESO office/i)).not.toBeInTheDocument()
  })

  it('exempt users never see a KYC prompt', () => {
    auth({ kyc_status: 'exempt', employer_status: 'pending' })
    renderProtected({ requireVerified: true })
    expect(screen.getByText('Account Pending Verification')).toBeInTheDocument()
    expect(screen.queryByText('Verify your identity')).not.toBeInTheDocument()
  })
})
