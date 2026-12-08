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

    it('blocks Approve and Save until a city is chosen after changing the province', async () => {
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Edit details' }))
        fireEvent.change(screen.getByLabelText('Province'), { target: { value: 'Abra' } })
        expect(screen.getByText('Choose a city for this province.')).toBeInTheDocument()
        const approve = screen.getByRole('button', { name: 'Approve' })
        expect(approve).toBeDisabled()
        fireEvent.click(approve)
        expect(adminReviewSchool).not.toHaveBeenCalled()
        fireEvent.change(screen.getByLabelText('City / municipality'), { target: { value: 'Bangued' } })
        expect(screen.queryByText('Choose a city for this province.')).toBeNull()
        expect(approve).toBeEnabled()
    })

    it('blocks Save on an approved school until the city is chosen', async () => {
        listByStatus({ pending: [], approved: [targetSchool] })
        render(<SchoolDirectorySection />)
        await screen.findByText('No schools waiting for review.')
        fireEvent.click(screen.getByRole('tab', { name: /Approved/ }))
        fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
        fireEvent.change(screen.getByLabelText('Province'), { target: { value: 'Abra' } })
        expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    })

    it('steps back a page when the last row of a later page is handled', async () => {
        const many = (n) => Array.from({ length: n }, (_, i) => ({ ...pendingSchool, id: `p${i}`, name: `School ${i}`, total_count: 21 }))
        const lone = { ...pendingSchool, id: 'last', name: 'Last School', total_count: 21 }
        let handled = false
        adminListSchools.mockImplementation(async ({ offset }) => {
            if (offset === 0) return many(20).map((r) => ({ ...r, total_count: handled ? 20 : 21 }))
            return handled ? [] : [lone]
        })
        adminReviewSchool.mockImplementation(async () => { handled = true })
        render(<SchoolDirectorySection />)
        await screen.findByText('School 0', {}, { timeout: 5000 })
        fireEvent.click(screen.getByRole('button', { name: 'Next' }))
        await screen.findByText('Last School', {}, { timeout: 5000 })
        await waitFor(() => expect(screen.queryByText('School 0')).toBeNull(), { timeout: 5000 })
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
        expect(await screen.findByText('School 0', {}, { timeout: 5000 })).toBeInTheDocument()
        expect(screen.queryByText('No schools waiting for review.')).toBeNull()
    }, 20000)

    it('clears the old tab rows immediately when switching tabs', async () => {
        let release
        adminListSchools.mockImplementation(({ status }) => (
            status === 'approved' ? new Promise((resolve) => { release = () => resolve([targetSchool]) }) : Promise.resolve([pendingSchool])
        ))
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('tab', { name: /Approved/ }))
        expect(screen.queryByText('Sn Carlos Colege')).toBeNull()
        expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
        release()
        expect(await screen.findByText('San Carlos College')).toBeInTheDocument()
    })

    it('words the pending empty state differently when a search is active', async () => {
        listByStatus({ pending: [] })
        render(<SchoolDirectorySection />)
        await screen.findByText('No schools waiting for review.')
        fireEvent.change(screen.getByLabelText('Search schools'), { target: { value: 'zzz' } })
        expect(await screen.findByText('No pending schools match.')).toBeInTheDocument()
    })

    it('tells the admin when merge results are capped', async () => {
        const approved = Array.from({ length: 10 }, (_, i) => ({ ...targetSchool, id: `a${i}`, name: `Approved ${i}` }))
        listByStatus({ pending: [pendingSchool], approved })
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Merge' }))
        expect(await screen.findByText('Showing the first 10. Refine your search to see more.')).toBeInTheDocument()
    })
})
