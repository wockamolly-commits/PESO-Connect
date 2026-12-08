import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

vi.mock('../../services/schoolService', () => ({
    adminListSchools: vi.fn(),
    adminReviewSchool: vi.fn(),
    adminAddSchool: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { adminListSchools, adminReviewSchool, adminAddSchool } from '../../services/schoolService'
import { SchoolDirectorySection } from './SchoolDirectorySection'

const pendingSchool = {
    id: 's1',
    name: 'Sn Carlos Colege',
    province: 'Negros Occidental',
    city: 'San Carlos City',
    level: 'tertiary',
    status: 'pending',
    source: 'user_submitted',
    evidence: {
        checked_at: '2026-12-01T00:00:00Z',
        outcome: 'unsure',
        reason: 'Could not confirm the exact name.',
        official_name: 'San Carlos College',
        confidence: 0.6,
        evidence_urls: ['https://example.edu/page', 'javascript:alert(1)'],
    },
    submitted_by: 'u1',
    created_at: '2026-12-01T00:00:00Z',
    linked_profiles: 3,
    total_count: 1,
}

const aiSchool = { ...pendingSchool, id: 's2', name: 'AI Academy', source: 'ai_verified', status: 'approved', evidence: null, linked_profiles: 0 }
const targetSchool = { ...pendingSchool, id: 's9', name: 'San Carlos College', status: 'approved', source: 'seed', evidence: { source_url: 'https://seed.example/x' }, linked_profiles: 12 }

const listByStatus = (map) => adminListSchools.mockImplementation(async ({ status }) => map[status] ?? [])

beforeEach(() => {
    vi.clearAllMocks()
    adminReviewSchool.mockResolvedValue(undefined)
    listByStatus({ pending: [pendingSchool], approved: [], rejected: [] })
})

describe('SchoolDirectorySection', () => {
    it('lists pending schools with safe evidence links and plain-text unsafe ones', async () => {
        render(<SchoolDirectorySection />)
        expect(await screen.findByText('Sn Carlos Colege')).toBeInTheDocument()
        expect(adminListSchools).toHaveBeenCalledWith(expect.objectContaining({ status: 'pending', offset: 0 }))

        const link = screen.getByRole('link', { name: 'https://example.edu/page' })
        expect(link).toHaveAttribute('href', 'https://example.edu/page')
        expect(link).toHaveAttribute('target', '_blank')
        expect(link).toHaveAttribute('rel', 'noopener noreferrer')

        expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'javascript:alert(1)' })).toBeNull()
        expect(screen.getByText('Could not confirm the exact name.')).toBeInTheDocument()
        expect(screen.getByText('Submitted by jobseeker')).toBeInTheDocument()
    })

    it('shows the empty state', async () => {
        listByStatus({ pending: [] })
        render(<SchoolDirectorySection />)
        expect(await screen.findByText('No schools waiting for review.')).toBeInTheDocument()
    })

    it('shows a load error with retry', async () => {
        adminListSchools.mockRejectedValueOnce(Object.assign(new Error('Nope'), { userFacing: true }))
        render(<SchoolDirectorySection />)
        expect(await screen.findByRole('alert')).toHaveTextContent('Nope')
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        expect(await screen.findByText('Sn Carlos Colege')).toBeInTheDocument()
    })

    it('approves without confirmation and reports the change', async () => {
        const onChanged = vi.fn()
        render(<SchoolDirectorySection onChanged={onChanged} />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
        await waitFor(() => expect(adminReviewSchool).toHaveBeenCalledTimes(1))
        expect(adminReviewSchool).toHaveBeenCalledWith({ schoolId: 's1', action: 'approve' })
        await waitFor(() => expect(onChanged).toHaveBeenCalled())
        expect(adminListSchools.mock.calls.length).toBeGreaterThan(1)
    })

    it('sends the corrected name when approving after an edit', async () => {
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Edit details' }))
        fireEvent.change(screen.getByLabelText('School name'), { target: { value: 'San Carlos College' } })
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
        await waitFor(() => expect(adminReviewSchool).toHaveBeenCalled())
        expect(adminReviewSchool).toHaveBeenCalledWith(expect.objectContaining({
            schoolId: 's1', action: 'approve', name: 'San Carlos College',
            province: 'Negros Occidental', city: 'San Carlos City', level: 'tertiary',
        }))
    })

    it('fills the name from the checker suggestion without approving', async () => {
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Use suggested name' }))
        expect(screen.getByLabelText('School name')).toHaveValue('San Carlos College')
        expect(adminReviewSchool).not.toHaveBeenCalled()
    })

    it('asks for confirmation before rejecting', async () => {
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
        expect(adminReviewSchool).not.toHaveBeenCalled()
        const dialog = screen.getByRole('dialog')
        fireEvent.click(within(dialog).getByRole('button', { name: 'Reject school' }))
        await waitFor(() => expect(adminReviewSchool).toHaveBeenCalledWith({ schoolId: 's1', action: 'reject' }))
    })

    it('cancelling the reject confirmation does nothing', async () => {
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(adminReviewSchool).not.toHaveBeenCalled()
    })

    it('requires choosing an approved school before merging, then confirms with the profile count', async () => {
        listByStatus({ pending: [pendingSchool], approved: [targetSchool] })
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Merge' }))

        const continueButton = screen.getByRole('button', { name: 'Merge into selected school' })
        expect(continueButton).toBeDisabled()

        fireEvent.click(await screen.findByRole('radio', { name: /San Carlos College/ }))
        expect(continueButton).toBeEnabled()
        fireEvent.click(continueButton)

        const dialog = screen.getByRole('dialog')
        expect(dialog).toHaveTextContent('3 jobseeker profiles')
        expect(adminReviewSchool).not.toHaveBeenCalled()
        fireEvent.click(within(dialog).getByRole('button', { name: 'Merge schools' }))
        await waitFor(() => expect(adminReviewSchool).toHaveBeenCalledWith({
            schoolId: 's1', action: 'merge', mergeInto: 's9',
        }))
    })

    it('searches approved schools for the merge target', async () => {
        listByStatus({ pending: [pendingSchool], approved: [targetSchool] })
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Merge' }))
        fireEvent.change(screen.getByLabelText('Search approved schools'), { target: { value: 'carlos' } })
        await waitFor(() => expect(adminListSchools).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'approved', search: 'carlos' })
        ))
    })

    it('shows the AI-verified badge', async () => {
        listByStatus({ pending: [], approved: [aiSchool] })
        render(<SchoolDirectorySection />)
        await screen.findByText('No schools waiting for review.')
        fireEvent.click(screen.getByRole('tab', { name: /Approved/ }))
        expect(await screen.findByText('AI-verified')).toBeInTheDocument()
    })

    it('shows the RPC error and keeps the row', async () => {
        adminReviewSchool.mockRejectedValueOnce(Object.assign(
            new Error('A school with this name already exists in that city. Merge into it instead.'),
            { userFacing: true },
        ))
        const onChanged = vi.fn()
        render(<SchoolDirectorySection onChanged={onChanged} />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('already exists')
        expect(screen.getByText('Sn Carlos Colege')).toBeInTheDocument()
        expect(onChanged).not.toHaveBeenCalled()
        expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
    })

    it('adds a school by hand with province and city chosen from the list', async () => {
        adminAddSchool.mockResolvedValue('new-id')
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Add school' }))
        const form = screen.getByRole('form', { name: 'Add school' })
        const submit = within(form).getByRole('button', { name: 'Add to directory' })
        expect(submit).toBeDisabled()

        fireEvent.change(within(form).getByLabelText('School name'), { target: { value: 'New Tech Institute' } })
        fireEvent.change(within(form).getByLabelText('Province'), { target: { value: 'Abra' } })
        fireEvent.change(within(form).getByLabelText('City / municipality'), { target: { value: 'Bangued' } })
        fireEvent.change(within(form).getByLabelText('Level'), { target: { value: 'techvoc' } })
        fireEvent.click(submit)
        await waitFor(() => expect(adminAddSchool).toHaveBeenCalledWith({
            name: 'New Tech Institute', province: 'Abra', city: 'Bangued', level: 'techvoc',
        }))
    })
})
