import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockUseAuth, mockFetchUserData, upserts } = vi.hoisted(() => ({
    mockUseAuth: vi.fn(),
    mockFetchUserData: vi.fn(),
    upserts: [],
}))

vi.mock('../contexts/AuthContext', () => ({
    useAuth: () => mockUseAuth(),
}))

// Thenable query builder: every chain resolves with the table's canned result.
vi.mock('../config/supabase', () => {
    const makeBuilder = (table) => {
        const result = table === 'jobseeker_profiles'
            ? { data: [{ id: 'user-1', currently_in_school: false, did_not_graduate: false, is_pwd: false }], error: null }
            : { data: null, error: null }
        const builder = {
            update: () => builder,
            upsert: (payload) => { upserts.push(payload); return builder },
            select: () => builder,
            eq: () => builder,
            maybeSingle: () => Promise.resolve({
                data: { currently_in_school: false, did_not_graduate: false, is_pwd: false },
                error: null,
            }),
            then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
        }
        return builder
    }
    return { supabase: { from: (table) => makeBuilder(table) } }
})

vi.mock('../services/geminiService', () => ({
    deduplicateSkills: vi.fn(async (skills) => skills),
    expandProfileAliases: vi.fn(async () => ({})),
    clearSessionScores: vi.fn(),
    deepAnalyzeProfileSkills: vi.fn(async () => ({})),
}))
vi.mock('../services/matchingService', () => ({ refreshProfileEmbedding: vi.fn(async () => {}) }))
vi.mock('../services/skillDemandService', () => ({
    inferCategoryFromProfile: vi.fn(() => null),
    getTopDemandSkills: vi.fn(async () => []),
}))
vi.mock('../services/telemetryService', () => ({ logSkillAcceptance: vi.fn() }))
vi.mock('../components/profile/ProfilePhotoUpload', () => ({ default: () => null }))
vi.mock('../components/profile/ExportResumeButton', () => ({ default: () => null }))
vi.mock('../components/common/ResumeUpload', () => ({ default: () => null }))
vi.mock('../components/common/CertificateUpload', () => ({ default: () => null }))

// Page-level tests do not exercise the picker's internals: stand in for it.
vi.mock('../components/forms/SchoolPicker', () => ({
    SchoolPicker: ({ value, defaultProvince, defaultCity, onChange, onSubmitError }) => (
        <div data-testid="school-picker">
            <span data-testid="picker-value">{`${value.school_id ?? 'null'}|${value.school_name}`}</span>
            <span data-testid="picker-defaults">{`${defaultProvince}|${defaultCity}`}</span>
            <button type="button" onClick={() => onChange({ school_id: 'sch-2', school_name: 'Carlos Hilado Memorial State University' })}>
                Pick school
            </button>
            <button type="button" onClick={() => onSubmitError('Tanon College')}>
                Fail submit
            </button>
        </div>
    ),
}))

import JobseekerProfileEdit from './JobseekerProfileEdit'

const baseUserData = {
    surname: 'Dela Cruz',
    first_name: 'Juan',
    middle_name: '',
    mobile_number: '09171234567',
    province: 'Negros Occidental',
    city: 'San Carlos City',
    skills: ['Welding'],
    highest_education: 'Tertiary',
    school_id: 'sch-1',
    school_name: 'Negros Occidental High School',
}

function renderPage(userData = baseUserData) {
    mockUseAuth.mockReturnValue({
        userData,
        currentUser: { uid: 'user-1' },
        fetchUserData: mockFetchUserData,
        isVerified: true,
    })
    return render(
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <JobseekerProfileEdit />
        </MemoryRouter>
    )
}

const save = (user) => user.click(screen.getByRole('button', { name: /save changes/i }))

describe('JobseekerProfileEdit school field', () => {
    beforeEach(() => {
        upserts.length = 0
        mockFetchUserData.mockReset().mockResolvedValue(undefined)
        window.scrollTo = vi.fn()
    })

    it('hydrates school_id and school_name from userData and defaults the picker to the address', async () => {
        renderPage()

        await waitFor(() => expect(screen.getByTestId('picker-value')).toHaveTextContent('sch-1|Negros Occidental High School'))
        expect(screen.getByTestId('picker-defaults')).toHaveTextContent('Negros Occidental|San Carlos City')
    })

    it('saves school_id and school_name together from the picker, then refreshes the profile', async () => {
        const user = userEvent.setup()
        renderPage()
        await waitFor(() => expect(screen.getByTestId('picker-value')).toHaveTextContent('sch-1'))

        await user.click(screen.getByRole('button', { name: 'Pick school' }))
        await save(user)

        await waitFor(() => expect(mockFetchUserData).toHaveBeenCalledWith('user-1', { force: true }))
        expect(upserts).toHaveLength(1)
        expect(upserts[0].school_id).toBe('sch-2')
        expect(upserts[0].school_name).toBe('Carlos Hilado Memorial State University')
    })

    it('saves a legacy profile unchanged: old school_name with a null school_id', async () => {
        const user = userEvent.setup()
        renderPage({ ...baseUserData, school_id: null, school_name: 'Old Typed School' })
        await waitFor(() => expect(screen.getByTestId('picker-value')).toHaveTextContent('null|Old Typed School'))

        await save(user)

        await waitFor(() => expect(mockFetchUserData).toHaveBeenCalledWith('user-1', { force: true }))
        expect(upserts[0].school_id).toBeNull()
        expect(upserts[0].school_name).toBe('Old Typed School')
    })

    it('offers the continue fallback only after a failed submission and saves a null school_id', async () => {
        const user = userEvent.setup()
        renderPage()
        await waitFor(() => expect(screen.getByTestId('picker-value')).toHaveTextContent('sch-1'))
        expect(screen.queryByRole('button', { name: /continue with this name for now/i })).not.toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: 'Fail submit' }))
        await user.click(await screen.findByRole('button', { name: /continue with this name for now/i }))
        expect(screen.getByTestId('picker-value')).toHaveTextContent('null|Tanon College')
        expect(screen.queryByRole('button', { name: /continue with this name for now/i })).not.toBeInTheDocument()

        await save(user)

        await waitFor(() => expect(mockFetchUserData).toHaveBeenCalled())
        expect(upserts[0].school_id).toBeNull()
        expect(upserts[0].school_name).toBe('Tanon College')
    })
})
