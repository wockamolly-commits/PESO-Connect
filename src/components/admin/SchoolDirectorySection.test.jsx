import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

vi.mock('../../services/schoolService', () => ({
    adminListSchools: vi.fn(),
    adminReviewSchool: vi.fn(),
    adminAddSchool: vi.fn(),
    adminListUnlinkedSchoolNames: vi.fn(),
    adminLinkTypedSchool: vi.fn(),
    getSchool: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import {
    adminListSchools, adminReviewSchool, adminAddSchool,
    adminListUnlinkedSchoolNames, adminLinkTypedSchool, getSchool,
} from '../../services/schoolService'
import { SchoolDirectorySection, reasonSentence } from './SchoolDirectorySection'
import { REASON_CODES } from '../../../supabase/functions/_shared/schoolVerification'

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
    adminListUnlinkedSchoolNames.mockResolvedValue([])
    adminLinkTypedSchool.mockResolvedValue(0)
})


// The location fields use the shared listbox <Select>: open it, then choose the option.
const pickOption = (combobox, optionName) => {
    fireEvent.click(combobox)
    fireEvent.click(screen.getByRole('option', { name: optionName }))
}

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
        pickOption(within(form).getByLabelText('Province'), 'Abra')
        expect(within(form).getByLabelText('Province')).toHaveTextContent('Abra')
        pickOption(within(form).getByLabelText('City / municipality'), 'Bangued')
        expect(within(form).getByLabelText('City / municipality')).toHaveTextContent('Bangued')
        pickOption(within(form).getByLabelText('Level'), 'Technical-vocational')
        expect(within(form).getByLabelText('Level')).toHaveTextContent('Technical-vocational')
        fireEvent.click(submit)
        await waitFor(() => expect(adminAddSchool).toHaveBeenCalledWith({
            name: 'New Tech Institute', province: 'Abra', city: 'Bangued', level: 'techvoc',
        }))
    })

    it('blocks Approve and Save until a city is chosen after changing the province', async () => {
        render(<SchoolDirectorySection />)
        await screen.findByText('Sn Carlos Colege')
        fireEvent.click(screen.getByRole('button', { name: 'Edit details' }))
        pickOption(screen.getByLabelText('Province'), 'Abra')
        expect(screen.getByText('Choose a city for this province.')).toBeInTheDocument()
        const approve = screen.getByRole('button', { name: 'Approve' })
        expect(approve).toBeDisabled()
        fireEvent.click(approve)
        expect(adminReviewSchool).not.toHaveBeenCalled()
        pickOption(screen.getByLabelText('City / municipality'), 'Bangued')
        expect(screen.queryByText('Choose a city for this province.')).toBeNull()
        expect(approve).toBeEnabled()
    })

    it('blocks Save on an approved school until the city is chosen', async () => {
        listByStatus({ pending: [], approved: [targetSchool] })
        render(<SchoolDirectorySection />)
        await screen.findByText('No schools waiting for review.')
        fireEvent.click(screen.getByRole('tab', { name: /Approved/ }))
        fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
        pickOption(screen.getByLabelText('Province'), 'Abra')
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

describe('SchoolDirectorySection: unlinked names', () => {
    const typedTech = { typed_name: 'San Carlos City Technical School', profiles: 25, hired_profiles: 4, total_count: 2 }
    const typedOne = { typed_name: 'Codcod National High School', profiles: 1, hired_profiles: 0, total_count: 2 }

    const openTab = async () => {
        const utils = render(<SchoolDirectorySection onChanged={onChanged} />)
        fireEvent.click(screen.getByRole('tab', { name: 'Unlinked names' }))
        return utils
    }
    const rowFor = (name) => screen.getByText(name).closest('tr')
    let onChanged

    beforeEach(() => {
        onChanged = vi.fn()
        adminListUnlinkedSchoolNames.mockResolvedValue([typedTech, typedOne])
        listByStatus({ pending: [pendingSchool], approved: [targetSchool], rejected: [] })
    })

    it('is the fourth tab, after Rejected', () => {
        render(<SchoolDirectorySection />)
        expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Pending review', 'Approved', 'Rejected', 'Unlinked names'])
    })

    it('lists the typed names with their profile counts, the explanation and the hint', async () => {
        await openTab()
        expect(await screen.findByText('San Carlos City Technical School')).toBeInTheDocument()
        expect(adminListUnlinkedSchoolNames).toHaveBeenCalledWith({ search: '', limit: 20, offset: 0 })
        expect(adminListSchools).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'unlinked' }))

        expect(screen.getByText('School names jobseekers typed before the school list existed. Link each to the matching school so their hires count under it.')).toBeInTheDocument()
        expect(screen.getByText('School not in the list? Add it first with Add school.')).toBeInTheDocument()

        expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Typed name', 'Profiles', 'Profiles with hires', 'Action'])
        const cells = within(rowFor('San Carlos City Technical School')).getAllByRole('cell').map((c) => c.textContent)
        expect(cells.slice(0, 3)).toEqual(['San Carlos City Technical School', '25', '4'])
        expect(within(rowFor('Codcod National High School')).getAllByRole('cell').map((c) => c.textContent).slice(0, 3))
            .toEqual(['Codcod National High School', '1', '0'])
        // none of the school review actions are offered here
        expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull()
    })

    it('opens on this tab when asked to', async () => {
        render(<SchoolDirectorySection initialTab="unlinked" />)
        expect(screen.getByRole('tab', { name: 'Unlinked names' })).toHaveAttribute('aria-selected', 'true')
        expect(await screen.findByText('San Carlos City Technical School')).toBeInTheDocument()
        expect(adminListSchools).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'pending' }))
    })

    it('shows the empty state', async () => {
        adminListUnlinkedSchoolNames.mockResolvedValue([])
        await openTab()
        expect(await screen.findByText('No unlinked school names.')).toBeInTheDocument()
        expect(screen.queryByRole('table')).toBeNull()
    })

    it('links a typed name to an approved school after confirmation, then reloads and reports the count', async () => {
        adminLinkTypedSchool.mockResolvedValue(25)
        await openTab()
        await screen.findByText('San Carlos City Technical School')
        fireEvent.click(within(rowFor('San Carlos City Technical School')).getByRole('button', { name: 'Link to school…' }))

        // the approved-school search starts from the typed name
        const searchBox = screen.getByLabelText('Search approved schools')
        expect(searchBox).toHaveValue('San Carlos City Technical School')
        await waitFor(() => expect(adminListSchools).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'approved', search: 'San Carlos City Technical School' })
        ))

        const continueButton = screen.getByRole('button', { name: 'Link to selected school' })
        expect(continueButton).toBeDisabled()
        fireEvent.click(await screen.findByRole('radio', { name: /San Carlos College/ }))
        fireEvent.click(continueButton)

        const dialog = screen.getByRole('dialog')
        expect(dialog).toHaveTextContent(
            'Link 25 jobseeker profiles typed as “San Carlos City Technical School” to “San Carlos College” (San Carlos City, Negros Occidental)? '
            + 'Their school name will be changed to the official name. This does not ask them to re-verify.'
        )
        expect(adminLinkTypedSchool).not.toHaveBeenCalled()

        // after linking, the name is gone from the list
        adminListUnlinkedSchoolNames.mockResolvedValue([{ ...typedOne, total_count: 1 }])
        fireEvent.click(within(dialog).getByRole('button', { name: 'Link profiles' }))

        await waitFor(() => expect(adminLinkTypedSchool).toHaveBeenCalledWith({
            typedName: 'San Carlos City Technical School', schoolId: 's9',
        }))
        expect(await screen.findByText('Linked 25 jobseeker profiles to San Carlos College.')).toBeInTheDocument()
        await waitFor(() => expect(screen.queryByText('San Carlos City Technical School')).toBeNull())
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(adminListUnlinkedSchoolNames).toHaveBeenCalledTimes(2)
        expect(onChanged).toHaveBeenCalled()
        expect(adminReviewSchool).not.toHaveBeenCalled()
    })

    it('words the confirmation for a single profile', async () => {
        await openTab()
        await screen.findByText('Codcod National High School')
        fireEvent.click(within(rowFor('Codcod National High School')).getByRole('button', { name: 'Link to school…' }))
        fireEvent.click(await screen.findByRole('radio', { name: /San Carlos College/ }))
        fireEvent.click(screen.getByRole('button', { name: 'Link to selected school' }))
        expect(screen.getByRole('dialog')).toHaveTextContent('Link 1 jobseeker profile typed as “Codcod National High School” to “San Carlos College”')
    })

    it('does nothing when the confirmation is cancelled', async () => {
        await openTab()
        await screen.findByText('San Carlos City Technical School')
        fireEvent.click(within(rowFor('San Carlos City Technical School')).getByRole('button', { name: 'Link to school…' }))
        fireEvent.click(await screen.findByRole('radio', { name: /San Carlos College/ }))
        fireEvent.click(screen.getByRole('button', { name: 'Link to selected school' }))
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(adminLinkTypedSchool).not.toHaveBeenCalled()
        expect(screen.getByText('San Carlos City Technical School')).toBeInTheDocument()
    })

    it('shows the error and keeps the row when linking fails', async () => {
        adminLinkTypedSchool.mockRejectedValue(Object.assign(
            new Error('You can only link to an approved school. Search again and choose another.'), { userFacing: true },
        ))
        await openTab()
        await screen.findByText('San Carlos City Technical School')
        fireEvent.click(within(rowFor('San Carlos City Technical School')).getByRole('button', { name: 'Link to school…' }))
        fireEvent.click(await screen.findByRole('radio', { name: /San Carlos College/ }))
        fireEvent.click(screen.getByRole('button', { name: 'Link to selected school' }))
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Link profiles' }))

        expect(await screen.findByText('You can only link to an approved school. Search again and choose another.')).toBeInTheDocument()
        expect(screen.getByRole('alert')).toHaveTextContent('You can only link to an approved school.')
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(screen.getByText('San Carlos City Technical School')).toBeInTheDocument()
        expect(screen.queryByText(/^Linked /)).toBeNull()
        expect(onChanged).not.toHaveBeenCalled()
        expect(adminListUnlinkedSchoolNames).toHaveBeenCalledTimes(1)
    })

    it('shows a generic message for an unexpected failure', async () => {
        adminLinkTypedSchool.mockRejectedValue(new Error('relation does not exist'))
        await openTab()
        await screen.findByText('San Carlos City Technical School')
        fireEvent.click(within(rowFor('San Carlos City Technical School')).getByRole('button', { name: 'Link to school…' }))
        fireEvent.click(await screen.findByRole('radio', { name: /San Carlos College/ }))
        fireEvent.click(screen.getByRole('button', { name: 'Link to selected school' }))
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Link profiles' }))
        expect(await screen.findByText("We couldn't complete that. Please try again.")).toBeInTheDocument()
        expect(screen.queryByText(/relation does not exist/)).toBeNull()
    })

    it('searches and pages like the other tabs', async () => {
        const page = (offset) => Array.from({ length: offset === 40 ? 5 : 20 }, (_, i) => ({
            typed_name: `Typed ${offset + i}`, profiles: 2, hired_profiles: 0, total_count: 45,
        }))
        adminListUnlinkedSchoolNames.mockImplementation(async ({ offset }) => page(offset))
        await openTab()
        await screen.findByText('Typed 0')
        expect(screen.getByText('Page 1 of 3 (45 names)')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Next' }))
        expect(await screen.findByText('Typed 20')).toBeInTheDocument()
        expect(adminListUnlinkedSchoolNames).toHaveBeenLastCalledWith({ search: '', limit: 20, offset: 20 })

        fireEvent.change(screen.getByLabelText('Search typed names'), { target: { value: ' tech ' } })
        await waitFor(() => expect(adminListUnlinkedSchoolNames).toHaveBeenLastCalledWith({ search: 'tech', limit: 20, offset: 0 }))
    })

    it('shows a load error with retry', async () => {
        adminListUnlinkedSchoolNames.mockRejectedValueOnce(Object.assign(new Error("You don't have permission to manage schools."), { userFacing: true }))
        await openTab()
        expect(await screen.findByText("You don't have permission to manage schools.")).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        expect(await screen.findByText('San Carlos City Technical School')).toBeInTheDocument()
    })

    it('clears the typed names immediately when switching back to a school tab', async () => {
        await openTab()
        await screen.findByText('San Carlos City Technical School')
        fireEvent.click(screen.getByRole('tab', { name: 'Pending review' }))
        expect(screen.queryByText('San Carlos City Technical School')).toBeNull()
        expect(screen.queryByRole('table')).toBeNull()
        expect(await screen.findByText('Sn Carlos Colege')).toBeInTheDocument()
    })
})

describe('SchoolDirectorySection: checker evidence', () => {
    it('shows a plain sentence for a known reason code and keeps the code in small text', async () => {
        const school = { ...pendingSchool, evidence: { reason: 'different_institution', official_name: 'Central Philippines State University' } }
        listByStatus({ pending: [school], approved: [], rejected: [] })
        render(<SchoolDirectorySection />)
        expect(await screen.findByText(/The official name found does not match what was typed/)).toBeInTheDocument()
        expect(screen.getByText('(different_institution)')).toBeInTheDocument()
    })

    it('explains no_official_source and the HTTP error codes, and shows unknown codes as they are', async () => {
        const school = (reason, id) => ({ ...pendingSchool, id, name: `School ${id}`, evidence: { reason } })
        listByStatus({ pending: [school('no_official_source', 'a'), school('search_http_429', 'b'), school('mystery_code', 'c')], approved: [], rejected: [] })
        render(<SchoolDirectorySection />)
        expect(await screen.findByText(/Not enough independent reputable sources mention this school in this city/)).toBeInTheDocument()
        expect(screen.getByText(/The web search service returned an error/)).toBeInTheDocument()
        expect(screen.getByText('mystery_code')).toBeInTheDocument()
    })

    it('shows the originally submitted name only when it differs, and a collapsible check history', async () => {
        const school = {
            ...pendingSchool,
            name: 'Tañon College',
            evidence: {
                submitted_name: 'Tanon Colege',
                reason: 'verified',
                history: [
                    { at: '2026-12-01T01:00:00Z', outcome: 'pending', reason: 'low_confidence', attempt: 1 },
                    { at: '2026-12-02T01:00:00Z', outcome: 'approved', reason: 'verified', official_name: 'Tañon College', attempt: 2 },
                ],
            },
        }
        const same = { ...pendingSchool, id: 's3', name: 'Same Name', evidence: { submitted_name: 'Same Name', reason: 'verified' } }
        listByStatus({ pending: [school, same], approved: [], rejected: [] })
        render(<SchoolDirectorySection />)
        expect(await screen.findByText('Tanon Colege')).toBeInTheDocument()
        expect(screen.getAllByText(/Originally submitted as:/)).toHaveLength(1)
        expect(screen.getByText(/Check history \(2\)/)).toBeInTheDocument()
        expect(screen.getByText(/2026-12-01/)).toBeInTheDocument()
        expect(screen.getByText(/Approved as Tañon College: Verified by the automatic check./)).toBeInTheDocument()
        expect(screen.getByText(/Sent to review: The checker was not confident enough/)).toBeInTheDocument()
    })

    it('names the school a merged history entry points to, and shows text confidence', async () => {
        getSchool.mockResolvedValue({ id: 'm1', name: 'Julio Ledesma National High School' })
        const school = {
            ...pendingSchool,
            name: 'Julio Ledesma NHS',
            evidence: {
                reason: 'duplicate_of_existing',
                official_name: 'Julio Ledesma National High School',
                confidence: 'high',
                history: [{ at: '2026-12-02T01:00:00Z', outcome: 'merged', reason: 'duplicate_of_existing', matched_school_id: 'm1', match: 'acronym' }],
            },
        }
        listByStatus({ pending: [school], approved: [], rejected: [] })
        render(<SchoolDirectorySection />)
        expect(await screen.findByText(/Merged into Julio Ledesma National High School: Merged into an approved school with the same or nearly the same name\./)).toBeInTheDocument()
        expect(screen.getByText(/matched by acronym/)).toBeInTheDocument()
        expect(screen.getByText('(high confidence)')).toBeInTheDocument()
        expect(getSchool).toHaveBeenCalledWith('m1')
    })
})

describe('reason sentences', () => {
    it('has a plain sentence for every code the checker can emit', () => {
        for (const code of REASON_CODES) expect(reasonSentence(code), code).toBeTruthy()
        expect(reasonSentence('merge_target_changed')).toMatch(/changed while it was being checked/)
    })
})
