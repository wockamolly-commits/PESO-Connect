import { supabase } from '../config/supabase'

const SAVE_FAILED = "We couldn't save your school right now. Please try again."

const SUBMIT_ERROR_MESSAGES = [
  ['school_submission_limit', "You've added several schools today. Please try again tomorrow or contact PESO."],
  ['school_name_too_short', 'Please enter the full name of your school.'],
  ['school_name_too_long', 'That school name is too long.'],
]

function messageForSubmitError(error) {
  const raw = String(error?.message ?? '')
  const match = SUBMIT_ERROR_MESSAGES.find(([code]) => raw.includes(code))
  return match ? match[1] : SAVE_FAILED
}

// Marks errors whose message is safe to show to the user as-is.
function userFacingError(message) {
  return Object.assign(new Error(message), { userFacing: true })
}

/** Approved schools for a province/city, ordered by name. */
export async function listSchools(province, city) {
  const { data, error } = await supabase.rpc('list_schools', {
    p_province: province,
    p_city: city,
  })
  if (error) throw new Error(error.message || 'Failed to load schools')
  return data ?? []
}

/**
 * A single school or null. A school that was merged into another resolves to the
 * surviving school, so the returned id can differ from the one asked for.
 */
export async function getSchool(id) {
  const { data, error } = await supabase.rpc('get_school', { p_id: id })
  if (error) throw new Error(error.message || 'Failed to load school')
  return data?.[0] ?? null
}

/**
 * The (school_id, school_name) pair to SAVE for a pair a form is holding.
 *
 * A school can be renamed or merged by the checker or an admin while a form still
 * holds the old pair; the database then clears a school_id whose official name no
 * longer matches school_name. Call this right before writing a profile and write
 * what it returns:
 *   - approved or pending school -> its current id and official name
 *   - rejected or missing school -> { school_id: null, school_name } (the text stays)
 *   - no school_id, or the lookup failed -> the input unchanged (never blocks a save)
 */
export async function resolveSchoolPair(pair) {
  const school_id = pair?.school_id
  if (!school_id) return pair
  let school
  try {
    school = await getSchool(school_id)
  } catch {
    return pair
  }
  if (!school) return { school_id: null, school_name: pair.school_name }
  if (school.status === 'rejected') return { school_id: null, school_name: pair.school_name }
  if ((school.status !== 'approved' && school.status !== 'pending') || !school.id || !school.name) return pair
  return { school_id: school.id, school_name: school.name }
}

/** Add (or find) a school by name. Throws an Error with a user-facing message. */
export async function submitSchool({ name, province, city }) {
  const { data, error } = await supabase.rpc('submit_school', {
    p_name: name,
    p_province: province,
    p_city: city,
  })
  if (error) throw userFacingError(messageForSubmitError(error))
  const row = data?.[0]
  if (!row) throw userFacingError(SAVE_FAILED)
  return row
}

/** Ask the verify-school edge function to check a school. Never throws. */
export async function requestSchoolVerification(schoolId) {
  try {
    await supabase.functions.invoke('verify-school', { body: { school_id: schoolId } })
  } catch {
    // Verification is best-effort; an admin can review the school later.
  }
}

// --- PESO admin (manage_schools permission, enforced server-side) ---------

const ADMIN_FAILED = "We couldn't complete that. Please try again."

const ADMIN_ERROR_MESSAGES = [
  ['school_already_exists', 'A school with this name already exists in that city. Merge into it instead.'],
  ['school_already_rejected', 'This school was already rejected.'],
  ['school_was_merged', 'This school was merged into another school and cannot be approved again.'],
  ['merge_target_required', 'Choose the approved school to merge into.'],
  ['merge_target_not_approved', 'You can only merge into an approved school.'],
  ['cannot_merge_into_self', 'A school cannot be merged into itself.'],
  ['school_rejected', 'A rejected school cannot be edited or merged.'],
  ['school_name_too_short', 'Please enter the full name of the school.'],
  ['school_name_too_long', 'That school name is too long.'],
  ['school_location_required', 'Choose a province and city.'],
  ['school_not_found', 'That school no longer exists. Reload the list.'],
  ['school_not_approved', 'You can only link to an approved school. Search again and choose another.'],
  ['typed_name_required', 'Choose a school name to link.'],
]

function adminError(error) {
  const raw = String(error?.message ?? '')
  const known = ADMIN_ERROR_MESSAGES.find(([code]) => raw.includes(code))
  let message = known ? known[1] : ADMIN_FAILED
  if (!known && error?.code === '23505') message = ADMIN_ERROR_MESSAGES[0][1]
  if (error?.code === '42501') message = "You don't have permission to manage schools."
  return userFacingError(message)
}

/**
 * Schools for review. status: 'pending' | 'approved' | 'rejected' | 'all'.
 * Rows carry total_count (the full match count) for pagination.
 */
export async function adminListSchools({ status = 'pending', search = '', limit = 50, offset = 0 } = {}) {
  const { data, error } = await supabase.rpc('admin_list_schools', {
    p_status: status,
    p_search: search,
    p_limit: limit,
    p_offset: offset,
  })
  if (error) throw adminError(error)
  return data ?? []
}

/** action: 'approve' | 'update' | 'merge' | 'reject'. Omitted fields keep their stored value. */
export async function adminReviewSchool({
  schoolId, action, name = null, province = null, city = null, level = null, mergeInto = null,
}) {
  const { error } = await supabase.rpc('admin_review_school', {
    p_school_id: schoolId,
    p_action: action,
    p_name: name,
    p_province: province,
    p_city: city,
    p_level: level,
    p_merge_into: mergeInto,
  })
  if (error) throw adminError(error)
}

/** Adds an approved school straight into the directory; resolves to its id. */
export async function adminAddSchool({ name, province, city, level }) {
  const { data, error } = await supabase.rpc('admin_add_school', {
    p_name: name,
    p_province: province,
    p_city: city,
    p_level: level,
  })
  if (error) throw adminError(error)
  return data
}

/**
 * School names jobseekers typed before the directory existed (profiles with no
 * linked school), most profiles first. Rows: typed_name, profiles, hired_profiles
 * and total_count (the full match count, for pagination).
 */
export async function adminListUnlinkedSchoolNames({ search = '', limit = 50, offset = 0 } = {}) {
  const { data, error } = await supabase.rpc('admin_list_unlinked_school_names', {
    p_search: search,
    p_limit: limit,
    p_offset: offset,
  })
  if (error) throw adminError(error)
  return (data ?? []).map(row => ({
    typed_name: row.typed_name,
    profiles: Number(row.profiles) || 0,
    hired_profiles: Number(row.hired_profiles) || 0,
    total_count: Number(row.total_count) || 0,
  }))
}

/**
 * Links every unlinked profile typed exactly as typedName to an approved school
 * (their school name becomes the official name). Resolves to the number linked.
 */
export async function adminLinkTypedSchool({ typedName, schoolId }) {
  const { data, error } = await supabase.rpc('admin_link_typed_school', {
    p_typed_name: typedName,
    p_school_id: schoolId,
  })
  if (error) throw adminError(error)
  return Number(data) || 0
}

// --- School hiring analytics (view_school_hiring permission, enforced server-side) ---

const HIRING_LOAD_FAILED = "We couldn't load the hiring figures. Please try again."

/**
 * Hires per school, grouped by residence ('san_carlos' | 'outside'). Rows are
 * returned as the database computed them; the only change is that bigint
 * columns (which may arrive as numeric strings) become numbers.
 */
export async function getSchoolHiringStats({ graduatesOnly = false } = {}) {
  const { data, error } = await supabase.rpc('get_school_hiring_stats', {
    p_graduates_only: Boolean(graduatesOnly),
  })
  if (error) {
    if (error.code === '42501') {
      throw Object.assign(
        userFacingError("You don't have permission to view school hiring analytics."),
        { code: 'permission_denied' },
      )
    }
    throw new Error(error.message || 'Failed to load school hiring statistics')
  }
  const count = value => {
    const n = Number(value)
    if (value === null || value === undefined || value === '' || !Number.isInteger(n) || n < 0) {
      throw userFacingError(HIRING_LOAD_FAILED)
    }
    return n
  }
  return (data ?? []).map(row => ({
    resident_group: row.resident_group,
    school_id: row.school_id ?? null,
    school_name: row.school_name,
    school_city: row.school_city ?? null,
    hires: count(row.hires),
    people: count(row.people),
    breakdown: (Array.isArray(row.breakdown) ? row.breakdown : []).map(b => ({
      job_title: b.job_title ?? null,
      employer_name: b.employer_name ?? null,
      hires: count(b.hires),
    })),
  }))
}
