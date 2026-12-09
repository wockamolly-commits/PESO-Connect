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
      expect(keys).toEqual(e.action === 'link' ? ['action', 'city', 'name', ...(e.note ? ['note'] : []), 'province', 'typed'] : ['action', 'reason', 'typed'])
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
    const upv = map.find((e) => e.typed === 'University of the Philippines Visayas')
    expect(upv.action).toBe('unverified')
    expect(upv.reason).toMatch(/Miagao/)
    expect(upv.reason).toMatch(/Tacloban/)
    for (const t of ['Caraga State University', 'Carlos Hilado Memorial State University', 'West Visayas State University']) {
      expect(map.find((e) => e.typed === t).action).toBe('unverified')
    }
  })

  it('keeps Diliman as a link with its reason recorded', () => {
    const d = map.find((e) => e.typed === 'University of the Philippines Diliman')
    expect(d).toMatchObject({ action: 'link', city: 'Quezon City' })
    expect(d.note).toMatch(/itself the campus/)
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
  it('rejects values containing a dollar-quote delimiter', () => {
    expect(() => validateLegacyMap([{ ...unver, reason: 'x $legacy_map$ y' }], seed)).toThrow(/dollar-quote/)
    expect(() => validateLegacyMap([{ ...unver, typed: 'a $$ b' }], seed)).toThrow(/dollar-quote/)
    expect(() => validateLegacyMap([{ ...link, note: 'n $legacy_map$' }], seed)).toThrow(/dollar-quote/)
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
    expect(a.sql.match(/^DO \$legacy_map\$$/gm)).toHaveLength(a.count)
    expect(a.sql.match(/^END \$legacy_map\$;$/gm)).toHaveLength(a.count)
    // no transaction control outside comments (the documented revert is a comment)
    for (const line of a.sql.split('\n')) if (!line.startsWith('--')) expect(line).not.toMatch(/BEGIN;|COMMIT;/)
    for (const e of map.filter((x) => x.action === 'unverified')) expect(a.sql).not.toContain(`trim(jp.school_name) = '${e.typed.replace(/'/g, "''")}'`)
  })
  it('writes the log before the update, under the bypass flag, and resets it', () => {
    const { sql: full } = buildMappingSql([link])
    const sql = full.slice(full.indexOf('DO $legacy_map$'))
    expect(sql.indexOf('INSERT INTO public.school_legacy_map_log')).toBeLessThan(sql.indexOf('UPDATE public.jobseeker_profiles'))
    expect(sql).toContain("set_config('peso.school_system_update', '1', true)")
    expect(sql).toContain("set_config('peso.school_system_update', '', true)")
    expect(sql).toContain('FOR UPDATE')
    expect(sql.split("school_id IS NULL AND trim(jp.school_name) = 'Tañon College'")).toHaveLength(3)
    expect(sql).toContain('old_updated_at')
    expect(sql).toContain("s.status = 'approved'")
  })
  it('documents a guarded revert that sets the bypass flag', () => {
    const { sql } = buildMappingSql([link])
    expect(sql).toContain('AND jobseeker_profiles.school_id = l.new_school_id')
    expect(sql).toContain('restores school_name from the log')
  })
  it('documents the revert inside one transaction with a transaction-local bypass flag', () => {
    const { sql } = buildMappingSql([link])
    const header = sql.slice(0, sql.indexOf('CREATE TABLE'))
    const lines = header.split('\n')
    const at = (text) => lines.findIndex((l) => l === text)
    const begin = at('--   BEGIN;')
    const set = at("--   SELECT set_config('peso.school_system_update', '1', true);")
    const update = at('--   UPDATE public.jobseeker_profiles')
    const reset = at("--   SELECT set_config('peso.school_system_update', '', true);")
    const commit = at('--   COMMIT;')
    expect(begin).toBeGreaterThan(-1)
    expect(set).toBeGreaterThan(begin)
    expect(update).toBeGreaterThan(set)
    expect(reset).toBeGreaterThan(update)
    expect(commit).toBeGreaterThan(reset)
    // a session-level flag would stay on a pooled connection
    expect(sql).not.toMatch(/set_config\('peso\.school_system_update',\s*'[^']*',\s*false\)/)
    expect(header).toMatch(/Do not run the revert twice/)
    expect(header).toMatch(/Reverted profiles are skipped on re-run \(delete their log rows to re-map\)/)
    // only this migration's log rows are reverted (admins write to the same log)
    expect(header).toContain("AND l.source = 'migration'")
    // a later log row (an admin link back to the same school) owns the current link
    expect(header).toContain('--      AND NOT EXISTS (SELECT 1 FROM public.school_legacy_map_log a')
    expect(header).toContain('WHERE a.profile_id = l.profile_id AND a.mapped_at > l.mapped_at);')
    // the generator must not depend on a column only 202612090009 adds
    expect(sql).not.toContain('linked_by')
  })
  it('skips a profile that already has a log row, whatever constraints the log has', () => {
    const { sql } = buildMappingSql([link])
    expect(sql).toContain("source          text        NOT NULL DEFAULT 'migration'")
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'migration'")
    expect(sql).toMatch(/WHERE NOT EXISTS \(SELECT 1 FROM public\.school_legacy_map_log x WHERE x\.profile_id = c\.id\)/)
    expect(sql).not.toContain('ON CONFLICT (profile_id)')
  })
  it('keeps every value of the per-entry comment on one line', () => {
    const { sql } = buildMappingSql([{ typed: 'T\nx', action: 'link', name: 'N\ny', province: 'P\n; DROP TABLE x;', city: 'C\r\nD' }])
    expect(sql).toContain('\n-- T x -> N y (C D, P ; DROP TABLE x;)\nDO $legacy_map$\n')
  })
  it('escapes quotes in typed values and names', () => {
    const { sql } = buildMappingSql([{ typed: "O'Brien Hall", action: 'link', name: "O'Brien Hall", province: 'P', city: 'C' }])
    expect(sql).toContain("trim(jp.school_name) = 'O''Brien Hall'")
    expect(sql).toContain("school_name_norm('O''Brien Hall')")
  })
})
