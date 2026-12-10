import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, Check } from 'lucide-react'
import psgcData from '../../data/psgc.json'
import { normalizeSchoolName } from '../../utils/schoolName'
import { getSchool, listSchools, requestSchoolVerification, submitSchool } from '../../services/schoolService'

const NOT_LISTED_LABEL = "My school isn't listed"
const LOAD_FAILED = "We couldn't load schools for this city."
const SAVE_FAILED = "We couldn't save your school right now. Please try again."
const CHECKING_NOTICE = "We're checking this school. You can continue."

// Location matching mirrors Step3ContactEmployment (those helpers are private there).
const CITY_OR_MUNICIPALITY_SUFFIX = /\b(city|municipality)\b/gi

function normalizeLocationName(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bsta\b\.?/g, 'santa')
    .replace(/\bsto\b\.?/g, 'santo')
    .replace(/\bof\b/g, '')
    .replace(CITY_OR_MUNICIPALITY_SUFFIX, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function sortNames(values = []) {
  return [...values].sort((a, b) => a.localeCompare(b))
}

function findProvince(name) {
  if (!name) return null
  return psgcData.provinces.find((p) => (
    p.name === name || normalizeLocationName(p.name) === normalizeLocationName(name)
  )) || null
}

function findMunicipality(province, name) {
  if (!province || !name) return null
  return province.municipalities.find((m) => (
    m.name === name || normalizeLocationName(m.name) === normalizeLocationName(name)
  )) || null
}

/** Resolve default province/city to canonical psgc names ('' when unknown). */
function resolveLocation(provinceName, cityName) {
  let province = findProvince(provinceName)
  let rawCity = (cityName || '').trim()

  // Legacy values append the province: "San Carlos City, Negros Occidental".
  const commaIndex = rawCity.lastIndexOf(',')
  if (commaIndex > -1) {
    const suffix = rawCity.slice(commaIndex + 1).trim()
    const suffixProvince = findProvince(suffix)
    if (suffixProvince) {
      if (!province) province = suffixProvince
      if (suffixProvince === province) rawCity = rawCity.slice(0, commaIndex).trim()
    }
  }

  const city = findMunicipality(province, rawCity)
  return { province: province?.name ?? '', city: city?.name ?? '' }
}

const PROVINCE_NAMES = sortNames(psgcData.provinces.map((p) => p.name))

// Error state is drawn from aria-invalid on the control (see .input-field).
const SELECT_CLASS = 'input-select min-w-0'
const INPUT_CLASS = 'input-field min-w-0'

function SchoolPicker({ value, defaultProvince, defaultCity, onChange, error, onSubmitError }) {
  const uid = useId()
  const ids = {
    province: `${uid}-province`,
    city: `${uid}-city`,
    search: `${uid}-search`,
    list: `${uid}-list`,
    error: `${uid}-error`,
    manual: `${uid}-manual`,
    manualError: `${uid}-manual-error`,
    status: `${uid}-status`,
  }

  const schoolId = value?.school_id ?? null
  const schoolName = value?.school_name ?? ''

  const [location, setLocation] = useState(() => resolveLocation(defaultProvince, defaultCity))
  const { province, city } = location

  const [schools, setSchools] = useState([])
  const [loadState, setLoadState] = useState('idle') // idle | loading | error | ready
  const [reloadToken, setReloadToken] = useState(0)
  const [search, setSearch] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [manualMode, setManualMode] = useState(false)
  const [typedName, setTypedName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [notice, setNotice] = useState('')

  const requestRef = useRef(0)
  const optionRefs = useRef([])
  // Once the user touches the province/city selectors their choice is never overridden.
  const touchedRef = useRef(false)
  // School ids already handled (looked up, or emitted by this picker): once per id.
  const handledSchoolRef = useRef(null)
  const currentSchoolIdRef = useRef(schoolId)
  // Latest value/onChange for work that finishes after the render that started it.
  const latestRef = useRef({ schoolId, schoolName, onChange })
  const mountedRef = useRef(false)
  useEffect(() => {
    latestRef.current = { schoolId, schoolName, onChange }
  })
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Handle a school id we did not emit ourselves (initial value or a parent swapping
  // records): re-enable default-following and, with no usable default location, look up
  // the school's own location once. The result is not tied to this effect's cleanup, so
  // StrictMode's double-invoked effects and hasUsableDefault toggles cannot drop it.
  const hasUsableDefault = Boolean(resolveLocation(defaultProvince, defaultCity).city)
  useEffect(() => {
    currentSchoolIdRef.current = schoolId
    if (!schoolId || handledSchoolRef.current === schoolId) return
    handledSchoolRef.current = schoolId
    touchedRef.current = false
    if (hasUsableDefault) return
    getSchool(schoolId)
      .then((school) => {
        if (!school || currentSchoolIdRef.current !== schoolId || touchedRef.current) return
        const resolved = resolveLocation(school.province, school.city)
        if (resolved.city) setLocation(resolved)
      })
      .catch(() => {})
  }, [schoolId, hasUsableDefault])

  // Follow late-arriving defaults until the user interacts with the selectors.
  useEffect(() => {
    if (touchedRef.current) return
    const resolved = resolveLocation(defaultProvince, defaultCity)
    if (!resolved.city) return
    setLocation((prev) => (
      prev.province === resolved.province && prev.city === resolved.city ? prev : resolved
    ))
  }, [defaultProvince, defaultCity])

  // Load the school list for the selected city; ignore stale responses.
  useEffect(() => {
    if (!province || !city) {
      requestRef.current += 1
      setSchools([])
      setLoadState('idle')
      return undefined
    }
    const requestId = ++requestRef.current
    setLoadState('loading')
    setSchools([])
    listSchools(province, city)
      .then((rows) => {
        if (requestId !== requestRef.current) return
        setSchools(rows)
        setLoadState('ready')
      })
      .catch(() => {
        if (requestId !== requestRef.current) return
        setLoadState('error')
      })
    return () => { requestRef.current += 1 }
  }, [province, city, reloadToken])

  const cityNames = useMemo(() => {
    const p = findProvince(province)
    return p ? sortNames(p.municipalities.map((m) => m.name)) : []
  }, [province])

  const filteredSchools = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return schools
    const nq = normalizeSchoolName(search)
    return schools.filter((s) => (
      s.name.toLowerCase().includes(q) || (nq && normalizeSchoolName(s.name).includes(nq))
    ))
  }, [schools, search])

  const resetTransient = useCallback(() => {
    setSearch('')
    setActiveIndex(0)
    setManualMode(false)
    setTypedName('')
    setSubmitError('')
  }, [])

  const handleProvinceChange = (e) => {
    touchedRef.current = true
    setLocation({ province: e.target.value, city: '' })
    resetTransient()
  }

  const handleCityChange = (e) => {
    touchedRef.current = true
    setLocation((prev) => ({ ...prev, city: e.target.value }))
    resetTransient()
  }

  const pickSchool = (school) => {
    if (submitting) return
    setNotice('')
    resetTransient()
    handledSchoolRef.current = school.id
    onChange({ school_id: school.id, school_name: school.name })
  }

  const focusOption = (index) => {
    setActiveIndex(index)
    optionRefs.current[index]?.focus()
  }

  const handleOptionKeyDown = (e, school, index) => {
    const last = filteredSchools.length - 1
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); focusOption(Math.min(index + 1, last)); break
      case 'ArrowUp': e.preventDefault(); focusOption(Math.max(index - 1, 0)); break
      case 'Home': e.preventDefault(); focusOption(0); break
      case 'End': e.preventDefault(); focusOption(last); break
      case 'Enter':
      case ' ':
        e.preventDefault()
        pickSchool(school)
        break
      default:
    }
  }

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (filteredSchools.length === 1) pickSchool(filteredSchools[0])
    } else if (e.key === 'ArrowDown' && filteredSchools.length > 0) {
      e.preventDefault()
      focusOption(0)
    }
  }

  const openManual = () => {
    setManualMode(true)
    setSubmitError('')
  }

  // Once the check of a typed school has settled, read the school again: the checker may
  // have approved it under its official name or merged it into an existing school. If the
  // form still holds the school we emitted, hand it the pair that is now correct, so it
  // never saves the typed name next to an id whose official name differs.
  const followUpVerification = async (row) => {
    let school
    try {
      school = await getSchool(row.id)
    } catch {
      return
    }
    if (!school || !mountedRef.current) return
    const latest = latestRef.current
    if (latest.schoolId !== row.id) return
    if (school.status !== 'pending') setNotice((prev) => (prev === CHECKING_NOTICE ? '' : prev))
    const resolved = school.status === 'rejected'
      ? { school_id: null, school_name: latest.schoolName }
      : { school_id: school.id, school_name: school.name }
    if (!resolved.school_name) return
    if (resolved.school_id === latest.schoolId && resolved.school_name === latest.schoolName) return
    if (resolved.school_id) handledSchoolRef.current = resolved.school_id
    latest.onChange(resolved)
  }

  const confirmManual = async () => {
    const name = typedName.trim()
    if (!name || submitting) return
    setSubmitting(true)
    setSubmitError('')
    try {
      const row = await submitSchool({ name, province, city })
      if (row.status === 'pending') {
        setNotice(CHECKING_NOTICE)
        Promise.resolve(requestSchoolVerification(row.id)).then(() => followUpVerification(row), () => {})
      } else if (row.status === 'approved') {
        setNotice('')
      } else {
        throw new Error(SAVE_FAILED)
      }
      resetTransient()
      handledSchoolRef.current = row.id
      // Both fields always come from the same RPC row.
      onChange({ school_id: row.id, school_name: row.name })
    } catch (err) {
      setSubmitError(err?.userFacing && err.message ? err.message : SAVE_FAILED)
      // Service failures (not the user's input) let the parent offer a last-resort fallback.
      if (!err?.userFacing) onSubmitError?.(name)
    } finally {
      setSubmitting(false)
    }
  }

  const handleManualKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      confirmManual()
    }
  }

  const isLegacy = !schoolId && Boolean(schoolName)
  const describedBy = [error ? ids.error : null, isLegacy ? ids.status : null].filter(Boolean).join(' ') || undefined
  const optionClass = (selected) => `flex items-center justify-between gap-3 min-h-[2.5rem] px-3 py-2 rounded-lg text-[0.9375rem] break-words cursor-pointer select-none transition-colors duration-100 hover:bg-gray-100 focus:bg-gray-100 ${
    selected ? 'text-primary-800 font-medium' : 'text-gray-800'
  }`
  const tabbableIndex = Math.min(activeIndex, Math.max(filteredSchools.length - 1, 0))

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={ids.province} className="label">Province</label>
          <select id={ids.province} value={province} onChange={handleProvinceChange} className={SELECT_CLASS}>
            <option value="">Select province</option>
            {PROVINCE_NAMES.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={ids.city} className="label">City / Municipality</label>
          <select
            id={ids.city}
            value={city}
            onChange={handleCityChange}
            disabled={!province}
            aria-invalid={error && !city ? 'true' : undefined}
            aria-describedby={!city ? describedBy : undefined}
            className={SELECT_CLASS}
          >
            <option value="">Select city or municipality</option>
            {cityNames.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
      </div>

      {schoolId && schoolName && (
        <p className="text-sm text-gray-700">
          Selected school: <span className="font-medium text-gray-900">{schoolName}</span>
        </p>
      )}

      {isLegacy && (
        <div id={ids.status} role="status" className="alert-warning">
          <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium">Please select your school from the list</p>
            <p className="mt-0.5">Previously entered: <span className="font-medium">{schoolName}</span></p>
          </div>
        </div>
      )}

      {notice && (
        <p role="status" className="text-sm font-medium text-primary-700">{notice}</p>
      )}

      {city ? (
        <div>
          <label htmlFor={ids.search} className="label">Search schools</label>
          <input
            id={ids.search}
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setActiveIndex(0) }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Type to search..."
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={describedBy}
            autoComplete="off"
            className={INPUT_CLASS}
          />

          {loadState === 'loading' && (
            <p role="status" className="mt-2 text-sm text-gray-600">Loading schools...</p>
          )}
          {loadState === 'error' && (
            <div role="alert" className="alert-error mt-2 items-center">
              <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{LOAD_FAILED}</span>
              <button
                type="button"
                onClick={() => setReloadToken((n) => n + 1)}
                className="btn-secondary btn-sm shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {loadState !== 'loading' && (
            <ul
              id={ids.list}
              role="listbox"
              aria-label="Schools"
              aria-describedby={describedBy}
              className="mt-2 max-h-60 overflow-y-auto overscroll-contain rounded-xl border border-gray-200 bg-white shadow-xs p-1"
            >
              {filteredSchools.map((school, index) => (
                <li
                  key={school.id}
                  ref={(el) => { optionRefs.current[index] = el }}
                  role="option"
                  aria-selected={school.id === schoolId}
                  aria-disabled={submitting || undefined}
                  tabIndex={index === tabbableIndex ? 0 : -1}
                  onClick={() => pickSchool(school)}
                  onKeyDown={(e) => handleOptionKeyDown(e, school, index)}
                  className={optionClass(school.id === schoolId)}
                >
                  <span className="min-w-0">{school.name}</span>
                  {school.id === schoolId && (
                    <Check className="w-4 h-4 text-primary-700 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                  )}
                </li>
              ))}
              {loadState === 'ready' && filteredSchools.length === 0 && (
                <li role="presentation" className="px-3 py-2.5 text-sm text-gray-600 text-center">No schools match</li>
              )}
            </ul>
          )}

          <button
            type="button"
            onClick={openManual}
            aria-expanded={manualMode}
            className="link mt-1 inline-flex items-center min-h-[2.75rem] text-sm"
          >
            {NOT_LISTED_LABEL}
          </button>
        </div>
      ) : (
        <p className="text-sm text-gray-600">Choose a province and city to see schools.</p>
      )}

      {manualMode && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 sm:p-4 space-y-3">
          <div>
            <label htmlFor={ids.manual} className="label">Name of your school</label>
            <input
              id={ids.manual}
              type="text"
              value={typedName}
              onChange={(e) => setTypedName(e.target.value)}
              onKeyDown={handleManualKeyDown}
              aria-invalid={submitError ? 'true' : undefined}
              aria-describedby={submitError ? ids.manualError : undefined}
              autoComplete="off"
              className={INPUT_CLASS}
            />
            {submitError && (
              <p id={ids.manualError} role="alert" className="field-error">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                {submitError}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={confirmManual}
              disabled={submitting || !typedName.trim()}
              aria-busy={submitting}
              className="btn-primary btn-sm"
            >
              {submitting ? 'Saving...' : 'Confirm'}
            </button>
            <button
              type="button"
              onClick={() => { setManualMode(false); setTypedName(''); setSubmitError('') }}
              disabled={submitting}
              className="btn-secondary btn-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <p id={ids.error} className="field-error">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  )
}

export { SchoolPicker }
export default SchoolPicker
