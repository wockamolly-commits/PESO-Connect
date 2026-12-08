import { describe, it, expect } from 'vitest'
import { mergeInsightsBySkill, findSkillGaps } from './SkillInsights'

const row = (skill_name, category, demand_count, supply_count) => ({
  skill_name,
  category,
  demand_count,
  supply_count,
  gap_ratio: demand_count ? Math.round((supply_count / demand_count) * 1000) / 10 : 0,
})

describe('mergeInsightsBySkill', () => {
  it('merges the same skill across categories, summing demand but not supply', () => {
    const merged = mergeInsightsBySkill([
      row('MS Office', 'it', 2, 5),
      row('ms office ', 'retail', 1, 5),
      row('React', 'it', 2, 1),
    ])

    expect(merged).toHaveLength(2)
    expect(merged[0]).toMatchObject({ skill_name: 'MS Office', demand_count: 3, supply_count: 5 })
    expect(merged[0].gap_ratio).toBeCloseTo(166.7, 1)
  })

  it('sorts by demand, then by the widest gap', () => {
    const merged = mergeInsightsBySkill([
      row('Baking', 'hospitality', 1, 1),
      row('Customer Service', 'it', 2, 5),
      row('React', 'it', 2, 1),
    ])

    expect(merged.map(s => s.skill_name)).toEqual(['React', 'Customer Service', 'Baking'])
  })

  it('handles string counts and empty input', () => {
    expect(mergeInsightsBySkill(null)).toEqual([])
    expect(mergeInsightsBySkill([row('React', 'it', 2, '1')])[0].supply_count).toBe(1)
  })
})

describe('findSkillGaps', () => {
  it('flags zero-supply skills and skills at or below half coverage', () => {
    const gaps = findSkillGaps(mergeInsightsBySkill([
      row('Animation', 'it', 1, 0),     // nobody has it
      row('React', 'it', 2, 1),         // exactly 50%
      row('Baking', 'hospitality', 1, 1),
      row('Customer Service', 'it', 2, 5),
    ]))

    expect(gaps.map(s => s.skill_name)).toEqual(['Animation', 'React'])
  })

  it('does not flag a skill whose supply covers more than half of demand', () => {
    expect(findSkillGaps(mergeInsightsBySkill([row('Typing Skills', 'it', 4, 3)]))).toEqual([])
  })
})
