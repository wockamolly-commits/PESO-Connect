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

/** A single school (any status) or null. */
export async function getSchool(id) {
  const { data, error } = await supabase.rpc('get_school', { p_id: id })
  if (error) throw new Error(error.message || 'Failed to load school')
  return data?.[0] ?? null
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
