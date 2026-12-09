import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

vi.mock('../../config/supabase', () => ({
    supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { supabase } from '../../config/supabase'
import { KycReviewSection } from './KycReviewSection'

const needsRow = {
    id: 'sub-1',
    user_id: 'u1',
    role: 'jobseeker',
    id_type: 'philsys',
    business_doc_type: null,
    status: 'needs_review',
    extracted: {
        full_name: 'JUAN P DELA CRUZ',
        id_number: '1234-5678',
        birthdate: '1990-01-01',
        expiry_date: '2030-01-01',
        id_type_detected: 'philsys',
        business_doc: null,
    },
    checks: {
        name_match: { pass: true, score: 0.95 },
        face_match: { pass: false, score: 0.42, detail: 'low similarity' },
    },
    reason_code: 'face_mismatch',
    decided_by: null,
    created_at: '2026-12-01T00:00:00Z',
    images_purged_at: null,
    user_name: 'Juan',
    email: 'juan@example.com',
    first_name: 'Juan',
    middle_name: 'Perez',
    surname: 'Dela Cruz',
    suffix: null,
    attempt_count: 2,
    total_count: 1,
}

const autoRow = {
    ...needsRow,
    id: 'sub-2',
    user_id: 'u2',
    status: 'approved',
    reason_code: 'auto_approved',
    email: 'auto@example.com',
    decided_by: null,
    created_at: '2026-12-03T00:00:00Z',
}

const adminDecidedRow = {
    ...needsRow,
    id: 'sub-3',
    user_id: 'u3',
    status: 'rejected',
    reason_code: 'admin_rejected',
    email: 'byadmin@example.com',
    decided_by: 'admin-9',
}

const queueByStatus = {
    needs_review: [needsRow],
    approved: [autoRow],
    rejected: [adminDecidedRow],
    all: [needsRow, autoRow, adminDecidedRow],
}

beforeEach(() => {
    vi.clearAllMocks()
    supabase.rpc.mockImplementation(async (name, params) => {
        if (name === 'admin_kyc_queue') return { data: queueByStatus[params.p_status] ?? [], error: null }
        return { data: null, error: null }
    })
})

describe('KycReviewSection', () => {
    it('lists needs_review by default and approve calls admin_kyc_decide', async () => {
        const onChanged = vi.fn()
        render(<KycReviewSection onChanged={onChanged} />)

        expect(await screen.findByText('juan@example.com')).toBeInTheDocument()
        expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_queue', expect.objectContaining({
            p_status: 'needs_review', p_role: null, p_offset: 0,
        }))

        // Extracted vs profile, the checks, reason code and attempt count.
        const nameRow = screen.getByText('Name on ID').closest('tr')
        expect(within(nameRow).getByText('JUAN P DELA CRUZ')).toBeInTheDocument()
        expect(within(nameRow).getByText('Juan Perez Dela Cruz')).toBeInTheDocument()
        expect(screen.getByTitle('face_mismatch')).toBeInTheDocument()
        expect(screen.getByText(/Attempt 2/)).toBeInTheDocument()
        const faceRow = screen.getByTitle('face_match').closest('tr')
        expect(within(faceRow).getByText('Fail')).toBeInTheDocument()
        expect(within(faceRow).getByText('0.42')).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Approve' }))

        await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_decide', {
            p_submission_id: 'sub-1', p_action: 'approve', p_reason: null, p_id_expires_on: null,
        }))
        await waitFor(() => expect(onChanged).toHaveBeenCalled())
    })

    it('manual-review approve sends the ID expiry date the admin entered', async () => {
        const manualRow = { ...needsRow, id_type: 'drivers_license', reason_code: 'manual_review', extracted: null, checks: {} }
        supabase.rpc.mockImplementation(async (name, params) => {
            if (name === 'admin_kyc_queue') return { data: params.p_status === 'needs_review' ? [manualRow] : [], error: null }
            return { data: null, error: null }
        })
        render(<KycReviewSection />)
        await screen.findByText('juan@example.com')

        fireEvent.change(screen.getByLabelText(/ID expiry date/), { target: { value: '2099-05-06' } })
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }))

        await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_decide', {
            p_submission_id: 'sub-1', p_action: 'approve', p_reason: null, p_id_expires_on: '2099-05-06',
        }))
    })

    it('reject requires a reason', async () => {
        render(<KycReviewSection />)
        await screen.findByText('juan@example.com')

        fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
        const confirm = screen.getByRole('button', { name: /Confirm Reject/ })
        expect(confirm).toBeDisabled()
        fireEvent.click(confirm)
        expect(supabase.rpc).not.toHaveBeenCalledWith('admin_kyc_decide', expect.anything())

        fireEvent.change(screen.getByPlaceholderText('Enter rejection reason...'), { target: { value: '  ' } })
        expect(confirm).toBeDisabled()

        fireEvent.change(screen.getByPlaceholderText('Enter rejection reason...'), { target: { value: 'Blurry ID photo' } })
        expect(confirm).not.toBeDisabled()
        fireEvent.click(confirm)

        await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_decide', {
            p_submission_id: 'sub-1', p_action: 'reject', p_reason: 'Blurry ID photo', p_id_expires_on: null,
        }))
    })

    it('approve/reject hidden for auto-decided rows', async () => {
        render(<KycReviewSection />)
        await screen.findByText('juan@example.com')

        fireEvent.click(screen.getByRole('button', { name: /Recent auto-decisions/ }))

        expect(await screen.findByText('auto@example.com')).toBeInTheDocument()
        // Only automatic decisions (decided_by null) are listed.
        expect(screen.queryByText('byadmin@example.com')).toBeNull()
        expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_queue', expect.objectContaining({ p_status: 'approved' }))
        expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_queue', expect.objectContaining({ p_status: 'rejected' }))
        expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull()
    })

    it('filters by role on the Jobseekers and Employers tabs', async () => {
        render(<KycReviewSection />)
        await screen.findByText('juan@example.com')

        fireEvent.click(screen.getByRole('button', { name: /^Employers/ }))
        await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_queue', expect.objectContaining({
            p_status: 'all', p_role: 'employer',
        })))
    })

    it('loads documents through kyc-admin-files only when asked', async () => {
        supabase.functions.invoke.mockResolvedValue({
            data: { files: [{ kind: 'id_front', url: 'https://signed.example/id_front.jpg?token=x' }] },
            error: null,
        })
        render(<KycReviewSection />)
        await screen.findByText('juan@example.com')
        expect(supabase.functions.invoke).not.toHaveBeenCalled()

        fireEvent.click(screen.getByRole('button', { name: /View documents/ }))

        await waitFor(() => expect(supabase.functions.invoke).toHaveBeenCalledWith('kyc-admin-files', {
            body: { submission_id: 'sub-1' },
        }))
        expect(await screen.findByRole('button', { name: /ID front/ })).toBeInTheDocument()
    })

    it('says the images were purged instead of offering to load them', async () => {
        supabase.rpc.mockImplementation(async (name) => {
            if (name === 'admin_kyc_queue') {
                return { data: [{ ...needsRow, images_purged_at: '2026-12-05T00:00:00Z' }], error: null }
            }
            return { data: null, error: null }
        })
        render(<KycReviewSection />)
        await screen.findByText('juan@example.com')
        expect(screen.queryByRole('button', { name: /View documents/ })).toBeNull()
        expect(screen.getByText(/images were deleted/i)).toBeInTheDocument()
    })

    it('highlights the submission named by a deep link', async () => {
        render(<KycReviewSection highlightSubmissionId="sub-1" />)
        await screen.findByText('juan@example.com')
        expect(document.querySelector('[data-submission-id="sub-1"]')).toHaveAttribute('data-highlighted', 'true')
    })
})
