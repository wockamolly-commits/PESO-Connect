import { describe, it, expect } from 'vitest'
import { getKycCopy, hasLegacyAccess, isKycBlocking, isKycInFlight, needsLatestKyc } from './kycStatusCopy'

describe('kycStatusCopy', () => {
  it('maps each blocking status to its copy and action', () => {
    expect(getKycCopy('none').action).toEqual({ label: 'Verify your identity', to: '/verify-identity' })
    expect(getKycCopy('processing')).toMatchObject({ heading: 'Checking your documents…', action: null })
    expect(getKycCopy('under_review')).toMatchObject({ heading: 'Under review by PESO staff', action: null })
    expect(getKycCopy('rejected', { userMessage: 'Blurry.' })).toMatchObject({
      heading: 'Verification failed: Blurry.',
      action: { label: 'Retry', to: '/verify-identity' },
    })
  })

  it('adds the name-change line only for required + name_changed', () => {
    expect(getKycCopy('required', { reasonCode: 'name_changed' }).extra).toMatch(/changed your name/)
    expect(getKycCopy('required', null).extra).toBeNull()
  })

  it('shows nothing for verified, legacy, exempt or unknown', () => {
    for (const s of ['verified', 'legacy', 'exempt', undefined]) {
      expect(getKycCopy(s)).toBeNull()
      expect(isKycBlocking(s)).toBe(false)
    }
    expect(needsLatestKyc('rejected')).toBe(true)
    expect(needsLatestKyc('none')).toBe(false)
  })
})

describe('hasLegacyAccess (server legacy rule)', () => {
  const base = { role: 'user', subtype: 'jobseeker', is_verified: true, kyc_verified_at: null }

  it('is true for a verified user who never passed KYC, whatever the latest attempt did', () => {
    for (const kyc_status of ['legacy', 'rejected', 'processing', 'under_review', 'required']) {
      expect(hasLegacyAccess({ ...base, kyc_status })).toBe(true)
    }
    expect(hasLegacyAccess({ ...base, role: 'employer', subtype: null, kyc_status: 'rejected' })).toBe(true)
  })

  it('is false once KYC passed, when unverified, exempt, or not a KYC role', () => {
    expect(hasLegacyAccess({ ...base, kyc_status: 'verified', kyc_verified_at: '2026-01-01T00:00:00Z' })).toBe(false)
    expect(hasLegacyAccess({ ...base, kyc_status: 'rejected', is_verified: false })).toBe(false)
    expect(hasLegacyAccess({ ...base, kyc_status: 'exempt' })).toBe(false)
    expect(hasLegacyAccess({ ...base, subtype: 'homeowner', kyc_status: 'legacy' })).toBe(false)
    expect(hasLegacyAccess({ ...base, role: 'admin', subtype: null, kyc_status: 'none' })).toBe(false)
    expect(hasLegacyAccess(null)).toBe(false)
  })
})

describe('isKycInFlight', () => {
  it('is true only while a submission is being checked or reviewed', () => {
    expect(isKycInFlight('processing')).toBe(true)
    expect(isKycInFlight('under_review')).toBe(true)
    for (const s of ['none', 'required', 'rejected', 'verified', 'legacy', 'exempt', undefined]) {
      expect(isKycInFlight(s)).toBe(false)
    }
  })
})
