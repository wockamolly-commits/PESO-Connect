import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockUseAuth, mockSaveStep, mockResolveSchoolPair, mockNavigate } = vi.hoisted(() => ({
    mockUseAuth: vi.fn(),
    mockSaveStep: vi.fn(),
    mockResolveSchoolPair: vi.fn(),
    mockNavigate: vi.fn(),
}))

vi.mock('../contexts/AuthContext', () => ({ useAuth: () => mockUseAuth() }))
vi.mock('../services/emailService', () => ({ sendJobseekerRegistrationEmail: vi.fn() }))
vi.mock('../services/schoolService', () => ({
    resolveSchoolPair: (pair) => mockResolveSchoolPair(pair),
}))
vi.mock('react-router-dom', async () => ({
    ...(await vi.importActual('react-router-dom')),
    useNavigate: () => mockNavigate,
}))

// Page-level tests cover what the page saves, not the step forms: stand in for them.
vi.mock('../components/registration', () => {
    const Stub = () => null
    return {
        Step1AccountCredentials: Stub,
        Step2PersonalInfo: Stub,
        Step3ContactEmployment: Stub,
        Step5SkillsExperience: () => <div data-testid="step5" />,
        Step6JobPreferences: Stub,
        Step7Consent: Stub,
        Step4Education: ({ formData, setFormData, errors }) => (
            <div data-testid="step4">
                <span data-testid="pair">{`${formData.school_id ?? 'null'}|${formData.school_name}`}</span>
                <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, school_id: 'sch-2', school_name: 'Picked School' }))}
                >
                    Pick school
                </button>
                {errors.school_name && <p>{errors.school_name}</p>}
            </div>
        ),
    }
})

import JobseekerRegistration from './JobseekerRegistration'

const DRAFT_KEY = 'peso-reg-draft-user-1'

// A jobseeker who saved steps 1-3 and comes back to step 4.
const resumingUser = {
    role: 'user',
    subtype: 'jobseeker',
    registration_complete: false,
    registration_step: 3,
    email: 'js@test.local',
    surname: 'Dela Cruz',
    first_name: 'Juan',
    province: 'Negros Occidental',
    city: 'San Carlos City',
    highest_education: 'Tertiary',
    school_id: 'sch-1',
    school_name: 'St. Zzyzx Academy',
}

function renderPage(userData = resumingUser) {
    mockUseAuth.mockReturnValue({
        createAccount: vi.fn(),
        saveRegistrationStep: mockSaveStep,
        completeRegistration: vi.fn(),
        currentUser: { uid: 'user-1' },
        userData,
        loading: false,
    })
    return render(
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <JobseekerRegistration />
        </MemoryRouter>
    )
}

const pair = () => screen.getByTestId('pair')

describe('JobseekerRegistration school pair', () => {
    beforeEach(() => {
        localStorage.clear()
        window.scrollTo = vi.fn()
        mockSaveStep.mockReset().mockResolvedValue(undefined)
        mockNavigate.mockReset()
        // by default the school is unchanged on the server
        mockResolveSchoolPair.mockReset().mockImplementation(async (p) => p)
    })

    it('saves step 4 with the school pair resolved right before the write', async () => {
        const user = userEvent.setup()
        renderPage()
        await waitFor(() => expect(pair()).toHaveTextContent('sch-1|St. Zzyzx Academy'))
        mockResolveSchoolPair.mockReset().mockImplementation(async () => {
            // nothing may be written before the pair is resolved
            expect(mockSaveStep).not.toHaveBeenCalled()
            return { school_id: 'sch-1', school_name: 'Saint Zzyzx Academy' }
        })

        await user.click(screen.getByRole('button', { name: /next/i }))

        await waitFor(() => expect(mockSaveStep).toHaveBeenCalledTimes(1))
        expect(mockResolveSchoolPair).toHaveBeenCalledTimes(1)
        expect(mockResolveSchoolPair).toHaveBeenCalledWith({ school_id: 'sch-1', school_name: 'St. Zzyzx Academy' })
        const [stepData, stepNumber] = mockSaveStep.mock.calls[0]
        expect(stepNumber).toBe(4)
        expect(stepData.school_id).toBe('sch-1')
        expect(stepData.school_name).toBe('Saint Zzyzx Academy')
        expect(stepData.highest_education).toBe('Tertiary')
        // the form (and so the stored draft) now holds what was saved
        await waitFor(() => {
            const draft = JSON.parse(localStorage.getItem(DRAFT_KEY))
            expect(draft.formData.school_id).toBe('sch-1')
            expect(draft.formData.school_name).toBe('Saint Zzyzx Academy')
        })
    })

    it('saves the surviving school when the picked one was merged', async () => {
        const user = userEvent.setup()
        renderPage()
        await waitFor(() => expect(pair()).toHaveTextContent('sch-1'))
        await user.click(screen.getByRole('button', { name: 'Pick school' }))
        expect(pair()).toHaveTextContent('sch-2|Picked School')
        mockResolveSchoolPair.mockReset().mockResolvedValue({ school_id: 'sch-9', school_name: 'Surviving School' })

        await user.click(screen.getByRole('button', { name: /next/i }))

        await waitFor(() => expect(mockSaveStep).toHaveBeenCalledTimes(1))
        expect(mockResolveSchoolPair).toHaveBeenCalledWith({ school_id: 'sch-2', school_name: 'Picked School' })
        expect(mockSaveStep.mock.calls[0][0]).toMatchObject({ school_id: 'sch-9', school_name: 'Surviving School' })
    })

    it('saves the text without a link when the school was rejected', async () => {
        const user = userEvent.setup()
        renderPage()
        await waitFor(() => expect(pair()).toHaveTextContent('sch-1'))
        mockResolveSchoolPair.mockReset().mockResolvedValue({ school_id: null, school_name: 'St. Zzyzx Academy' })

        await user.click(screen.getByRole('button', { name: /next/i }))

        await waitFor(() => expect(mockSaveStep).toHaveBeenCalledTimes(1))
        expect(mockSaveStep.mock.calls[0][0].school_id).toBeNull()
        expect(mockSaveStep.mock.calls[0][0].school_name).toBe('St. Zzyzx Academy')
    })

    it('"Save & Continue Later" also saves the resolved pair', async () => {
        const user = userEvent.setup()
        renderPage()
        await waitFor(() => expect(pair()).toHaveTextContent('sch-1'))
        mockResolveSchoolPair.mockReset().mockResolvedValue({ school_id: 'sch-1', school_name: 'Saint Zzyzx Academy' })

        await user.click(screen.getByRole('button', { name: /save & continue later/i }))

        await waitFor(() => expect(mockSaveStep).toHaveBeenCalledTimes(1))
        expect(mockSaveStep.mock.calls[0][0]).toMatchObject({ school_id: 'sch-1', school_name: 'Saint Zzyzx Academy' })
        expect(mockSaveStep.mock.calls[0][1]).toBe(4)
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/'))
    })

    it('does not resolve or save a blank school', async () => {
        const user = userEvent.setup()
        renderPage({ ...resumingUser, school_id: null, school_name: '' })
        await waitFor(() => expect(pair()).toHaveTextContent('null|'))

        await user.click(screen.getByRole('button', { name: /next/i }))

        expect(await screen.findByText('School name is required')).toBeInTheDocument()
        expect(mockSaveStep).not.toHaveBeenCalled()
        expect(mockResolveSchoolPair).not.toHaveBeenCalled()
    })

    it('leaves other steps alone: no school lookup when saving step 5', async () => {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({
            formData: { predefined_skills: ['Welding'], resume_url: 'user-1/resume.pdf' },
            currentStep: 5,
        }))
        const user = userEvent.setup()
        renderPage()
        await screen.findByTestId('step5')
        mockResolveSchoolPair.mockClear()

        await user.click(screen.getByRole('button', { name: /next/i }))

        await waitFor(() => expect(mockSaveStep).toHaveBeenCalledTimes(1))
        expect(mockSaveStep.mock.calls[0][1]).toBe(5)
        expect(mockSaveStep.mock.calls[0][0]).not.toHaveProperty('school_id')
        expect(mockResolveSchoolPair).not.toHaveBeenCalled()
    })

    describe('restoring a draft', () => {
        it('never pairs a name from an old draft with the school id stored on the server', async () => {
            // a draft written before the school list existed: a typed name, no school_id
            localStorage.setItem(DRAFT_KEY, JSON.stringify({
                formData: { school_name: 'Old Draft Name', course_or_field: 'BS Draft' },
                currentStep: 4,
            }))
            renderPage()

            await waitFor(() => expect(pair()).toHaveTextContent('sch-1|St. Zzyzx Academy'))
            expect(mockResolveSchoolPair).not.toHaveBeenCalledWith({ school_id: 'sch-1', school_name: 'Old Draft Name' })
        })

        it('keeps the typed name from an old draft when the server has no linked school', async () => {
            localStorage.setItem(DRAFT_KEY, JSON.stringify({
                formData: { school_name: 'Old Draft Name' },
                currentStep: 4,
            }))
            renderPage({ ...resumingUser, school_id: null, school_name: 'Server Typed Name' })

            await waitFor(() => expect(pair()).toHaveTextContent('null|Old Draft Name'))
        })

        it('restores a draft that holds its own pair as a pair', async () => {
            localStorage.setItem(DRAFT_KEY, JSON.stringify({
                formData: { school_id: 'sch-7', school_name: 'Draft School' },
                currentStep: 4,
            }))
            renderPage()

            await waitFor(() => expect(pair()).toHaveTextContent('sch-7|Draft School'))
        })

        it('restores a draft whose pair is unlinked text over a linked server school', async () => {
            localStorage.setItem(DRAFT_KEY, JSON.stringify({
                formData: { school_id: null, school_name: 'Typed In Draft' },
                currentStep: 4,
            }))
            renderPage()

            await waitFor(() => expect(pair()).toHaveTextContent('null|Typed In Draft'))
        })

        it('shows the current official name of the restored school', async () => {
            mockResolveSchoolPair.mockResolvedValue({ school_id: 'sch-1', school_name: 'Saint Zzyzx Academy' })
            renderPage()

            await waitFor(() => expect(pair()).toHaveTextContent('sch-1|Saint Zzyzx Academy'))
            expect(mockResolveSchoolPair).toHaveBeenCalledWith({ school_id: 'sch-1', school_name: 'St. Zzyzx Academy' })
        })

        it('does not replace a school the user picked while the restored one was being checked', async () => {
            let finish
            mockResolveSchoolPair.mockReturnValue(new Promise((resolve) => { finish = resolve }))
            const user = userEvent.setup()
            renderPage()
            await waitFor(() => expect(pair()).toHaveTextContent('sch-1|St. Zzyzx Academy'))

            await user.click(screen.getByRole('button', { name: 'Pick school' }))
            finish({ school_id: 'sch-1', school_name: 'Saint Zzyzx Academy' })

            await waitFor(() => expect(mockResolveSchoolPair).toHaveBeenCalled())
            await new Promise((r) => setTimeout(r, 0))
            expect(pair()).toHaveTextContent('sch-2|Picked School')
        })
    })
})
