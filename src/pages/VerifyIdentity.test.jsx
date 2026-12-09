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
    m.startKyc.mockResolvedValue({ submissionId: 's1', pose: 'Raise two fingers.', expiresAt: new Date(Date.now() + 600000).toISOString() })
    m.uploadKycImage.mockImplementation(async (_u, _s, kind) => `u1/s1/${kind}.jpg`)
    m.runKycCheck.mockResolvedValue({ status: 'approved', reasonCode: null, userMessage: null })
    setAuth({ role: 'user', subtype: 'jobseeker' })
})

describe('VerifyIdentity', () => {
    it('cannot advance without consent', async () => {
        renderPage()
        const nextBtn = await screen.findByRole('button', { name: /continue|next/i })
        expect(nextBtn).toBeDisabled()
        expect(screen.getByText(/checked automatically by\s+Google \(Gemini\) or reviewed by PESO staff/)).toBeInTheDocument()
        expect(screen.queryByText(/business document/)).not.toBeInTheDocument()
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

    it('employer consent also names the business document, Google (Gemini) and PESO staff', async () => {
        setAuth({ role: 'employer' })
        renderPage()
        expect(await screen.findByText(/Google \(Gemini\) or reviewed by PESO staff/)).toBeInTheDocument()
        expect(screen.getByText(/including the business document/)).toBeInTheDocument()
        expect(screen.getByText(/and my business document/)).toBeInTheDocument()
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

    it.each([
        ['rejected', 'Name on ID does not match your profile.'],
        ['needs_review', null],
        ['error', 'Something went wrong.'],
    ])('a %s result also refreshes the profile', async (status, userMessage) => {
        m.runKycCheck.mockResolvedValue({ status, reasonCode: 'x', userMessage })
        renderPage()
        await accept()
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID back/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Capture selfie/ }))
        await waitFor(() => expect(m.fetchUserData).toHaveBeenCalledWith('u1'))
    })

    it('keeps the rejected result when the profile refresh fails', async () => {
        m.runKycCheck.mockResolvedValue({ status: 'rejected', reasonCode: 'name_mismatch', userMessage: 'Name on ID does not match your profile.' })
        m.fetchUserData.mockRejectedValueOnce(new Error('offline'))
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        renderPage()
        await accept()
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID back/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Capture selfie/ }))
        expect(await screen.findByText(/Name on ID does not match your profile\./)).toBeInTheDocument()
        await waitFor(() => expect(m.fetchUserData).toHaveBeenCalledWith('u1'))
        expect(m.runKycCheck).toHaveBeenCalledTimes(1)
        expect(screen.queryByRole('button', { name: /retry/i })).toBeInTheDocument()
        spy.mockRestore()
    })

    it('shows the panel instead of the wizard when a check is under review', async () => {
        m.getMyLatestKyc.mockResolvedValue({ id: 's0', status: 'needs_review', reasonCode: null, userMessage: null })
        renderPage()
        expect(await screen.findByText(/Under review by PESO staff/)).toBeInTheDocument()
        expect(screen.queryByRole('checkbox')).toBeNull()
    })

    const toSelfie = async () => {
        await accept()
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
        await next()
        await userEvent.click(await screen.findByRole('button', { name: /Provide ID back/ }))
        await next()
        await screen.findByRole('button', { name: /Capture selfie/ })
    }

    it('reuses the open attempt after Back and Continue (startKyc called once)', async () => {
        renderPage()
        await toSelfie()
        await userEvent.click(screen.getByRole('button', { name: /back/i }))
        await next()
        expect(await screen.findByRole('button', { name: /Capture selfie/ })).toBeInTheDocument()
        expect(m.startKyc).toHaveBeenCalledTimes(1)
    })

    it('starts a fresh attempt once the window has expired', async () => {
        m.startKyc
            .mockResolvedValueOnce({ submissionId: 's1', pose: 'p1', expiresAt: new Date(Date.now() - 1000).toISOString() })
            .mockResolvedValueOnce({ submissionId: 's2', pose: 'p2', expiresAt: new Date(Date.now() + 600000).toISOString() })
        renderPage()
        await toSelfie()
        await userEvent.click(screen.getByRole('button', { name: /Capture selfie/ }))
        expect(await screen.findByText(/10-minute window ended/)).toBeInTheDocument()
        await next()
        expect(await screen.findByText('p2')).toBeInTheDocument()
        expect(m.startKyc).toHaveBeenCalledTimes(2)
    })

    it('re-invokes runKycCheck on the same submission after a network failure', async () => {
        m.runKycCheck
            .mockRejectedValueOnce(new Error('network'))
            .mockResolvedValueOnce({ status: 'approved', reasonCode: null, userMessage: null })
        renderPage()
        await toSelfie()
        await userEvent.click(screen.getByRole('button', { name: /Capture selfie/ }))
        await userEvent.click(await screen.findByRole('button', { name: /retry/i }))
        expect(await screen.findByText(/You're verified/)).toBeInTheDocument()
        expect(m.runKycCheck).toHaveBeenNthCalledWith(1, 's1')
        expect(m.runKycCheck).toHaveBeenNthCalledWith(2, 's1')
        expect(m.startKyc).toHaveBeenCalledTimes(1)
        expect(m.uploadKycImage).toHaveBeenCalledTimes(3)
    })

    it('shows the wizard when the latest row is approved but verification is required again', async () => {
        setAuth({ role: 'user', subtype: 'jobseeker', kyc_status: 'required' })
        m.getMyLatestKyc.mockResolvedValue({ id: 's0', status: 'approved', reasonCode: null, userMessage: null })
        renderPage()
        expect(await screen.findByRole('checkbox')).toBeInTheDocument()
        expect(screen.queryByText(/You're verified/)).toBeNull()
    })

    it('shows the verified panel when kyc_status is verified', async () => {
        setAuth({ role: 'user', subtype: 'jobseeker', kyc_status: 'verified' })
        m.getMyLatestKyc.mockResolvedValue({ id: 's0', status: 'approved', reasonCode: null, userMessage: null })
        renderPage()
        expect(await screen.findByText(/You're verified/)).toBeInTheDocument()
    })
})
