import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../config/supabase', () => ({
    supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } },
}))

import { supabase } from '../config/supabase'
import {
    listKycQueue, countKycNeedsReview, decideKyc, getKycFiles, reviewCredentials,
} from './adminKycService'

beforeEach(() => {
    vi.clearAllMocks()
})

describe('adminKycService', () => {
    it('listKycQueue calls admin_kyc_queue and returns rows', async () => {
        supabase.rpc.mockResolvedValue({ data: [{ id: 's1' }], error: null })
        await expect(listKycQueue({ status: 'needs_review', role: 'employer', limit: 10, offset: 20 }))
            .resolves.toEqual([{ id: 's1' }])
        expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_queue', {
            p_status: 'needs_review', p_role: 'employer', p_limit: 10, p_offset: 20,
        })
    })

    it('listKycQueue throws the RPC error', async () => {
        supabase.rpc.mockResolvedValue({ data: null, error: { message: 'insufficient_privilege' } })
        await expect(listKycQueue()).rejects.toThrow('insufficient_privilege')
    })

    it('countKycNeedsReview reads total_count from a one-row page', async () => {
        supabase.rpc.mockResolvedValue({ data: [{ id: 's1', total_count: '7' }], error: null })
        await expect(countKycNeedsReview()).resolves.toBe(7)
        expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_queue', expect.objectContaining({
            p_status: 'needs_review', p_limit: 1, p_offset: 0,
        }))
        supabase.rpc.mockResolvedValue({ data: [], error: null })
        await expect(countKycNeedsReview()).resolves.toBe(0)
    })

    it('decideKyc and reviewCredentials pass a trimmed reason or null', async () => {
        supabase.rpc.mockResolvedValue({ data: null, error: null })
        await decideKyc('s1', 'reject', '  blurry  ')
        expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_decide', {
            p_submission_id: 's1', p_action: 'reject', p_reason: 'blurry', p_id_expires_on: null,
        })
        await decideKyc('s1', 'approve', null, '2031-05-06')
        expect(supabase.rpc).toHaveBeenCalledWith('admin_kyc_decide', {
            p_submission_id: 's1', p_action: 'approve', p_reason: null, p_id_expires_on: '2031-05-06',
        })
        await decideKyc('s1', 'reject', 'x', '2031-05-06')
        expect(supabase.rpc).toHaveBeenLastCalledWith('admin_kyc_decide', {
            p_submission_id: 's1', p_action: 'reject', p_reason: 'x', p_id_expires_on: null,
        })
        await reviewCredentials('u1', 'approve')
        expect(supabase.rpc).toHaveBeenCalledWith('admin_review_credentials', {
            p_user_id: 'u1', p_action: 'approve', p_reason: null,
        })
    })

    it('getKycFiles returns the signed file list', async () => {
        supabase.functions.invoke.mockResolvedValue({ data: { files: [{ kind: 'selfie', url: 'https://x' }] }, error: null })
        await expect(getKycFiles('s1')).resolves.toEqual([{ kind: 'selfie', url: 'https://x' }])
        expect(supabase.functions.invoke).toHaveBeenCalledWith('kyc-admin-files', { body: { submission_id: 's1' } })
    })

    it('getKycFiles re-bases signed URLs onto the client storage URL (local kong:8000)', async () => {
        supabase.storage = {
            from: vi.fn(() => ({
                getPublicUrl: () => ({ data: { publicUrl: 'http://localhost:5174/storage/v1/object/public/kyc-documents/x' } }),
            })),
        }
        supabase.functions.invoke.mockResolvedValue({
            data: { files: [{ kind: 'selfie', url: 'http://kong:8000/storage/v1/object/sign/kyc-documents/u/s/selfie.jpg?token=abc' }] },
            error: null,
        })
        await expect(getKycFiles('s1')).resolves.toEqual([
            { kind: 'selfie', url: 'http://localhost:5174/storage/v1/object/sign/kyc-documents/u/s/selfie.jpg?token=abc' },
        ])
        delete supabase.storage
    })

    it('getKycFiles reports purged images (410) with a code', async () => {
        supabase.functions.invoke.mockResolvedValue({ data: null, error: { message: 'non-2xx', context: { status: 410 } } })
        await expect(getKycFiles('s1')).rejects.toMatchObject({ code: 'kyc_images_purged' })
    })
})
