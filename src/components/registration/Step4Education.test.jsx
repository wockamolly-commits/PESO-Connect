import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Step4Education } from './Step4Education'
import { listSchools, submitSchool } from '../../services/schoolService'

vi.mock('../../services/schoolService', () => ({
    listSchools: vi.fn(),
    getSchool: vi.fn(),
    submitSchool: vi.fn(),
    requestSchoolVerification: vi.fn(),
}))

vi.mock('../common/CertificateUpload', () => ({
    default: ({ onChange, inputId }) => (
        <button type="button" data-testid={inputId} onClick={() => onChange([{ path: 'user-1/certs/certificate.pdf' }])}>
            Mock upload
        </button>
    ),
}))

const baseFormData = {
    userId: 'user-1',
    currently_in_school: false,
    highest_education: 'Tertiary',
    school_id: null,
    school_name: 'Test School',
    province: 'Negros Occidental',
    city: 'San Carlos City',
    course_or_field: '',
    year_graduated: '',
    did_not_graduate: false,
    education_level_reached: '',
    year_last_attended: '',
    vocational_training: [
        {
            course: 'NC II Electrical Installation',
            institution: 'TESDA',
            hours: '40',
            skills_acquired: 'Wiring',
            certificate_level: 'NC II',
            certificate_path: '',
        },
    ],
}

describe('Step4Education', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        listSchools.mockResolvedValue([{ id: 's1', name: 'Carlos Hilado Memorial State University', level: 'tertiary' }])
    })

    it('shows the inline validation error when certificates are missing', async () => {
        render(
            <Step4Education
                formData={baseFormData}
                handleChange={vi.fn()}
                setFormData={vi.fn()}
                errors={{ vocational_training_certificates: 'Each training entry requires a certificate upload before you can continue.' }}
            />
        )

        await screen.findByRole('option', { name: 'Carlos Hilado Memorial State University' })
        expect(screen.getByText('Each training entry requires a certificate upload before you can continue.')).toBeInTheDocument()
        expect(screen.getByText('Proof of Completion Required')).toBeInTheDocument()
    })

    it('stores the uploaded certificate path inside the selected training entry', async () => {
        const setFormData = vi.fn((updater) => updater(baseFormData))

        render(
            <Step4Education
                formData={baseFormData}
                handleChange={vi.fn()}
                setFormData={setFormData}
                errors={{}}
            />
        )

        await screen.findByRole('option', { name: 'Carlos Hilado Memorial State University' })
        fireEvent.click(screen.getByTestId('training-certificate-0'))

        expect(setFormData).toHaveBeenCalled()
        const updater = setFormData.mock.calls[0][0]
        const next = updater(baseFormData)
        expect(next.vocational_training[0].certificate_path).toBe('user-1/certs/certificate.pdf')
    })

    describe('school picker', () => {
        const renderStep = (overrides = {}, setFormData = vi.fn()) => {
            render(
                <Step4Education
                    formData={{ ...baseFormData, ...overrides }}
                    handleChange={vi.fn()}
                    setFormData={setFormData}
                    errors={overrides.errors || {}}
                />
            )
            return setFormData
        }

        it('renders the picker instead of a free-text input, defaulting to the address province and city', async () => {
            renderStep()

            expect(screen.queryByLabelText('School or Institution')).not.toBeInTheDocument()
            expect(screen.getByLabelText('Province')).toHaveValue('Negros Occidental')
            expect(screen.getByLabelText(/city \/ municipality/i)).toHaveValue('San Carlos City')
            await waitFor(() => expect(listSchools).toHaveBeenCalledWith('Negros Occidental', 'San Carlos City'))
        })

        it('sets both school_id and school_name from the selected school', async () => {
            const setFormData = renderStep()

            fireEvent.click(await screen.findByRole('option', { name: 'Carlos Hilado Memorial State University' }))

            const next = setFormData.mock.calls[0][0]({ ...baseFormData, year_graduated: '2020' })
            expect(next.school_id).toBe('s1')
            expect(next.school_name).toBe('Carlos Hilado Memorial State University')
            expect(next.year_graduated).toBe('2020')
        })

        it('shows the required error when school_name is empty', async () => {
            renderStep({ school_name: '', errors: { school_name: 'School name is required' } })

            await screen.findByRole('option', { name: 'Carlos Hilado Memorial State University' })
            expect(screen.getByText('School name is required')).toBeInTheDocument()
        })

        it('keeps a legacy school_name visible without forcing a pick', async () => {
            const setFormData = renderStep({ school_id: null, school_name: 'Old Typed School' })

            await screen.findByRole('option', { name: 'Carlos Hilado Memorial State University' })
            expect(screen.getByText('Please select your school from the list')).toBeInTheDocument()
            expect(screen.getByText('Old Typed School')).toBeInTheDocument()
            expect(setFormData).not.toHaveBeenCalled()
        })

        it('offers the continue fallback only after a failed submission', async () => {
            const user = userEvent.setup()
            submitSchool.mockRejectedValue(new TypeError('network down'))
            const setFormData = renderStep({ school_name: '' })

            expect(screen.queryByRole('button', { name: /continue with this name for now/i })).not.toBeInTheDocument()

            await user.click(await screen.findByRole('button', { name: /my school isn't listed/i }))
            await user.type(screen.getByLabelText(/name of your school/i), 'Tanon College')
            await user.click(screen.getByRole('button', { name: /confirm/i }))
            await user.click(await screen.findByRole('button', { name: /continue with this name for now/i }))

            const next = setFormData.mock.calls[0][0]({ ...baseFormData, school_id: 'old' })
            expect(next.school_id).toBeNull()
            expect(next.school_name).toBe('Tanon College')
            expect(screen.queryByRole('button', { name: /continue with this name for now/i })).not.toBeInTheDocument()
        })
    })
})
