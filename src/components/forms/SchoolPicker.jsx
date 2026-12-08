import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import psgcData from '../../data/psgc.json'
import { normalizeSchoolName } from '../../utils/schoolName'
import { getSchool, listSchools, requestSchoolVerification, submitSchool } from '../../services/schoolService'

const NOT_LISTED_LABEL = "My school isn't listed"
const LOAD_FAILED = "We couldn't load schools for this city."
const SAVE_FAILED = "We couldn't save your school right now. Please try again."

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

const selectClass = (hasError) => `w-full px-4 py-3 rounded-xl border-2 bg-white/50 text-gray-900 transition-all duration-300 outline-none focus:ring-4 ${
  hasError ? 'border-red-400 focus:border-red-500 focus:ring-red-100' : 'border-gray-200 focus:border-primary-400 focus:ring-primary-100'
}`

function SchoolPicker({ value, defaultProvince, defaultCity, onChange, error }) {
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
  const [manualMode, setManualMode] = useState(false)
  const [typedName, setTypedName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [notice, setNotice] = useState('')

  const requestRef = useRef(0)

  // With a saved school but no usable default location, derive it from the school itself.
  const needsSchoolLocation = Boolean(schoolId) && !location.city
  useEffect(() => {
    if (!needsSchoolLocation) return undefined
    let cancelled = false
    getSchool(schoolId)
      .then((school) => {
        if (cancelled || !school) return
        const resolved = resolveLocation(school.province, school.city)
        if (resolved.city) setLocation(resolved)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [needsSchoolLocation, schoolId])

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
    setManualMode(false)
    setTypedName('')
    setSubmitError('')
  }, [])

  const handleProvinceChange = (e) => {
    setLocation({ province: e.target.value, city: '' })
    resetTransient()
  }

  const handleCityChange = (e) => {
    setLocation((prev) => ({ ...prev, city: e.target.value }))
    resetTransient()
  }

  const pickSchool = (school) => {
    setNotice('')
    resetTransient()
    onChange({ school_id: school.id, school_name: school.name })
  }

  const handleOptionKeyDown = (e, action) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      action()
    }
  }

  const openManual = () => {
    setManualMode(true)
    setSubmitError('')
  }

  const confirmManual = async () => {
    const name = typedName.trim()
    if (!name || submitting) return
    setSubmitting(true)
    setSubmitError('')
    try {
      const row = await submitSchool({ name, province, city })
      if (row.status === 'pending') {
        setNotice("We're checking this school. You can continue.")
        requestSchoolVerification(row.id)
      } else if (row.status === 'approved') {
        setNotice('')
      } else {
        throw new Error(SAVE_FAILED)
      }
      resetTransient()
      // Both fields always come from the same RPC row.
      onChange({ school_id: row.id, school_name: row.name })
    } catch (err) {
      setSubmitError(err?.message || SAVE_FAILED)
    } finally {
      setSubmitting(false)
    }
  }

  const isLegacy = !schoolId && Boolean(schoolName)
  const describedBy = [error ? ids.error : null, isLegacy ? ids.status : null].filter(Boolean).join(' ') || undefined
  const optionClass = (selected) => `px-4 py-2 text-sm cursor-pointer hover:bg-primary-50 focus:bg-primary-50 focus:outline-none transition-colors ${
    selected ? 'bg-primary-50 text-primary-700 font-medium' : 'text-gray-700'
  }`

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={ids.province} className="block text-xs font-medium text-gray-600 mb-1">Province</label>
          <select id={ids.province} value={province} onChange={handleProvinceChange} className={selectClass(false)}>
            <option value="">Select province</option>
            {PROVINCE_NAMES.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={ids.city} className="block text-xs font-medium text-gray-600 mb-1">City / Municipality</label>
          <select id={ids.city} value={city} onChange={handleCityChange} disabled={!province} className={selectClass(false)}>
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
        <div id={ids.status} role="status" className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800">
          <p className="font-medium">Please select your school from the list</p>
          <p className="mt-1">Previously entered: <span className="font-medium">{schoolName}</span></p>
        </div>
      )}

      {notice && (
        <p role="status" className="text-sm text-primary-700">{notice}</p>
      )}

      {city ? (
        <div>
          <label htmlFor={ids.search} className="block text-xs font-medium text-gray-600 mb-1">Search schools</label>
          <input
            id={ids.search}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type to search..."
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={describedBy}
            autoComplete="off"
            className={selectClass(Boolean(error))}
          />

          {loadState === 'loading' && (
            <p role="status" className="mt-2 text-sm text-gray-500">Loading schools...</p>
          )}
          {loadState === 'error' && (
            <div role="alert" className="mt-2 flex items-center gap-3 text-sm text-red-600">
              <span>{LOAD_FAILED}</span>
              <button
                type="button"
                onClick={() => setReloadToken((n) => n + 1)}
                className="font-medium text-primary-600 underline hover:text-primary-700"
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
              className="mt-2 max-h-60 overflow-y-auto rounded-xl border-2 border-gray-200 bg-white"
            >
              {filteredSchools.map((school) => (
                <li
                  key={school.id}
                  role="option"
                  aria-selected={school.id === schoolId}
                  tabIndex={0}
                  onClick={() => pickSchool(school)}
                  onKeyDown={(e) => handleOptionKeyDown(e, () => pickSchool(school))}
                  className={optionClass(school.id === schoolId)}
                >
                  {school.name}
                </li>
              ))}
              {loadState === 'ready' && filteredSchools.length === 0 && (
                <li role="presentation" className="px-4 py-3 text-sm text-gray-500 text-center">No schools match</li>
              )}
              <li
                role="option"
                aria-selected={manualMode}
                tabIndex={0}
                onClick={openManual}
                onKeyDown={(e) => handleOptionKeyDown(e, openManual)}
                className={`${optionClass(manualMode)} border-t border-gray-100 font-medium`}
              >
                {NOT_LISTED_LABEL}
              </li>
            </ul>
          )}
        </div>
      ) : (
        <div>
          <p className="text-sm text-gray-500">Choose a province and city to see schools.</p>
        </div>
      )}

      {manualMode && (
        <div className="rounded-xl border-2 border-gray-200 bg-white/50 p-3 space-y-2">
          <label htmlFor={ids.manual} className="block text-xs font-medium text-gray-600">Name of your school</label>
          <input
            id={ids.manual}
            type="text"
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            aria-invalid={submitError ? 'true' : undefined}
            aria-describedby={submitError ? ids.manualError : undefined}
            autoComplete="off"
            className={selectClass(Boolean(submitError))}
          />
          {submitError && (
            <p id={ids.manualError} role="alert" className="text-sm text-red-500">{submitError}</p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={confirmManual}
              disabled={submitting || !typedName.trim()}
              className="px-4 py-2 rounded-lg bg-primary-600 text-white text-sm font-medium hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? 'Saving...' : 'Confirm'}
            </button>
            <button
              type="button"
              onClick={() => { setManualMode(false); setTypedName(''); setSubmitError('') }}
              disabled={submitting}
              className="px-4 py-2 rounded-lg border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <p id={ids.error} className="text-sm text-red-500">{error}</p>
      )}
    </div>
  )
}

export { SchoolPicker }
export default SchoolPicker
