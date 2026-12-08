import { describe, it, expect } from 'vitest'
import psgc from '../data/psgc.json'
import negros from '../../supabase/seed/schools_negros.json'
import tertiary from '../../supabase/seed/schools_tertiary_ph.json'
import { normalizeSchoolName } from '../utils/schoolName'
import {
  expandAbbreviations,
  fixCasing,
  isMalformed,
  isOpaque,
  mergeDepartments,
  tidySpacing,
  transformRows,
} from '../../scripts/lib/schoolNames.js'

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

  it('has no unexpanded DepEd abbreviation as a whole token', () => {
    const bad = rows.filter((r) => /(?<![\p{L}\p{N}])(ES|PS|CS|IS|NHS|HS|JHS|SHS)(?![\p{L}\p{N}])/u.test(r.name))
    expect(bad.map((r) => r.name)).toEqual([])
  })

  it('has no name made only of upper-case initialisms, no ALL CAPS and no all lower case name', () => {
    const bad = rows.filter((r) => {
      const words = r.name.split(' ')
      const initialisms = words.every((w) => /^[^a-z]+$/.test(w))
      const letters = [...r.name].filter((c) => /\p{L}/u.test(c))
      const lower = letters.length > 0 && letters.every((c) => c === c.toLowerCase())
      return initialisms || lower
    })
    expect(bad.map((r) => r.name)).toEqual([])
  })

  it('has clean whitespace and hyphen spacing', () => {
    const bad = rows.filter(
      (r) => /\s{2,}/.test(r.name) || r.name !== r.name.trim() || /\s-(?!\s)|(?<!\s)-\s/.test(r.name)
    )
    expect(bad.map((r) => r.name)).toEqual([])
  })

  it('has no malformed names', () => {
    expect(rows.filter((r) => isMalformed(r.name)).map((r) => r.name)).toEqual([])
  })

  it('has no two rows in a city that differ only by a JHS/SHS suffix', () => {
    const stripped = new Map()
    const dups = []
    for (const r of rows) {
      const base = r.name.replace(/\s*-?\s*(Junior|Senior) High School$/i, '')
      if (base === r.name) continue
      const key = `${r.province}|${r.city}|${normalizeSchoolName(base)}`
      if (stripped.has(key)) dups.push(r.name)
      stripped.set(key, true)
    }
    const flagged = rows.filter((r) => /\s-\s(JHS|SHS)$|\s-\s(Junior|Senior) High School$/.test(r.name))
    expect(dups).toEqual([])
    expect(flagged.map((r) => r.name)).toEqual([])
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

describe('school name rules (scripts/lib/schoolNames.js)', () => {
  it('rule 1 expands listed abbreviations as whole tokens only', () => {
    expect(expandAbbreviations('Ansulag ES')).toBe('Ansulag Elementary School')
    expect(expandAbbreviations('Baluarte PS')).toBe('Baluarte Primary School')
    expect(expandAbbreviations('Himamaylan CS')).toBe('Himamaylan Central School')
    expect(expandAbbreviations('Handalago IS')).toBe('Handalago Integrated School')
    expect(expandAbbreviations('Quezon NHS')).toBe('Quezon National High School')
    expect(expandAbbreviations('Cruz HS')).toBe('Cruz High School')
    expect(expandAbbreviations('Calatrava SHS')).toBe('Calatrava Senior High School')
    expect(expandAbbreviations('Calatrava JHS')).toBe('Calatrava Junior High School')
    expect(expandAbbreviations('Payao NHS - Namulo Ext.')).toBe('Payao National High School - Namulo Extension')
    expect(expandAbbreviations('Hinigaran ES-A')).toBe('Hinigaran Elementary School-A')
    expect(expandAbbreviations('Tuyom NHS (Guiljungan NHS - Tuyom Ext.)')).toBe(
      'Tuyom National High School (Guiljungan National High School - Tuyom Extension)'
    )
  })

  it('rule 1 leaves unlisted abbreviations and words that merely contain them alone', () => {
    expect(expandAbbreviations('Adriano N. Gayamat MES')).toBe('Adriano N. Gayamat MES')
    expect(expandAbbreviations('Bago City E/S')).toBe('Bago City E/S')
    expect(expandAbbreviations('Cesar Hospital Institute')).toBe('Cesar Hospital Institute')
    expect(expandAbbreviations('Lagha Elementary School')).toBe('Lagha Elementary School')
  })

  it('rule 2 merges JHS/SHS departments into one school and names campuses', () => {
    expect(mergeDepartments('Julio Ledesma NHS - JHS')).toBe('Julio Ledesma NHS')
    expect(mergeDepartments('Julio Ledesma NHS - SHS')).toBe('Julio Ledesma NHS')
    expect(mergeDepartments('Lagha ES (Main)')).toBe('Lagha ES')
    expect(mergeDepartments('Lagha ES (Ext.)')).toBe('Lagha ES Extension')
    const { rows, stats } = transformRows([
      { name: 'Julio Ledesma NHS - JHS', province: 'P', city: 'C', level: 'basic', source_url: 'https://a' },
      { name: 'Julio Ledesma NHS - SHS', province: 'P', city: 'C', level: 'basic', source_url: 'https://a' },
      { name: 'Lagha ES (Main)', province: 'P', city: 'C', level: 'basic', source_url: 'https://a' },
      { name: 'Lagha ES (Ext.)', province: 'P', city: 'C', level: 'basic', source_url: 'https://a' },
    ])
    expect(rows.map((r) => r.name)).toEqual([
      'Julio Ledesma National High School',
      'Lagha Elementary School',
      'Lagha Elementary School Extension',
    ])
    expect(stats.deduped).toBe(1)
  })

  it('rule 3 flags opaque names and drops them unless an override names an official page', () => {
    for (const n of ['ABCS', 'CVGSMS', 'FLES', 'LDLVV IS', 'CNHS - Andres Bonifacio EHS', 'DVFGMNHS - Daga EHS', 'MNHS - Alimatoc EHS', 'Caduha-an NHS - Luna EHS']) {
      expect(isOpaque(n)).toBe(true)
    }
    for (const n of ['Ansulag ES', 'ABKASA Elementary School', 'AGUISAN ES', 'Farm School', 'DOÑA GREGORIA RAMOS MS', 'Bacolod SPED Center']) {
      expect(isOpaque(n)).toBe(false)
    }
    const row = (name) => ({ name, province: 'P', city: 'C', level: 'basic', source_url: 'https://a' })
    const dropped = transformRows([row('ABCS'), row('Bedio ES')])
    expect(dropped.rows.map((r) => r.name)).toEqual(['Bedio Elementary School'])
    expect(dropped.dropped.map((d) => d.name)).toEqual(['ABCS'])
    const fixed = transformRows(
      [row('ABCS')],
      [{ province: 'P', city: 'C', from: 'ABCS', to: 'Full Official Name School', source_url: 'https://gov.example/page' }]
    )
    expect(fixed.rows).toEqual([
      { name: 'Full Official Name School', province: 'P', city: 'C', level: 'basic', source_url: 'https://gov.example/page' },
    ])
  })

  it('rule 3 does not mangle acronyms: ALL CAPS names keep listed abbreviations, nothing becomes Cvgsms', () => {
    expect(fixCasing('AGUISAN ES')).toBe('Aguisan ES')
    expect(fixCasing('DOÑA GREGORIA RAMOS MS')).toBe('Doña Gregoria Ramos MS')
    expect(fixCasing('Ansulag ES')).toBe('Ansulag ES')
    const { rows } = transformRows([{ name: 'CVGSMS', province: 'P', city: 'C', level: 'basic', source_url: 'https://a' }])
    expect(rows).toEqual([])
  })

  it('rule 4 normalises one-sided hyphen spacing and drops malformed names', () => {
    expect(tidySpacing('Carlos Hilado Memorial State Universit -College of Fisheries')).toBe(
      'Carlos Hilado Memorial State Universit - College of Fisheries'
    )
    expect(tidySpacing('Tabu NHS- Canlamay')).toBe('Tabu NHS - Canlamay')
    expect(tidySpacing('Katingal-an ES')).toBe('Katingal-an ES')
    expect(isMalformed('Alfredo E. Marañon Sr. Elem. School (SOF))')).toBe(true)
    expect(isMalformed('Quezon NHS')).toBe(false)
  })

  it('rule 4 repairs the truncated CHED name only through an official-page override', () => {
    const row = { name: 'Carlos Hilado Memorial State Universit -College of Fisheries-Binalbagan', province: 'P', city: 'C', level: 'tertiary', source_url: 'https://ched' }
    const out = transformRows([row], [{ province: 'P', city: 'C', from: row.name, to: 'Carlos Hilado Memorial State University - College of Fisheries-Binalbagan', source_url: 'https://www.unifast.gov.ph/hei-list.html' }])
    expect(out.rows[0].name).toBe('Carlos Hilado Memorial State University - College of Fisheries-Binalbagan')
    expect(out.rows[0].source_url).toBe('https://www.unifast.gov.ph/hei-list.html')
  })

  it('rule 5 trims, collapses whitespace and title-cases ALL CAPS / all lower case', () => {
    expect(tidySpacing('  Quezon   NHS ')).toBe('Quezon NHS')
    expect(fixCasing('CAUAYAN NATIONAL HIGH SCHOOL')).toBe('Cauayan National High School')
    expect(fixCasing('plaza central school')).toBe('Plaza Central School')
    expect(fixCasing('Silliman University')).toBe('Silliman University')
  })

  it('is idempotent: transforming transformed rows changes nothing', () => {
    const all = [...negros, ...tertiary]
    const again = transformRows(all, [])
    expect(again.dropped).toEqual([])
    expect(again.rows).toEqual(all)
  })
})
