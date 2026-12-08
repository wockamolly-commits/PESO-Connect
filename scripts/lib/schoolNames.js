/**
 * Display-name rules for the school seed. The seed JSON holds the output of
 * these rules, so the rules live here as code and are unit tested
 * (src/test/schoolsSeed.test.js). Every rule is idempotent.
 *
 *  1. Expand abbreviations written as whole tokens: ES, PS, CS, IS, NHS, HS, SHS,
 *     JHS, Ext., Extn., E/S, Elem. Unlisted ones (MES, CES, MS, M/S, MHS, FS, FIS)
 *     stay exactly as the source lists them.
 *  2. One school, one row: "X NHS - JHS" / "X NHS - SHS" become "X NHS"; a
 *     parenthetical that only lists JHS/SHS is removed; a trailing "(Main)" is
 *     dropped and "(Ext.)" becomes " Extension" (only valid where the source lists
 *     them as different campuses).
 *  3. Opaque names are replaced from an overrides file that names an official page,
 *     otherwise dropped: names that are only an initialism, contain EHS (not defined
 *     by the source) or, for basic schools, contain a school-specific all-caps
 *     initialism. An embedded initialism is only rewritten when its letters match
 *     the initials of a long name present in the same row.
 *  4. Spacing around a one-sided hyphen is normalised to " - "; dashes and backticks
 *     are replaced; malformed names are dropped; names truncated at source are
 *     replaced from the overrides file.
 *  5. Trim, collapse whitespace, never ALL CAPS or all lower case. Initialism
 *     tokens are never title-cased into fake words.
 *  6. Rows whose city equals their province name (a known source error pattern) are
 *     dropped, and a techvoc row whose name is a prefix of a tertiary row's name in
 *     the same city is dropped.
 */
import { normalizeSchoolName } from '../../src/utils/schoolName.js'

export const EXPANSIONS = {
  ES: 'Elementary School',
  PS: 'Primary School',
  CS: 'Central School',
  IS: 'Integrated School',
  NHS: 'National High School',
  HS: 'High School',
  SHS: 'Senior High School',
  JHS: 'Junior High School',
}

// Abbreviations deliberately left as the source lists them (not on the expansion list).
export const LEFTOVER_ABBREVIATIONS = ['CES', 'FIS', 'FS', 'M/S', 'MES', 'MHS', 'MS']

// Acronyms that may stay upper case when an ALL CAPS name is title-cased.
const KEEP_UPPER = new Set([
  ...Object.keys(EXPANSIONS), ...LEFTOVER_ABBREVIATIONS, 'STI', 'AMA', 'ACLC', 'NU', 'UP', 'TUP', 'PHINMA', 'IT', 'BS',
  'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII', 'NC', 'TESDA', 'CHED',
  'SPED', 'EHS', 'SOF', 'SR', 'JR', 'UST',
])
// Consonant-only words that are titles, not initialisms.
const TITLE_WORDS = new Set(['MRS', 'SGT', 'CPL', 'CPT', 'BRGY', 'STS', 'MSGR', 'ENGR', 'ATTY', 'HON'])
// All-caps names that ARE the school's listed name, so they are not treated as opaque
// initialisms. Each token is the name exactly as the official DepEd NIR directory lists it,
// followed by a school-type phrase (or, for FSC, a religious-order suffix after a person's
// name: "Fr. Gratian Murray, FSC Integrated School"). The value is the page it appears on.
// CAC (La Carlota City) is deliberately NOT here: it stays dropped.
export const ACRONYM_SOURCES = {
  ABKASA: 'https://www.depednir.net/sdo_schools.php?division=2&show=all&page=1', // ABKASA Elementary School, ABKASA National High School (Bacolod City)
  ISLA: 'https://www.depednir.net/sdo_schools.php?division=2&show=all&page=1', // ISLA Elementary School (Bacolod City)
  FSC: 'https://www.depednir.net/sdo_schools.php?division=2&show=all&page=1', // Fr. Gratian Murray, FSC Integrated School (Bacolod City)
  NARRA: 'https://www.depednir.net/sdo_schools.php?division=16&show=all&page=1', // NARRA National High School (Bayawan City)
  SAARBA: 'https://www.depednir.net/sdo_schools.php?division=1&show=all&page=1', // SAARBA Elementary School (Manapla)
  SONEDCO: 'https://www.depednir.net/sdo_schools.php?division=7&show=all&page=1', // SONEDCO Elementary School (Kabankalan City)
  SESCO: 'https://www.depednir.net/sdo_schools.php?division=9&show=all&page=1', // Raymundo Tupas SESCO Extn. (Sagay City)
  TASOF: 'https://www.depednir.net/sdo_schools.php?division=1&show=all&page=1', // Inocencio V. Ferrer SOF (TASOF) (Talisay City)
  NAISHI: 'https://www.depednir.net/sdo_schools.php?division=1&show=all&page=1', // Negros Occ. NAISHI (Hinigaran)
}
const ACRONYM_ALLOW = new Set(Object.keys(ACRONYM_SOURCES))

// Provinces that really have a municipality of the same name (psgc.json lists each) and
// where the CHED row names that municipality (CHED lists other campuses of the same
// university under different municipalities, e.g. Naval). "Bulacan" is NOT here: the
// town is Bulakan, and the source's "Bulacan" is the province name repeated, i.e. a
// province-only placement.
export const SAME_NAME_MUNICIPALITIES = new Set(['Biliran|Biliran', 'Romblon|Romblon', 'Siquijor|Siquijor'])
const SMALL_WORDS = new Set(['of', 'and', 'de', 'del', 'the', 'for', 'in', 'sa', 'ng', 'at', 'la', 'y'])
const BEFORE = '(?<![\\p{L}\\p{N}])'
const AFTER = '(?![\\p{L}\\p{N}])'
const L = (s) => new RegExp(s, 'u')

/**
 * True when an all-caps token of 3+ letters is a school-specific initialism.
 * In a mixed-case source name any such token is deliberate (the source would
 * otherwise have title-cased it). In an ALL CAPS source name every token is upper
 * case, so only tokens that cannot be words qualify: no vowel, ends in HS, or
 * NAS/TVS/CHS. Listed abbreviations, unexpanded leftovers, roman numerals,
 * titles and the acronym allow-list are never initialisms.
 */
export function isInitialismToken(core, mixedCaseSource) {
  if (!/^[A-ZÑ]{3,}$/u.test(core)) return false
  if (EXPANSIONS[core] || KEEP_UPPER.has(core) || TITLE_WORDS.has(core) || ACRONYM_ALLOW.has(core)) return false
  if (mixedCaseSource) return true
  if (!/[AEIOU]/.test(core)) return true
  return /HS$/.test(core) || ['NAS', 'TVS', 'CHS'].includes(core)
}

/** Rules 4 and 5 (spacing part): trim, collapse whitespace, replace dashes/backticks, one-sided hyphen -> " - ". */
export function tidySpacing(name) {
  let n = String(name ?? '').normalize('NFC').replace(/[\u2013\u2014]/g, '-').replace(/`/g, "'")
  n = n.replace(/\s+/g, ' ').trim()
  n = n.replace(/\s+-(?=[^\s-])/gu, ' - ').replace(/(?<=[^\s-])-\s+/gu, ' - ')
  return n.replace(/\s+/g, ' ').trim()
}

function caseKind(n) {
  const letters = [...n].filter((c) => /\p{L}/u.test(c))
  return {
    allUpper: letters.length > 0 && letters.every((c) => c === c.toUpperCase()),
    allLower: letters.length > 0 && letters.every((c) => c === c.toLowerCase()),
  }
}

/** Rule 5 (casing part): title-case names that are ALL CAPS or all lower case; initialisms stay upper case. */
export function fixCasing(name) {
  const n = name
  const { allUpper, allLower } = caseKind(n)
  if (!allUpper && !allLower) return n
  return n
    .split(' ')
    .map((w, i) => {
      // hyphenated parts are judged separately ("DMLMHS-HPCO")
      return w
        .split('-')
        .map((part) => {
          const core = part.replace(/[^\p{L}]/gu, '')
          if (allUpper && (KEEP_UPPER.has(core) || isInitialismToken(core, false))) return part
          if (i > 0 && SMALL_WORDS.has(part.toLowerCase())) return part.toLowerCase()
          return part.replace(/\p{L}+/gu, (p) => p[0].toUpperCase() + p.slice(1).toLowerCase())
        })
        .join('-')
    })
    .join(' ')
}

/** Rules 4 and 5 combined. */
export function tidyName(name) {
  return fixCasing(tidySpacing(name))
}

const DEPT = '(?:JHS|SHS|Junior High School|Senior High School)'

/** Rule 2: merge department suffixes and campus markers. */
export function mergeDepartments(name) {
  let n = name
  n = n.replace(L(`\\s*-\\s*(JHS|SHS)${AFTER}\\s*$`), '')
  // a parenthetical that only lists departments, e.g. "(Junior High School & Senior High School)"
  n = n.replace(new RegExp(`\\s*\\(\\s*${DEPT}(?:\\s*(?:&|and|,|/)\\s*${DEPT})*\\s*\\)`, 'g'), '')
  n = n.replace(/\s*\(\s*Main\s*\)\s*$/i, '')
  n = n.replace(/\s*\(\s*Ext\.?\s*\)\s*$/i, ' Extension')
  return n.replace(/\s+/g, ' ').trim()
}

/** Rule 1: expand listed abbreviations written as whole tokens. */
export function expandAbbreviations(name) {
  let n = name
  for (const [abbr, full] of Object.entries(EXPANSIONS)) {
    n = n.replace(new RegExp(`${BEFORE}${abbr}${AFTER}`, 'gu'), full)
  }
  n = n.replace(L(`${BEFORE}E/S${AFTER}`), 'Elementary School')
  n = n.replace(L(`${BEFORE}Elem\\.?\\s*(?=School)`), 'Elementary ')
  n = n.replace(L(`${BEFORE}Elem\\.?${AFTER}`), 'Elementary')
  n = n.replace(L(`${BEFORE}Extn\\.?${AFTER}`), 'Extension')
  n = n.replace(L(`${BEFORE}Ext\\.?${AFTER}`), 'Extension')
  n = n.replace(/\bEXT\.(?=\W|$)/g, 'Extension')
  return n.replace(/\s+/g, ' ').trim()
}

// Words that name a kind of institution. A source name that spells one out
// ("... Elementary School") is trusted as the official long form.
const TYPE_WORDS = new Set([
  'school', 'college', 'university', 'institute', 'academy', 'center', 'centre', 'seminary',
  'campus', 'foundation', 'polytechnic', 'colleges', 'schools', 'institution', 'paaralan', 'paaralang',
])
const FILLER = new Set(['national', 'high', 'elementary', 'primary', 'central', 'integrated', 'senior', 'junior', 'extension', 'stand', 'alone', 'of', 'and', 'the', 'annex', 'inc'])

const TYPE_ABBR = new Set(['MES', 'CES', 'MS', 'MHS', 'FS', 'FIS'])

function tokensOf(part) {
  return part.split(/[\s()/,]+/).map((t) => t.replace(/^[-.]+|[-.]+$/g, '')).filter(Boolean)
}

/**
 * A part is opaque when it holds no real word. A real word is a token that is not
 * filler or a listed abbreviation and either has lower-case letters (mixed case in
 * the source) or, when the source is ALL CAPS, has a vowel and sits in a name that
 * spells out or abbreviates a type of institution. Abbreviations from EXPANSIONS
 * count as a type indicator but never as a distinctive word.
 */
function partIsOpaque(part, nameHasType) {
  const toks = tokensOf(part)
  if (toks.length === 0) return true
  return !toks.some((t) => {
    if (FILLER.has(t.toLowerCase()) || TYPE_WORDS.has(t.toLowerCase()) || EXPANSIONS[t]) return false
    if (t.replace(/[^\p{L}]/gu, '').length < 3) return false
    if (TYPE_ABBR.has(t)) return false
    if (/\p{Ll}/u.test(t)) return true
    return nameHasType && /[AEIOUÑ]/u.test(t)
  })
}

/**
 * Rule 3, applied to the space-tidied name BEFORE casing and abbreviation expansion: true when the
 * name or its part before " - " is only initialisms, or contains EHS (which the
 * source does not define).
 */
export function isOpaque(name, level = 'basic') {
  if (/(?<![\p{L}\p{N}])EHS(?![\p{L}\p{N}])/u.test(name)) return true
  const toks = tokensOf(name)
  const nameHasType =
    toks.some((t) => TYPE_WORDS.has(t.toLowerCase()) || EXPANSIONS[t] || TYPE_ABBR.has(t)) ||
    /(?<![\p{L}])[EM]\/S(?![\p{L}])/u.test(name)
  // Colleges and training centres keep their proper names even when the distinctive part is a brand acronym.
  if (level !== 'basic' && toks.some((t) => TYPE_WORDS.has(t.toLowerCase())) && name.split(' - ')[0] === name) return false
  if (partIsOpaque(name, nameHasType)) return true
  const parent = name.split(' - ')[0]
  return parent !== name && partIsOpaque(parent, nameHasType)
}

/**
 * Rule 3 (embedded initialisms). Finds school-specific initialism tokens in a
 * space-tidied name. A token is rewritten only when the same row spells out a
 * run of words whose initials are exactly the token's letters. Returns the
 * (possibly rewritten) name and the tokens that could not be resolved.
 */
export function resolveInitialisms(name) {
  const { allUpper } = caseKind(name)
  const words = name.split(' ')
  const unresolved = []
  const out = words.map((w, idx) => {
    return w
      .split('-')
      .map((part) => {
        const core = part.replace(/[^\p{L}]/gu, '')
        if (!isInitialismToken(core, !allUpper) && !isMangledToken(core)) return part
        const initials = (ws) => ws.map((x) => x.replace(/^[^\p{L}]+/u, '')[0]?.toUpperCase() ?? '').join('')
        for (let i = 0; i + core.length <= words.length; i++) {
          if (idx >= i && idx < i + core.length) continue
          const span = words.slice(i, i + core.length)
          if (span.some((x) => !/^[\p{L}]/u.test(x.replace(/^[^\p{L}]+/u, '')))) continue
          if (initials(span) === core) return part.replace(core, span.join(' '))
        }
        unresolved.push(core)
        return part
      })
      .join('-')
  })
  return { name: out.join(' '), unresolved }
}

/** Rule 4: names that are malformed at source (unbalanced brackets, dangling hyphen or comma) cannot be repaired by rule. */
export function isMalformed(name) {
  const count = (re) => (name.match(re) || []).length
  return (
    count(/\(/g) !== count(/\)/g) ||
    /^[\s,-]|[\s,-]$/.test(name) ||
    /\s-\s*$/.test(name)
  )
}

/** Build-time guard: a title-cased consonant cluster (e.g. "Nhs", "Pnhs") is a mangled acronym. */
export const MANGLED_ACRONYM = /^[A-Z][bcdfghjklmnpqrstvwxz]{2,}$/
// Real words (not acronyms) that happen to match MANGLED_ACRONYM.
export const NOT_ACRONYM = new Set(['Inc', 'Art', 'Arts', 'Old', 'Ong', 'Ang', 'Ing', 'Occ', 'Ark', 'Ext', 'Extn', 'And', 'All', 'Acts'])
export const isMangledToken = (tok) => MANGLED_ACRONYM.test(tok) && !NOT_ACRONYM.has(tok)
export function findMangledAcronyms(rows) {
  const bad = []
  for (const r of rows) {
    for (const tok of r.name.split(/[^\p{L}]+/u)) if (isMangledToken(tok)) bad.push(`${r.name} (${tok})`)
  }
  return bad
}

const normKey = (s) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/**
 * Apply every rule to seed rows.
 * overrides: [{ province, city, from, to, source_url }] confirmed on an official page
 *   (unresolved names are simply dropped).
 * Returns { rows, stats, dropped }; each dropped entry has a `why`.
 */
export function transformRows(rows, overrides = []) {
  const stats = {
    expanded: 0, merged: 0, overridden: 0, dropped: 0, malformed: 0, initialismDropped: 0,
    initialismRewritten: 0, cityEqualsProvince: 0, deduped: 0, techvocPrefixDropped: 0,
  }
  const dropped = []
  const drop = (r, why, stat) => {
    stats[stat]++
    dropped.push({ name: r.name, province: r.province, city: r.city, level: r.level, why })
  }
  const ov = new Map(overrides.map((o) => [`${o.province}|${o.city}|${o.from}`, o]))
  const out = new Map()
  for (const r of rows) {
    // a city equal to the province is a province-only fallback unless that municipality really exists
    if (normKey(r.city) === normKey(r.province) && !SAME_NAME_MUNICIPALITIES.has(`${r.province}|${r.city}`)) {
      drop(r, 'city equals province (province-only fallback)', 'cityEqualsProvince')
      continue
    }
    const tidy = tidySpacing(r.name)
    const key = `${r.province}|${r.city}|`
    let row = { ...r }
    const o = ov.get(key + r.name) || ov.get(key + tidy)
    if (o) {
      row = { ...r, name: tidyName(o.to), source_url: o.source_url }
      stats.overridden++
    } else {
      if (isMalformed(tidy)) { drop(r, 'malformed', 'malformed'); continue }
      let merged = mergeDepartments(tidy)
      if (merged !== tidy) stats.merged++
      if (r.level === 'basic') {
        const res = resolveInitialisms(merged)
        if (res.unresolved.length) { drop(r, `unresolved initialism ${res.unresolved.join(',')}`, 'initialismDropped'); continue }
        if (res.name !== merged) { stats.initialismRewritten++; merged = res.name }
      }
      if (isOpaque(merged, r.level)) { drop(r, 'opaque', 'dropped'); continue }
      const cased = fixCasing(merged)
      const expanded = expandAbbreviations(cased)
      if (expanded !== cased) stats.expanded++
      row.name = expanded
    }
    const k = `${row.province}|${row.city}|${normKey(row.name)}`
    if (out.has(k)) { stats.deduped++; continue }
    out.set(k, row)
  }
  // a techvoc row whose normalised name is a prefix of a tertiary row's name in the same city
  const tertiary = [...out.values()].filter((r) => r.level === 'tertiary')
  const result = []
  for (const row of out.values()) {
    if (row.level === 'techvoc') {
      const n = normalizeSchoolName(row.name)
      const hit = tertiary.find(
        (t) => t.province === row.province && t.city === row.city && normalizeSchoolName(t.name).startsWith(`${n} `)
      )
      if (hit) {
        stats.techvocPrefixDropped++
        dropped.push({ name: row.name, province: row.province, city: row.city, level: row.level, why: `prefix of tertiary "${hit.name}"` })
        continue
      }
    }
    result.push(row)
  }
  return { rows: result, stats, dropped }
}
