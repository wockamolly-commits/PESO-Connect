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
    default: ({ label, onChange, value }) => (
        <div>
            <button type="button" onClick={() => onChange(new Blob([label], { type: 'image/jpeg' }))}>
                Provide {label}
            </button>
            {value && <span>Kept {label}</span>}
        </div>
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

// The type pickers are the custom <Select> listbox: open it, then pick the option.
const choose = async (combobox, optionLabel) => {
    await userEvent.click(combobox)
    await userEvent.click(await screen.findByRole('option', { name: optionLabel }))
}
const accept = async (idLabel = 'Driver\'s License') => {
    await userEvent.click(await screen.findByRole('checkbox'))
    await choose(screen.getByRole('combobox', { name: 'ID type' }), idLabel)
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
        await choose(screen.getByRole('combobox', { name: 'ID type' }), 'Driver\'s License')
        expect(screen.getByRole('combobox', { name: 'ID type' })).toHaveTextContent('Driver\'s License')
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

    describe('retry', () => {
        const live = (submissionId, pose) => ({ submissionId, pose, expiresAt: new Date(Date.now() + 600000).toISOString() })
        const reject = (reasonCode, status = 'rejected') =>
            m.runKycCheck.mockResolvedValueOnce({ status, reasonCode, userMessage: 'Not approved.' })
        const uploadsTo = (sid) => m.uploadKycImage.mock.calls.filter(c => c[1] === sid)
        const finishFirstAttempt = async () => {
            renderPage()
            await toSelfie()
            await userEvent.click(screen.getByRole('button', { name: /Capture selfie/ }))
            await userEvent.click(await screen.findByRole('button', { name: /retry/i }))
        }

        it.each([
            ['id_not_visible', 'rejected'],
            ['identity_unconfirmed', 'rejected'],
            ['low_confidence', 'rejected'],
            ['checker_error', 'error'],
        ])('after %s goes straight to the selfie with a new submission and re-uploads the kept files', async (reasonCode, status) => {
            m.startKyc.mockResolvedValueOnce(live('s1', 'p1')).mockResolvedValueOnce(live('s2', 'p2'))
            reject(reasonCode, status)
            await finishFirstAttempt()

            expect(await screen.findByText('p2')).toBeInTheDocument()
            expect(m.startKyc).toHaveBeenCalledTimes(2)
            expect(m.startKyc).toHaveBeenLastCalledWith({ role: 'jobseeker', idType: 'drivers_license', businessDocType: null })
            expect(screen.queryByRole('checkbox')).toBeNull()

            await userEvent.click(screen.getByRole('button', { name: /Capture selfie/ }))
            await screen.findByText(/You're verified/)
            const first = uploadsTo('s1')
            const second = uploadsTo('s2')
            expect(second.map(c => c[2]).sort()).toEqual(['id_back', 'id_front', 'selfie'])
            // the very same ID files, into the new submission's folder
            for (const kind of ['id_front', 'id_back']) {
                expect(second.find(c => c[2] === kind)[3]).toBe(first.find(c => c[2] === kind)[3])
            }
            expect(m.runKycCheck).toHaveBeenLastCalledWith('s2')
        })

        it('an employer retry also keeps and re-uploads the business document', async () => {
            setAuth({ role: 'employer' })
            m.startKyc.mockResolvedValueOnce(live('s1', 'p1')).mockResolvedValueOnce(live('s2', 'p2'))
            reject('id_not_visible')
            renderPage()
            await accept()
            await next()
            await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
            await next()
            await userEvent.click(await screen.findByRole('button', { name: /Provide ID back/ }))
            await next()
            await choose(await screen.findByLabelText('Business document type'), 'DTI Certificate of Business Name Registration')
            expect(screen.getByLabelText('Business document type')).toHaveTextContent('DTI Certificate of Business Name Registration')
            await userEvent.click(screen.getByRole('button', { name: /Provide Business document/ }))
            await next()
            await userEvent.click(await screen.findByRole('button', { name: /Capture selfie/ }))
            await userEvent.click(await screen.findByRole('button', { name: /retry/i }))

            expect(await screen.findByText('p2')).toBeInTheDocument()
            expect(m.startKyc).toHaveBeenLastCalledWith({ role: 'employer', idType: 'drivers_license', businessDocType: 'dti' })
            await userEvent.click(screen.getByRole('button', { name: /Capture selfie/ }))
            await screen.findByText(/You're verified/)
            expect(uploadsTo('s2').map(c => c[2]).sort()).toEqual(['business_doc', 'id_back', 'id_front', 'selfie'])
        })

        it.each(['id_expired', 'name_mismatch', 'unreadable', 'wrong_id_type', 'qr_untrusted'])(
            'after %s goes to the ID photo step with the type preselected and the photos kept',
            async (reasonCode) => {
                reject(reasonCode)
                await finishFirstAttempt()

                expect(await screen.findByRole('button', { name: /Provide ID front/ })).toBeInTheDocument()
                expect(screen.getByText('Kept ID front')).toBeInTheDocument()
                expect(m.startKyc).toHaveBeenCalledTimes(1)

                await next()
                expect(await screen.findByText('Kept ID back')).toBeInTheDocument()
                await userEvent.click(screen.getByRole('button', { name: /^back$/i }))
                await userEvent.click(await screen.findByRole('button', { name: /^back$/i }))
                expect(await screen.findByRole('combobox', { name: 'ID type' })).toHaveTextContent('Driver\'s License')
            },
        )

        it('after an ID reason, continuing starts a new submission with the same type', async () => {
            m.startKyc.mockResolvedValueOnce(live('s1', 'p1')).mockResolvedValueOnce(live('s2', 'p2'))
            reject('name_mismatch')
            await finishFirstAttempt()
            await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
            await next()
            await next()
            expect(await screen.findByText('p2')).toBeInTheDocument()
            expect(m.startKyc).toHaveBeenLastCalledWith({ role: 'jobseeker', idType: 'drivers_license', businessDocType: null })
        })

        it('shows the rate-limit message when the new submission is refused', async () => {
            m.startKyc.mockResolvedValueOnce(live('s1', 'p1')).mockRejectedValueOnce(new KycError('kyc_rate_limited'))
            reject('id_not_visible')
            await finishFirstAttempt()
            expect(await screen.findByText(KYC_ERROR_MESSAGES.kyc_rate_limited)).toBeInTheDocument()
            expect(screen.queryByText('p1')).toBeNull()
            expect(m.startKyc).toHaveBeenCalledTimes(2)
        })

        it('changing the ID type drops the kept ID photos and does not reuse the open attempt', async () => {
            m.startKyc.mockResolvedValueOnce(live('s1', 'p1')).mockResolvedValueOnce(live('s2', 'p2'))
            reject('id_not_visible')
            await finishFirstAttempt()
            await screen.findByText('p2')
            await userEvent.click(screen.getByRole('button', { name: /^back$/i }))
            await userEvent.click(await screen.findByRole('button', { name: /^back$/i }))
            await userEvent.click(await screen.findByRole('button', { name: /^back$/i }))
            await choose(await screen.findByRole('combobox', { name: 'ID type' }), 'Passport')
            expect(screen.getByRole('combobox', { name: 'ID type' })).toHaveTextContent('Passport')
            await next()
            expect(screen.queryByText('Kept ID front')).toBeNull()
            await userEvent.click(screen.getByRole('button', { name: /Provide ID front/ }))
            await next()
            await userEvent.click(await screen.findByRole('button', { name: /Provide Passport page/ }))
            await next()
            expect(await screen.findByText(/changed the ID or document type/)).toBeInTheDocument()
            expect(m.startKyc).toHaveBeenCalledTimes(2)
        })

        it('without files in memory opens the ID photo step with the last submission\'s type', async () => {
            m.getMyLatestKyc.mockResolvedValue({ id: 's0', status: 'rejected', reasonCode: 'id_not_visible', userMessage: 'x', idType: 'passport', businessDocType: null })
            renderPage()
            expect(await screen.findByRole('button', { name: /Provide ID front/ })).toBeInTheDocument()
            expect(screen.queryByText('Kept ID front')).toBeNull()
            await userEvent.click(screen.getByRole('button', { name: /^back$/i }))
            expect(await screen.findByRole('combobox', { name: 'ID type' })).toHaveTextContent('Passport')
            expect(screen.getByRole('checkbox')).toBeChecked()
        })

        it('without files in memory preselects an employer\'s business document type', async () => {
            setAuth({ role: 'employer' })
            m.getMyLatestKyc.mockResolvedValue({ id: 's0', status: 'error', reasonCode: 'checker_error', userMessage: null, idType: 'umid', businessDocType: 'sec' })
            renderPage()
            await userEvent.click(await screen.findByRole('button', { name: /Provide ID front/ }))
            await next()
            await userEvent.click(await screen.findByRole('button', { name: /Provide ID back/ }))
            await next()
            expect(await screen.findByLabelText('Business document type')).toHaveTextContent('SEC Certificate of Registration')
        })

        it('starts at consent when the last submission has no usable type', async () => {
            m.getMyLatestKyc.mockResolvedValue({ id: 's0', status: 'rejected', reasonCode: 'x', userMessage: null, idType: null, businessDocType: null })
            renderPage()
            expect(await screen.findByRole('checkbox')).not.toBeChecked()
        })
    })
})
