import { describe, it, expect } from 'vitest'
import { kycEmailTemplateFor } from '../../supabase/functions/_shared/kycNotificationEmail'

const row = (data, type = 'kyc_status') => ({ type, data })

describe('kyc_status notification -> email template', () => {
    it('emails admin decisions with the matching KYC template', () => {
        expect(kycEmailTemplateFor(row({ source: 'admin', outcome: 'approved' }))).toBe('KYC_APPROVED')
        expect(kycEmailTemplateFor(row({ source: 'admin', outcome: 'rejected' }))).toBe('KYC_REJECTED')
        expect(kycEmailTemplateFor(row({ source: 'admin', outcome: 'needs_review' }))).toBe('KYC_UNDER_REVIEW')
    })

    it('never emails automatic decisions (kyc-verify already sent one)', () => {
        for (const outcome of ['approved', 'rejected', 'needs_review', 'error']) {
            expect(kycEmailTemplateFor(row({ source: 'auto', outcome }))).toBeNull()
            expect(kycEmailTemplateFor(row({ outcome }))).toBeNull()
        }
    })

    it('sends nothing for name-change notices, unknown outcomes or other types', () => {
        expect(kycEmailTemplateFor(row({ outcome: 'required', reason: 'name_changed' }))).toBeNull()
        expect(kycEmailTemplateFor(row({ source: 'admin', outcome: 'error' }))).toBeNull()
        expect(kycEmailTemplateFor(row({ source: 'admin', outcome: 'approved' }, 'application_status_change'))).toBeNull()
        expect(kycEmailTemplateFor(null)).toBeNull()
        expect(kycEmailTemplateFor({ type: 'kyc_status', data: null })).toBeNull()
    })
})
