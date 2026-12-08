import { describe, it, expect } from 'vitest'
import psgc from '../data/psgc.json'
import negros from '../../supabase/seed/schools_negros.json'
import tertiary from '../../supabase/seed/schools_tertiary_ph.json'
import { normalizeSchoolName } from '../utils/schoolName'

const LEVELS = ['basic', 'tertiary', 'techvoc']
const pairs = new Set(
  psgc.provinces.flatMap((p) => p.municipalities.map((m) => `${p.name}|${m.name}`))
)

const suites = [
  ['schools_negros.json', negros],
  ['schools_tertiary_ph.json', tertiary],
]

describe.each(suites)('%s', (_file, rows) => {
  it('is a non-empty array', () => {
    expect(Array.isArray(rows)).toBe(true)
    expect(rows.length).toBeGreaterThan(0)
  })

  it('every province/city pair exists in psgc.json', () => {
    const bad = rows.filter((r) => !pairs.has(`${r.province}|${r.city}`))
    expect(bad).toEqual([])
  })

  it('every level is valid', () => {
    expect(rows.filter((r) => !LEVELS.includes(r.level))).toEqual([])
  })

  it('every row has a name and an https source_url', () => {
    const bad = rows.filter(
      (r) => !r.name || !r.name.trim() || typeof r.source_url !== 'string' || !r.source_url.startsWith('https://')
    )
    expect(bad).toEqual([])
  })

  it('has no duplicate normalised name within a province and city', () => {
    const seen = new Set()
    const dups = []
    for (const r of rows) {
      const key = `${normalizeSchoolName(r.name)}|${r.province}|${r.city}`
      if (seen.has(key)) dups.push(key)
      seen.add(key)
    }
    expect(dups).toEqual([])
  })
})

describe('schools_negros.json specifics', () => {
  it('contains only the two Negros provinces', () => {
    const other = negros.filter((r) => !['Negros Occidental', 'Negros Oriental'].includes(r.province))
    expect(other).toEqual([])
  })

  it('has basic and tertiary schools for San Carlos City', () => {
    const sc = negros.filter((r) => r.province === 'Negros Occidental' && r.city === 'San Carlos City')
    expect(sc.some((r) => r.level === 'basic')).toBe(true)
    expect(sc.some((r) => r.level === 'tertiary')).toBe(true)
  })
})

describe('schools_tertiary_ph.json specifics', () => {
  it('contains only tertiary or techvoc rows', () => {
    expect(tertiary.filter((r) => !['tertiary', 'techvoc'].includes(r.level))).toEqual([])
  })
})
