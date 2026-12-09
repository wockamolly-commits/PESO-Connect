import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockRpc = vi.fn()
const mockUpload = vi.fn()
const mockStorageFrom = vi.fn(() => ({ upload: mockUpload }))
const mockInvoke = vi.fn()

vi.mock('../config/supabase', () => ({
  supabase: {
    rpc: (...a) => mockRpc(...a),
    storage: { from: (...a) => mockStorageFrom(...a) },
    functions: { invoke: (...a) => mockInvoke(...a) },
  },
}))

import { startKyc, uploadKycImage, runKycCheck, getMyLatestKyc, KycError, KYC_ERROR_MESSAGES } from './kycService'

describe('kycService', () => {
  beforeEach(() => vi.clearAllMocks())

  describe('startKyc', () => {
    it('calls kyc_start_submission and maps the row', async () => {
      mockRpc.mockResolvedValue({
        data: [{ submission_id: 's1', pose_challenge: 'two fingers', challenge_expires_at: '2026-12-10T00:00:00Z' }],
        error: null,
      })
      const out = await startKyc({ role: 'employer', idType: 'sss', businessDocType: 'dti' })
      expect(mockRpc).toHaveBeenCalledWith('kyc_start_submission', {
        p_role: 'employer', p_id_type: 'sss', p_business_doc_type: 'dti',
      })
      expect(out).toEqual({ submissionId: 's1', pose: 'two fingers', expiresAt: '2026-12-10T00:00:00Z' })
    })

    it.each(['kyc_rate_limited', 'kyc_under_review', 'kyc_already_verified', 'kyc_in_progress'])(
      'maps %s to a KycError with that code', async (code) => {
        mockRpc.mockResolvedValue({ data: null, error: { message: code } })
        const err = await startKyc({ role: 'jobseeker', idType: 'sss' }).catch(e => e)
        expect(err).toBeInstanceOf(KycError)
        expect(err.code).toBe(code)
        expect(KYC_ERROR_MESSAGES[code]).toBeTruthy()
      })

    it('maps unknown errors to a generic KycError', async () => {
      mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
      const err = await startKyc({ role: 'jobseeker', idType: 'sss' }).catch(e => e)
      expect(err).toBeInstanceOf(KycError)
      expect(err.code).toBe('kyc_unknown')
    })
  })

  describe('uploadKycImage', () => {
    it('uploads to kyc-documents at uid/sid/kind.ext with upsert false', async () => {
      mockUpload.mockResolvedValue({ error: null })
      const blob = new Blob(['x'], { type: 'image/jpeg' })
      const path = await uploadKycImage('u1', 's1', 'selfie', blob)
      expect(mockStorageFrom).toHaveBeenCalledWith('kyc-documents')
      expect(mockUpload).toHaveBeenCalledWith('u1/s1/selfie.jpg', blob, { upsert: false, contentType: 'image/jpeg' })
      expect(path).toBe('u1/s1/selfie.jpg')
    })

    it('uses png and pdf extensions', async () => {
      mockUpload.mockResolvedValue({ error: null })
      expect(await uploadKycImage('u', 's', 'id_front', new Blob(['x'], { type: 'image/png' }))).toBe('u/s/id_front.png')
      expect(await uploadKycImage('u', 's', 'business_doc', new Blob(['x'], { type: 'application/pdf' }))).toBe('u/s/business_doc.pdf')
    })

    it('rejects unsupported types and oversize files', async () => {
      await expect(uploadKycImage('u', 's', 'selfie', new Blob(['x'], { type: 'image/gif' }))).rejects.toBeInstanceOf(KycError)
      const big = new Blob([new Uint8Array(8 * 1024 * 1024 + 1)], { type: 'image/jpeg' })
      await expect(uploadKycImage('u', 's', 'selfie', big)).rejects.toBeInstanceOf(KycError)
      expect(mockUpload).not.toHaveBeenCalled()
    })

    it('throws KycError when storage fails', async () => {
      mockUpload.mockResolvedValue({ error: { message: 'nope' } })
      await expect(uploadKycImage('u', 's', 'selfie', new Blob(['x'], { type: 'image/jpeg' }))).rejects.toBeInstanceOf(KycError)
    })
  })

  describe('runKycCheck', () => {
    it('invokes kyc-verify with submission_id', async () => {
      mockInvoke.mockResolvedValue({ data: { status: 'approved', reason_code: null, user_message: 'ok' }, error: null })
      const out = await runKycCheck('s1')
      expect(mockInvoke).toHaveBeenCalledWith('kyc-verify', { body: { submission_id: 's1' } })
      expect(out).toEqual({ status: 'approved', reasonCode: null, userMessage: 'ok' })
    })

    it('throws KycError on invoke error', async () => {
      mockInvoke.mockResolvedValue({ data: null, error: { message: 'x' } })
      await expect(runKycCheck('s1')).rejects.toBeInstanceOf(KycError)
    })
  })

  describe('getMyLatestKyc', () => {
    it('returns null when no rows', async () => {
      mockRpc.mockResolvedValue({ data: [], error: null })
      expect(await getMyLatestKyc()).toBeNull()
      expect(mockRpc).toHaveBeenCalledWith('kyc_my_latest')
    })
    it('maps the first row', async () => {
      mockRpc.mockResolvedValue({ data: [{ id: 'a', status: 'rejected', reason_code: 'blurry', user_message: 'm', created_at: 't', id_type: 'umid', business_doc_type: 'dti' }], error: null })
      expect(await getMyLatestKyc()).toEqual({
        id: 'a', status: 'rejected', reasonCode: 'blurry', userMessage: 'm', createdAt: 't', idType: 'umid', businessDocType: 'dti',
      })
    })
    it('maps missing type columns (older database) to null', async () => {
      mockRpc.mockResolvedValue({ data: [{ id: 'a', status: 'rejected', reason_code: null, user_message: null, created_at: 't' }], error: null })
      expect(await getMyLatestKyc()).toMatchObject({ idType: null, businessDocType: null })
    })
  })
})
