import { describe, it, expect } from 'vitest'
import map from '../../supabase/seed/legacy_school_map.json'
import negros from '../../supabase/seed/schools_negros.json'
import tertiary from '../../supabase/seed/schools_tertiary_ph.json'
import { buildMappingSql, validateLegacyMap } from '../../scripts/lib/legacySchoolMap.js'

const seed = [...negros, ...tertiary]
const link = { typed: 'Tañon College', action: 'link', name: 'Tañon College', province: 'Negros Occidental', city: 'San Carlos City' }
const unver = { typed: 'Nowhere U', action: 'unverified', reason: 'not in the directory' }

describe('legacy_school_map.json', () => {
  it('passes build-time validation against the seed rows', () => {
    expect(() => validateLegacyMap(map, seed)).not.toThrow()
  })

  it('has one entry per typed value and only the documented keys (no counts)', () => {
    expect(new Set(map.map((e) => e.typed)).size).toBe(map.length)
    for (const e of map) {
      const keys = Object.keys(e).sort()
      expect(keys).toEqual(e.action === 'link' ? ['action', 'city', 'name', 'province', 'typed'] : ['action', 'reason', 'typed'])
    }
  })

  it.each([
    'San Carlos City Technical School',
    'CPSU - DJVV Campus',
    'Codcod National High School',
    'San Carlos National High School',
    'Punao National High School',
    'Central Negros College',
    'College graduate',
    '(blank)',
  ])('%s is unverified', (typed) => {
    expect(map.find((e) => e.typed === typed)?.action).toBe('unverified')
  })

  it('names the campus before linking a multi-campus institution', () => {
    expect(map.find((e) => e.typed === 'Central Philippines State University').action).toBe('unverified')
    expect(map.find((e) => e.typed === 'Central Philippine State University').action).toBe('unverified')
    expect(map.find((e) => e.typed === 'Central Philippine State University - San Carlos Campus')).toMatchObject({
      action: 'link',
      name: 'Central Philippines State University - San Carlos Campus',
      city: 'San Carlos City',
    })
  })
})

describe('validateLegacyMap', () => {
  it('rejects a link whose target is not in the seed', () => {
    expect(() => validateLegacyMap([{ ...link, name: 'No Such College' }], seed)).toThrow(/exactly once/)
  })
  it('rejects a link whose target exists in another city', () => {
    expect(() => validateLegacyMap([{ ...link, city: 'Bacolod City' }], seed)).toThrow(/exactly once/)
  })
  it('rejects a link target that appears twice in the seed', () => {
    expect(() => validateLegacyMap([link], [...seed, ...seed.filter((r) => r.name === 'Tañon College')])).toThrow(/found 2/)
  })
  it('rejects duplicate typed values', () => {
    expect(() => validateLegacyMap([link, link], seed)).toThrow(/Duplicate/)
  })
  it('rejects an invalid action', () => {
    expect(() => validateLegacyMap([{ ...unver, action: 'maybe' }], seed)).toThrow(/Invalid action/)
  })
  it('rejects an unverified entry without a reason', () => {
    expect(() => validateLegacyMap([{ ...unver, reason: '  ' }], seed)).toThrow(/reason/)
  })
  it('rejects an unverified entry that carries a target', () => {
    expect(() => validateLegacyMap([{ ...unver, name: 'X' }], seed)).toThrow(/target/)
  })
  it('rejects an untrimmed or empty typed value', () => {
    expect(() => validateLegacyMap([{ ...unver, typed: ' x' }], seed)).toThrow(/trimmed/)
    expect(() => validateLegacyMap([{ ...unver, typed: '' }], seed)).toThrow(/typed/)
  })
})

describe('buildMappingSql', () => {
  it('is deterministic and emits one block per link, none for unverified', () => {
    const a = buildMappingSql(map)
    expect(buildMappingSql(map).sql).toBe(a.sql)
    expect(a.count).toBe(map.filter((e) => e.action === 'link').length)
    expect(a.sql.match(/^DO \$\$/gm)).toHaveLength(a.count)
    for (const e of map.filter((x) => x.action === 'unverified')) expect(a.sql).not.toContain(`trim(jp.school_name) = '${e.typed.replace(/'/g, "''")}'`)
  })
  it('writes the log before the update, under the bypass flag, and resets it', () => {
    const { sql: full } = buildMappingSql([link])
    const sql = full.slice(full.indexOf('DO $'))
    expect(sql.indexOf('INSERT INTO public.school_legacy_map_log')).toBeLessThan(sql.indexOf('UPDATE public.jobseeker_profiles'))
    expect(sql).toContain("set_config('peso.school_system_update', '1', true)")
    expect(sql).toContain("set_config('peso.school_system_update', '', true)")
    expect(sql).toContain('jp.school_id IS NULL')
    expect(sql).toContain("s.status = 'approved'")
  })
  it('escapes quotes in typed values and names', () => {
    const { sql } = buildMappingSql([{ typed: "O'Brien Hall", action: 'link', name: "O'Brien Hall", province: 'P', city: 'C' }])
    expect(sql).toContain("trim(jp.school_name) = 'O''Brien Hall'")
    expect(sql).toContain("school_name_norm('O''Brien Hall')")
  })
})
