import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('../../config/supabase', () => ({
    supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() }, storage: { from: vi.fn() } },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { supabase } from '../../config/supabase'
import { JobseekerCard } from './JobseekerCard'

const jobseeker = {
    id: 'js-1',
    email: 'ana@example.com',
    display_name: 'Ana Reyes',
    jobseeker_status: 'verified',
    credentials_status: 'unreviewed',
    skills: [],
    predefined_skills: [],
}

const renderCard = (props = {}) => render(
    <JobseekerCard
        jobseeker={jobseeker}
        expandedId="js-1"
        setExpandedId={vi.fn()}
        onViewDocument={vi.fn()}
        {...props}
    />
)

beforeEach(() => {
    vi.clearAllMocks()
    supabase.rpc.mockResolvedValue({ data: null, error: null })
})

describe('JobseekerCard credentials review', () => {
    it('shows the credentials_status badge', () => {
        renderCard()
        expect(screen.getByText('Credentials: Unreviewed')).toBeInTheDocument()
    })

    it('JobseekerCard approve calls admin_review_credentials', async () => {
        const onReviewed = vi.fn()
        renderCard({ onReviewed })

        fireEvent.click(screen.getByRole('button', { name: /Approve credentials/ }))

        await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('admin_review_credentials', {
            p_user_id: 'js-1', p_action: 'approve', p_reason: null,
        }))
        await waitFor(() => expect(onReviewed).toHaveBeenCalled())
    })

    it('reject asks for a reason and calls admin_review_credentials with it', async () => {
        renderCard()

        fireEvent.click(screen.getByRole('button', { name: /Reject credentials/ }))
        const confirm = screen.getByRole('button', { name: /Confirm Reject/ })
        expect(confirm).toBeDisabled()

        fireEvent.change(screen.getByPlaceholderText('Enter rejection reason...'), { target: { value: 'Certificate unreadable' } })
        fireEvent.click(confirm)

        await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('admin_review_credentials', {
            p_user_id: 'js-1', p_action: 'reject', p_reason: 'Certificate unreadable',
        }))
    })

    it('hides the buttons the admin lacks permission for', () => {
        renderCard({ canApprove: false, canReject: false })
        expect(screen.queryByRole('button', { name: /Approve credentials/ })).toBeNull()
        expect(screen.queryByRole('button', { name: /Reject credentials/ })).toBeNull()
    })

    it('does not offer approve again once credentials are verified', () => {
        renderCard({ jobseeker: { ...jobseeker, credentials_status: 'verified' } })
        expect(screen.getByText('Credentials: Verified')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Approve credentials/ })).toBeNull()
        expect(screen.getByRole('button', { name: /Reject credentials/ })).toBeInTheDocument()
    })
})
