import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../config/supabase', () => ({
  supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } },
}))

import { supabase } from '../config/supabase'
import { listSchools, getSchool, submitSchool, requestSchoolVerification } from './schoolService'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('listSchools', () => {
  it('calls list_schools with p_province and p_city', async () => {
    const rows = [{ id: 's1', name: 'A School', level: 'tertiary' }]
    supabase.rpc.mockResolvedValue({ data: rows, error: null })
    await expect(listSchools('Negros Occidental', 'San Carlos City')).resolves.toEqual(rows)
    expect(supabase.rpc).toHaveBeenCalledWith('list_schools', {
      p_province: 'Negros Occidental',
      p_city: 'San Carlos City',
    })
  })

  it('returns an empty array when there is no data', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: null })
    await expect(listSchools('P', 'C')).resolves.toEqual([])
  })

  it('throws when the RPC errors', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    await expect(listSchools('P', 'C')).rejects.toThrow()
  })
})

describe('getSchool', () => {
  it('calls get_school with p_id and returns the first row', async () => {
    const row = { id: 's1', name: 'A', province: 'P', city: 'C', status: 'approved' }
    supabase.rpc.mockResolvedValue({ data: [row], error: null })
    await expect(getSchool('s1')).resolves.toEqual(row)
    expect(supabase.rpc).toHaveBeenCalledWith('get_school', { p_id: 's1' })
  })

  it('returns null when no row is found', async () => {
    supabase.rpc.mockResolvedValue({ data: [], error: null })
    await expect(getSchool('missing')).resolves.toBeNull()
  })
})

describe('submitSchool', () => {
  it('calls submit_school with p_name, p_province and p_city and returns the row', async () => {
    const row = { id: 's2', name: 'Tanon College', status: 'pending' }
    supabase.rpc.mockResolvedValue({ data: [row], error: null })
    await expect(submitSchool({ name: 'Tanon College', province: 'P', city: 'C' })).resolves.toEqual(row)
    expect(supabase.rpc).toHaveBeenCalledWith('submit_school', {
      p_name: 'Tanon College',
      p_province: 'P',
      p_city: 'C',
    })
  })

  it.each([
    ['school_submission_limit', "You've added several schools today. Please try again tomorrow or contact PESO."],
    ['school_name_too_short', 'Please enter the full name of your school.'],
    ['school_name_too_long', 'That school name is too long.'],
    ['not_authenticated', "We couldn't save your school right now. Please try again."],
    ['something else entirely', "We couldn't save your school right now. Please try again."],
  ])('maps %s to a friendly message', async (code, message) => {
    supabase.rpc.mockResolvedValue({ data: null, error: { message: `ERROR: ${code}` } })
    await expect(submitSchool({ name: 'x', province: 'P', city: 'C' })).rejects.toThrow(message)
  })
})

describe('requestSchoolVerification', () => {
  it('invokes verify-school with the school id', async () => {
    supabase.functions.invoke.mockResolvedValue({ data: {}, error: null })
    await requestSchoolVerification('s2')
    expect(supabase.functions.invoke).toHaveBeenCalledWith('verify-school', { body: { school_id: 's2' } })
  })

  it('resolves when the invoke rejects', async () => {
    supabase.functions.invoke.mockRejectedValue(new Error('network'))
    await expect(requestSchoolVerification('s2')).resolves.toBeUndefined()
  })

  it('resolves when the invoke returns an error', async () => {
    supabase.functions.invoke.mockResolvedValue({ data: null, error: { message: 'nope' } })
    await expect(requestSchoolVerification('s2')).resolves.toBeUndefined()
  })

  it('resolves when invoke throws synchronously', async () => {
    supabase.functions.invoke.mockImplementation(() => { throw new Error('sync') })
    await expect(requestSchoolVerification('s2')).resolves.toBeUndefined()
  })
})
