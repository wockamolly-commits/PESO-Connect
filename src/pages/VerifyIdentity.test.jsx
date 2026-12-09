import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
    useAuth: vi.fn(),
    fetchUserData: vi.fn(),
    startKyc: vi.fn(),
    uploadKycImage: vi.fn(),
    runKycCheck: vi.fn(),
    getMyLatestKyc: vi.fn(),
}))

vi.mock('../contexts/AuthContext', () => ({ useAuth: () => m.useAuth() }))
vi.mock('../services/kycService', async () => ({
    ...(await vi.importActual('../services/kycService')),
    startKyc: (...a) => m.startKyc(...a),
    uploadKycImage: (...a) => m.uploadKycImage(...a),
    runKycCheck: (...a) => m.runKycCheck(...a),
    getMyLatestKyc: (...a) => m.getMyLatestKyc(...a),
}))
// Capture widgets need canvas / camera; stand in with buttons that yield a blob.
vi.mock('../components/kyc/IdImageInput', () => ({
    default: ({ label, onChange }) => (
        <button type="button" onClick={() => onChange(new Blob(['x'], { type: 'image/jpeg' }))}>
            Provide {label}
        </button>
    ),
}))
vi.mock('../components/kyc/CameraCapture', () => ({
    default: ({ pose, onCapture }) => (
        <div>
            <p>{pose}</p>
            <button type="button" onClick={() => onCapture(new Blob(['s'], { type: 'image/jpeg' }))}>Capture selfie</button>
        </div>
    ),
}))

import VerifyIdentity from './VerifyIdentity'
import { KycError, KYC_ERROR_MESSAGES } from '../services/kycService'

const setAuth = (userData) =>
    m.useAuth.mockReturnValue({ currentUser: { uid: 'u1' }, userData, fetchUserData: m.fetchUserData })

const renderPage = () =>
    render(
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <VerifyIdentity />
        </MemoryRouter>,
    )

const accept = async (idLabel = 'Driver\'s License') => {
    await userEvent.click(await screen.findByRole('checkbox'))
    await userEvent.selectOptions(screen.getByRole('combobox'), idLabel)
}
const next = () => userEvent.click(screen.getByRole('button', { name: /continue|next/i }))

beforeEach(() => {
    vi.clearAllMocks()
    m.getMyLatestKyc.mockResolvedValue(null)
    m.startKyc.mockResolvedValue({ submissionId: 's1', pose: 'Raise two fingers.', expiresAt: '2026-12-09T12:00:00Z' })
    m.uploadKycImage.mockImplementation(async (_u, _s, kind) => `u1/s1/${kind}.jpg`)
    m.runKycCheck.mockResolvedValue({ status: 'approved', reasonCode: null, userMessage: null })
    setAuth({ role: 'user', subtype: 'jobseeker' })
})

describe('VerifyIdentity', () => {
    it('cannot advance without consent', async () => {
        renderPage()
        const nextBtn = await screen.findByRole('button', { name: /continue|next/i })
        expect(nextBtn).toBeDisabled()
        expect(screen.getByText(/Google Gemini/)).toBeInTheDocument()
        expect(screen.getByText(/90 days/)).toBeInTheDocument()
        await userEvent.selectOptions(screen.getByRole('combobox'), 'Driver\'s License')
        expect(nextBtn).toBeDisabled()
        await userEvent.click(screen.getByRole('checkbox'))
        expect(nextBtn).toBeEnabled()
    })

    it('jobseeker flow does not show the business doc step', async () => {
        renderPage()
        await accept()
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID back/ }))
        await next()
        expect(await screen.findByText('Raise two fingers.')).toBeInTheDocument()
        expect(screen.queryByText(/business document/i)).toBeNull()
    })

    it('employer flow shows the business doc step', async () => {
        setAuth({ role: 'employer' })
        renderPage()
        await accept()
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID back/ }))
        await next()
        expect(await screen.findByRole('button', { name: /Provide Business document/ })).toBeInTheDocument()
    })

    it('labels the passport back step', async () => {
        renderPage()
        await accept('Passport')
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
        await next()
        expect(await screen.findByRole('button', { name: /Passport page opposite the photo page/ })).toBeInTheDocument()
    })

    it('rate-limited start shows the rate-limit message', async () => {
        m.startKyc.mockRejectedValue(new KycError('kyc_rate_limited'))
        renderPage()
        await accept()
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID back/ }))
        await next()
        expect(await screen.findByText(KYC_ERROR_MESSAGES.kyc_rate_limited)).toBeInTheDocument()
    })

    it('approved result calls fetchUserData', async () => {
        renderPage()
        await accept()
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID back/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Capture selfie/ }))
        expect(await screen.findByText(/You're verified/)).toBeInTheDocument()
        expect(m.startKyc).toHaveBeenCalledWith({ role: 'jobseeker', idType: 'drivers_license', businessDocType: null })
        expect(m.uploadKycImage).toHaveBeenCalledTimes(3)
        expect(m.runKycCheck).toHaveBeenCalledWith('s1')
        await waitFor(() => expect(m.fetchUserData).toHaveBeenCalledWith('u1'))
    })

    it('shows the panel instead of the wizard when a check is under review', async () => {
        m.getMyLatestKyc.mockResolvedValue({ id: 's0', status: 'needs_review', reasonCode: null, userMessage: null })
        renderPage()
        expect(await screen.findByText(/Under review by PESO staff/)).toBeInTheDocument()
        expect(screen.queryByRole('checkbox')).toBeNull()
    })
})
