import { describe, it, expect } from 'vitest'
import { getKycCopy, isKycBlocking, needsLatestKyc } from './kycStatusCopy'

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
