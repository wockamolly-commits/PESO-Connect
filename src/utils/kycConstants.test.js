import { describe, expect, it } from 'vitest'
import { ID_TYPES, BUSINESS_DOC_TYPES, NO_EXPIRY_ID_TYPES } from './kycConstants'
import {
    ID_TYPES as SERVER_ID_TYPES,
    BUSINESS_DOC_TYPES as SERVER_BUSINESS_DOC_TYPES,
    NO_EXPIRY_ID_TYPES as SERVER_NO_EXPIRY_ID_TYPES,
} from '../../supabase/functions/_shared/kycDecision.ts'

describe('kycConstants', () => {
    it('ID type values match the server list', () => {
        expect(ID_TYPES.map(t => t.value)).toEqual([...SERVER_ID_TYPES])
    })
    it('business doc type values match the server list', () => {
        expect(BUSINESS_DOC_TYPES.map(t => t.value)).toEqual([...SERVER_BUSINESS_DOC_TYPES])
    })
    it('no-expiry ID types match the server list', () => {
        expect(NO_EXPIRY_ID_TYPES).toEqual([...SERVER_NO_EXPIRY_ID_TYPES])
    })
    it('every option has a label', () => {
        for (const t of [...ID_TYPES, ...BUSINESS_DOC_TYPES]) expect(t.label).toBeTruthy()
    })
})
