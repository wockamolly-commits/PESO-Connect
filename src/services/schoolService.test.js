import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../config/supabase', () => ({
  supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } },
}))

import { supabase } from '../config/supabase'
import {
  listSchools, getSchool, submitSchool, requestSchoolVerification,
  adminListSchools, adminReviewSchool, adminAddSchool, getSchoolHiringStats,
  resolveSchoolPair, adminListUnlinkedSchoolNames, adminLinkTypedSchool,
} from './schoolService'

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

describe('resolveSchoolPair', () => {
  const row = (over = {}) => ({ id: 's1', name: 'Saint Zzyzx Academy', province: 'P', city: 'C', status: 'approved', ...over })

  it('returns the official name of an approved school that was renamed', async () => {
    supabase.rpc.mockResolvedValue({ data: [row()], error: null })
    await expect(resolveSchoolPair({ school_id: 's1', school_name: 'St. Zzyzx Academy' }))
      .resolves.toEqual({ school_id: 's1', school_name: 'Saint Zzyzx Academy' })
    expect(supabase.rpc).toHaveBeenCalledWith('get_school', { p_id: 's1' })
  })

  it('returns the surviving school when the picked one was merged', async () => {
    supabase.rpc.mockResolvedValue({ data: [row({ id: 'survivor', name: 'Zzyzx Technical Institute' })], error: null })
    await expect(resolveSchoolPair({ school_id: 'old', school_name: 'Zzyzx Tech' }))
      .resolves.toEqual({ school_id: 'survivor', school_name: 'Zzyzx Technical Institute' })
  })

  it('keeps the link of a school that is still pending', async () => {
    supabase.rpc.mockResolvedValue({ data: [row({ name: 'St. Zzyzx Academy', status: 'pending' })], error: null })
    await expect(resolveSchoolPair({ school_id: 's1', school_name: 'St. Zzyzx Academy' }))
      .resolves.toEqual({ school_id: 's1', school_name: 'St. Zzyzx Academy' })
  })

  it('drops the link to a rejected school and keeps the text the user has', async () => {
    supabase.rpc.mockResolvedValue({ data: [row({ status: 'rejected' })], error: null })
    await expect(resolveSchoolPair({ school_id: 's1', school_name: 'My Typed School' }))
      .resolves.toEqual({ school_id: null, school_name: 'My Typed School' })
  })

  it('drops the link when the school no longer exists', async () => {
    supabase.rpc.mockResolvedValue({ data: [], error: null })
    await expect(resolveSchoolPair({ school_id: 'gone', school_name: 'My Typed School' }))
      .resolves.toEqual({ school_id: null, school_name: 'My Typed School' })
  })

  it.each([null, undefined, ''])('returns the input unchanged without a lookup when school_id is %j', async (school_id) => {
    const input = { school_id, school_name: 'Legacy Text' }
    await expect(resolveSchoolPair(input)).resolves.toBe(input)
    expect(supabase.rpc).not.toHaveBeenCalled()
  })

  it('returns the input unchanged when the lookup fails, so a save is never blocked', async () => {
    const input = { school_id: 's1', school_name: 'St. Zzyzx Academy' }
    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'network down' } })
    await expect(resolveSchoolPair(input)).resolves.toBe(input)
    supabase.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(resolveSchoolPair(input)).resolves.toBe(input)
  })

  it('treats a row without a usable id, name or status as a failed lookup', async () => {
    const input = { school_id: 's1', school_name: 'St. Zzyzx Academy' }
    supabase.rpc.mockResolvedValue({ data: [{ id: 's1', name: '', status: 'approved' }], error: null })
    await expect(resolveSchoolPair(input)).resolves.toBe(input)
    supabase.rpc.mockResolvedValue({ data: [{ id: 's1', name: 'X' }], error: null })
    await expect(resolveSchoolPair(input)).resolves.toBe(input)
  })
})

describe('adminListUnlinkedSchoolNames', () => {
  it('calls admin_list_unlinked_school_names with the exact parameter names and coerces counts', async () => {
    supabase.rpc.mockResolvedValue({
      data: [{ typed_name: 'San Carlos City Technical School', profiles: '25', hired_profiles: 3, total_count: '20' }],
      error: null,
    })
    await expect(adminListUnlinkedSchoolNames({ search: 'tech', limit: 10, offset: 20 })).resolves.toEqual([
      { typed_name: 'San Carlos City Technical School', profiles: 25, hired_profiles: 3, total_count: 20 },
    ])
    expect(supabase.rpc).toHaveBeenCalledWith('admin_list_unlinked_school_names', {
      p_search: 'tech', p_limit: 10, p_offset: 20,
    })
  })

  it('uses defaults and returns [] when there is no data', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: null })
    await expect(adminListUnlinkedSchoolNames()).resolves.toEqual([])
    expect(supabase.rpc).toHaveBeenCalledWith('admin_list_unlinked_school_names', {
      p_search: '', p_limit: 50, p_offset: 0,
    })
  })

  it('throws a readable permission error for 42501', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'insufficient_privilege' } })
    await expect(adminListUnlinkedSchoolNames()).rejects.toThrow("You don't have permission to manage schools.")
  })
})

describe('adminLinkTypedSchool', () => {
  it('calls admin_link_typed_school and returns the number of profiles linked', async () => {
    supabase.rpc.mockResolvedValue({ data: 25, error: null })
    await expect(adminLinkTypedSchool({ typedName: 'San Carlos City Technical School', schoolId: 's9' })).resolves.toBe(25)
    expect(supabase.rpc).toHaveBeenCalledWith('admin_link_typed_school', {
      p_typed_name: 'San Carlos City Technical School', p_school_id: 's9',
    })
  })

  it('returns 0 when nothing was linked', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: null })
    await expect(adminLinkTypedSchool({ typedName: 'X', schoolId: 's9' })).resolves.toBe(0)
  })

  it.each([
    [{ code: '22023', message: 'school_not_approved: profiles can only be linked to an approved school' }, 'You can only link to an approved school. Search again and choose another.'],
    [{ code: '22023', message: 'typed_name_required' }, 'Choose a school name to link.'],
    [{ code: '42501', message: 'insufficient_privilege' }, "You don't have permission to manage schools."],
    [{ code: 'XX000', message: 'kaboom' }, "We couldn't complete that. Please try again."],
  ])('maps %j to a readable message', async (error, message) => {
    supabase.rpc.mockResolvedValue({ data: null, error })
    const call = adminLinkTypedSchool({ typedName: 'X', schoolId: 's9' })
    await expect(call).rejects.toThrow(message)
    await expect(call).rejects.toMatchObject({ userFacing: true })
  })
})

describe('adminListSchools', () => {
  it('calls admin_list_schools with the exact parameter names', async () => {
    const rows = [{ id: 's1', total_count: 1 }]
    supabase.rpc.mockResolvedValue({ data: rows, error: null })
    await expect(adminListSchools({ status: 'pending', search: 'abc', limit: 10, offset: 20 })).resolves.toEqual(rows)
    expect(supabase.rpc).toHaveBeenCalledWith('admin_list_schools', {
      p_status: 'pending', p_search: 'abc', p_limit: 10, p_offset: 20,
    })
  })

  it('uses defaults and returns [] when there is no data', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: null })
    await expect(adminListSchools({ status: 'approved' })).resolves.toEqual([])
    expect(supabase.rpc).toHaveBeenCalledWith('admin_list_schools', {
      p_status: 'approved', p_search: '', p_limit: 50, p_offset: 0,
    })
  })

  it('throws a readable permission error for 42501', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'insufficient_privilege' } })
    await expect(adminListSchools({ status: 'pending' })).rejects.toThrow("You don't have permission to manage schools.")
  })
})

describe('adminReviewSchool', () => {
  it('sends every parameter, defaulting the optional ones to null', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: null })
    await adminReviewSchool({ schoolId: 's1', action: 'approve' })
    expect(supabase.rpc).toHaveBeenCalledWith('admin_review_school', {
      p_school_id: 's1', p_action: 'approve', p_name: null, p_province: null,
      p_city: null, p_level: null, p_merge_into: null,
    })
  })

  it('passes edited fields and the merge target', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: null })
    await adminReviewSchool({
      schoolId: 's1', action: 'merge', name: 'N', province: 'P', city: 'C', level: 'basic', mergeInto: 's2',
    })
    expect(supabase.rpc).toHaveBeenCalledWith('admin_review_school', {
      p_school_id: 's1', p_action: 'merge', p_name: 'N', p_province: 'P',
      p_city: 'C', p_level: 'basic', p_merge_into: 's2',
    })
  })

  it.each([
    [{ code: '23505', message: 'school_already_exists: x' }, 'A school with this name already exists in that city. Merge into it instead.'],
    [{ code: '22023', message: 'school_already_rejected' }, 'This school was already rejected.'],
    [{ code: '22023', message: 'school_was_merged: x' }, 'This school was merged into another school and cannot be approved again.'],
    [{ code: '22023', message: 'merge_target_required' }, 'Choose the approved school to merge into.'],
    [{ code: '42501', message: 'insufficient_privilege' }, "You don't have permission to manage schools."],
    [{ code: 'XX000', message: 'kaboom' }, "We couldn't complete that. Please try again."],
  ])('maps %j to a readable message', async (error, message) => {
    supabase.rpc.mockResolvedValue({ data: null, error })
    await expect(adminReviewSchool({ schoolId: 's1', action: 'approve' })).rejects.toThrow(message)
  })
})

describe('adminAddSchool', () => {
  it('calls admin_add_school and returns the new id', async () => {
    supabase.rpc.mockResolvedValue({ data: 'new-id', error: null })
    await expect(adminAddSchool({ name: 'N', province: 'P', city: 'C', level: 'tertiary' })).resolves.toBe('new-id')
    expect(supabase.rpc).toHaveBeenCalledWith('admin_add_school', {
      p_name: 'N', p_province: 'P', p_city: 'C', p_level: 'tertiary',
    })
  })

  it('maps a duplicate to the readable message', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '23505', message: 'school_already_exists' } })
    await expect(adminAddSchool({ name: 'N', province: 'P', city: 'C', level: 'basic' }))
      .rejects.toThrow('A school with this name already exists in that city. Merge into it instead.')
  })
})

describe('getSchoolHiringStats', () => {
  it('calls get_school_hiring_stats with p_graduates_only and coerces numbers', async () => {
    supabase.rpc.mockResolvedValue({
      data: [{
        resident_group: 'san_carlos', school_id: 's1', school_name: 'A', school_city: 'X',
        hires: '4', people: '3', breakdown: [{ job_title: null, employer_name: 'E', hires: '2' }],
      }],
      error: null,
    })
    const rows = await getSchoolHiringStats({ graduatesOnly: true })
    expect(supabase.rpc).toHaveBeenCalledWith('get_school_hiring_stats', { p_graduates_only: true })
    expect(rows).toEqual([{
      resident_group: 'san_carlos', school_id: 's1', school_name: 'A', school_city: 'X',
      hires: 4, people: 3, breakdown: [{ job_title: null, employer_name: 'E', hires: 2 }],
    }])
  })

  it('defaults to all hires, tolerates null data and a missing breakdown', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: null, error: null })
    await expect(getSchoolHiringStats()).resolves.toEqual([])
    expect(supabase.rpc).toHaveBeenCalledWith('get_school_hiring_stats', { p_graduates_only: false })
    supabase.rpc.mockResolvedValueOnce({ data: [{ resident_group: 'outside', school_id: null, school_name: 'Unverified school', school_city: null, hires: 1, people: 1, breakdown: null }], error: null })
    const rows = await getSchoolHiringStats()
    expect(rows[0].breakdown).toEqual([])
  })

  it('throws a permission error for SQLSTATE 42501', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'insufficient_privilege' } })
    await expect(getSchoolHiringStats()).rejects.toMatchObject({
      message: "You don't have permission to view school hiring analytics.",
      userFacing: true,
    })
  })

  it('throws the RPC message on other errors', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    await expect(getSchoolHiringStats()).rejects.toThrow('boom')
  })
})

describe('getSchoolHiringStats validation', () => {
  const base = { resident_group: 'outside', school_id: 's', school_name: 'A', school_city: null, breakdown: [] }

  it('keeps a real zero, including "0"', async () => {
    supabase.rpc.mockResolvedValue({ data: [{ ...base, hires: '0', people: 0 }], error: null })
    await expect(getSchoolHiringStats()).resolves.toMatchObject([{ hires: 0, people: 0 }])
  })

  it.each([
    ['garbage hires', { hires: 'abc', people: 1 }],
    ['null people', { hires: 1, people: null }],
    ['negative hires', { hires: -1, people: 1 }],
    ['fractional people', { hires: 1, people: 1.5 }],
    ['bad breakdown count', { hires: 1, people: 1, breakdown: [{ job_title: 'x', employer_name: 'y', hires: 'zz' }] }],
  ])('throws a user-facing load error for %s', async (_name, patch) => {
    supabase.rpc.mockResolvedValue({ data: [{ ...base, ...patch }], error: null })
    await expect(getSchoolHiringStats()).rejects.toMatchObject({
      message: "We couldn't load the hiring figures. Please try again.",
      userFacing: true,
    })
  })

  it('marks permission errors with code permission_denied', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
    await expect(getSchoolHiringStats()).rejects.toMatchObject({ code: 'permission_denied' })
  })
})
