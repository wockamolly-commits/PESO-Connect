import { describe, it, expect } from 'vitest'
import {
    canReviewKyc,
    kycFileKind,
    SIGNED_URL_TTL_SECONDS,
} from '../../supabase/functions/_shared/kycAdminAccess'

describe('kyc-admin-files access check', () => {
    it('allows a super-admin and a sub-admin holding review_kyc', () => {
        expect(canReviewKyc({ admin_level: 'admin', permissions: [] })).toBe(true)
        expect(canReviewKyc({ admin_level: 'sub-admin', permissions: ['review_kyc'] })).toBe(true)
    })

    it('denies everyone else', () => {
        expect(canReviewKyc(null)).toBe(false)
        expect(canReviewKyc(undefined)).toBe(false)
        expect(canReviewKyc({ admin_level: 'sub-admin', permissions: ['view_employers', 'approve_employers'] })).toBe(false)
        expect(canReviewKyc({ admin_level: 'sub-admin', permissions: null })).toBe(false)
        expect(canReviewKyc({ admin_level: 'sub-admin', permissions: 'review_kyc' })).toBe(false)
        expect(canReviewKyc({ admin_level: 'user', permissions: ['review_kyc'] })).toBe(false)
    })

    it('signs URLs for 600 seconds', () => {
        expect(SIGNED_URL_TTL_SECONDS).toBe(600)
    })
})

describe('kycFileKind', () => {
    it('accepts only the known submission file names', () => {
        expect(kycFileKind('id_front.jpg')).toBe('id_front')
        expect(kycFileKind('id_back.PNG')).toBe('id_back')
        expect(kycFileKind('selfie.jpeg')).toBe('selfie')
        expect(kycFileKind('business_doc.pdf')).toBe('business_doc')
        expect(kycFileKind('notes.txt')).toBeNull()
        expect(kycFileKind('../selfie.jpg')).toBeNull()
        expect(kycFileKind('.emptyFolderPlaceholder')).toBeNull()
    })
})
