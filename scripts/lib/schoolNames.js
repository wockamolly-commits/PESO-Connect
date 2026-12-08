/**
 * Display-name rules for the school seed. The seed JSON holds the output of
 * these rules, so the rules live here as code and are unit tested
 * (src/test/schoolsSeed.test.js). Every rule is idempotent.
 *
 *  1. Expand standard DepEd abbreviations written as whole tokens.
 *  2. One school, one row: "X NHS - JHS" / "X NHS - SHS" become "X NHS";
 *     a trailing "(Main)" is dropped and "(Ext.)" becomes " Extension"
 *     (only valid where the source lists them as different campuses).
 *  3. Names that are still only an initialism (or contain EHS, which the source
 *     does not define) are "opaque": they are replaced from an overrides file
 *     that names an official page, otherwise dropped.
 *  4. Spacing around a one-sided hyphen is normalised to " - "; names truncated
 *     at source are replaced from the overrides file or dropped.
 *  5. Trim, collapse whitespace, never ALL CAPS or all lower case.
 */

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

// Acronyms that may stay upper case when an ALL CAPS name is title-cased.
const KEEP_UPPER = new Set([
  ...Object.keys(EXPANSIONS), 'STI', 'AMA', 'ACLC', 'NU', 'UP', 'TUP', 'PHINMA', 'IT', 'BS',
  'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII', 'NC', 'TESDA', 'CHED',
  'MES', 'CES', 'MS', 'MHS', 'FS', 'FIS', 'SPED', 'EHS', 'SOF', 'SR', 'JR', 'UST',
])
const SMALL_WORDS = new Set(['of', 'and', 'de', 'del', 'the', 'for', 'in', 'sa', 'ng', 'at', 'la', 'y'])
const BEFORE = '(?<![\\p{L}\\p{N}])'
const AFTER = '(?![\\p{L}\\p{N}])'
const L = (s) => new RegExp(s, 'u')

/** Rules 4 and 5 (spacing part): trim, collapse whitespace, one-sided hyphen -> " - ". */
export function tidySpacing(name) {
  let n = String(name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim()
  n = n.replace(/\s+-(?=[^\s-])/gu, ' - ').replace(/(?<=[^\s-])-\s+/gu, ' - ')
  return n.replace(/\s+/g, ' ').trim()
}

/** Rule 5 (casing part): title-case names that are ALL CAPS or all lower case. */
export function fixCasing(name) {
  const n = name
  const letters = [...n].filter((c) => /\p{L}/u.test(c))
  const allUpper = letters.length > 0 && letters.every((c) => c === c.toUpperCase())
  const allLower = letters.length > 0 && letters.every((c) => c === c.toLowerCase())
  if (!allUpper && !allLower) return n
  return n
    .split(' ')
    .map((w, i) => {
      const core = w.replace(/[^\p{L}]/gu, '')
      if (allUpper && KEEP_UPPER.has(core)) return w
      if (i > 0 && SMALL_WORDS.has(w.toLowerCase())) return w.toLowerCase()
      return w.replace(/\p{L}+/gu, (p) => p[0].toUpperCase() + p.slice(1).toLowerCase())
    })
    .join(' ')
}

/** Rules 4 and 5 combined. */
export function tidyName(name) {
  return fixCasing(tidySpacing(name))
}

/** Rule 2: merge department suffixes and campus markers. */
export function mergeDepartments(name) {
  let n = name
  n = n.replace(L(`\\s*-\\s*(JHS|SHS)${AFTER}\\s*$`), '')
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

export function transformName(rawName) {
  return expandAbbreviations(mergeDepartments(tidyName(rawName)))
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

/**
 * Apply every rule to seed rows.
 * overrides: [{ province, city, from, to, source_url }] confirmed on an official page
 *   (`to: null` is not allowed; unresolved names are simply dropped).
 * Returns { rows, stats, dropped }.
 */
export function transformRows(rows, overrides = []) {
  const stats = { expanded: 0, merged: 0, overridden: 0, dropped: 0, malformed: 0, deduped: 0 }
  const dropped = []
  const ov = new Map(overrides.map((o) => [`${o.province}|${o.city}|${o.from}`, o]))
  const out = new Map()
  for (const r of rows) {
    const tidy = tidySpacing(r.name)
    const key = `${r.province}|${r.city}|`
    let row = { ...r }
    const o = ov.get(key + r.name) || ov.get(key + tidy)
    if (o) {
      row = { ...r, name: tidyName(o.to), source_url: o.source_url }
      stats.overridden++
    } else {
      if (isMalformed(tidy)) {
        stats.malformed++
        dropped.push({ name: r.name, province: r.province, city: r.city, why: 'malformed' })
        continue
      }
      const merged = mergeDepartments(tidy)
      if (merged !== tidy) stats.merged++
      if (isOpaque(merged, r.level)) {
        stats.dropped++
        dropped.push({ name: r.name, province: r.province, city: r.city })
        continue
      }
      const expanded = expandAbbreviations(fixCasing(merged))
      if (expanded !== fixCasing(merged)) stats.expanded++
      row.name = expanded
    }
    const k = `${row.province}|${row.city}|${row.name.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`
    if (out.has(k)) { stats.deduped++; continue }
    out.set(k, row)
  }
  return { rows: [...out.values()], stats, dropped }
}
