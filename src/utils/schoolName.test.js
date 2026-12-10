import { describe, expect, it } from 'vitest'
import { normalizeSchoolName } from './schoolName'
import { normalizeSchoolName as normalizeSharedSchoolName } from '../../supabase/functions/_shared/schoolName.ts'

const vectors = [
    ['  CPSU - DJVV Campus ', 'cpsu djvv campus'],
    ['St. Paul University Dumaguete', 'st paul university dumaguete'],
    ['Tañon College', 'tañon college'],
    ['Asian college of technology', 'asian college of technology'],
    ['Arts & Trades', 'arts and trades'],
    ['', ''],
]

describe('normalizeSchoolName', () => {
    it.each(vectors)('normalizes %j', (input, out) => {
        expect(normalizeSchoolName(input)).toBe(out)
    })

    it('treats decomposed and precomposed accents the same', () => {
        expect(normalizeSchoolName('TAN\u0303ON College')).toBe('tañon college')
    })

    it('returns an empty string for null and undefined', () => {
        expect(normalizeSchoolName(null)).toBe('')
        expect(normalizeSchoolName(undefined)).toBe('')
    })
})

describe('school name normalizer parity (JS vs shared TS)', () => {
    it.each([...vectors, ['A&B Institute', 'a and b institute'], ['TAN\u0303ON  College', 'tañon college']])(
        'agrees on %j',
        (input) => {
            expect(normalizeSharedSchoolName(input)).toBe(normalizeSchoolName(input))
        },
    )
})
