import { useEffect, useState } from 'react'
import { MapPin, Plus, X, Globe, Languages, AlertCircle } from 'lucide-react'
import { FloatingLabelInput } from '../forms/FloatingLabelInput'
import { SearchableSelect } from '../forms/SearchableSelect'
import { AnimatedSection } from '../forms/AnimatedSection'

const JOB_TYPE_OPTIONS = [
  { id: 'full-time', label: 'Full-time' },
  { id: 'part-time', label: 'Part-time' },
  { id: 'contractual', label: 'Contractual' },
  { id: 'on-demand', label: 'On-demand' }
]

const PROFICIENCY_LEVELS = ['Beginner', 'Conversational', 'Proficient', 'Fluent', 'Native']

const EMPTY_LANGUAGE = { language: '', proficiency: '' }

// Segmented single-choice buttons.
const segmentClass = (selected) => `min-h-[2.75rem] px-3 py-2.5 rounded-control border text-center text-[0.9375rem] transition-[border-color,background-color,color,box-shadow] duration-150 ${
  selected
    ? 'border-primary-600 bg-primary-50 text-primary-800 font-semibold ring-1 ring-primary-600'
    : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400 hover:bg-gray-50'
}`

function FieldError({ id, children }) {
  if (!children) return null
  return (
    <p id={id} className="field-error">
      <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
      {children}
    </p>
  )
}

function Step6JobPreferences({ formData, handleChange, setFormData, errors = {} }) {
  const [showOverseas, setShowOverseas] = useState(
    (formData.preferred_overseas_locations || []).some(l => l && l.trim() !== '')
  )

  useEffect(() => {
    if ((formData.preferred_overseas_locations || []).some(l => l && l.trim() !== '')) {
      setShowOverseas(true)
    }
  }, [formData.preferred_overseas_locations])

  const handleJobTypeToggle = (typeId) => {
    const current = formData.preferred_job_type || []
    const updated = current.includes(typeId)
      ? current.filter(t => t !== typeId)
      : [...current, typeId]
    setFormData(prev => ({ ...prev, preferred_job_type: updated }))
  }

  const occupations = formData.preferred_occupations || ['', '', '']
  const updateOccupation = (index, value) => {
    setFormData(prev => {
      const updated = [...(prev.preferred_occupations || ['', '', ''])]
      updated[index] = value
      return { ...prev, preferred_occupations: updated }
    })
  }

  const localLocations = formData.preferred_local_locations || ['', '', '']
  const updateLocalLocation = (index, value) => {
    setFormData(prev => {
      const updated = [...(prev.preferred_local_locations || ['', '', ''])]
      updated[index] = value
      return { ...prev, preferred_local_locations: updated }
    })
  }

  const overseasLocations = formData.preferred_overseas_locations || ['', '', '']
  const updateOverseasLocation = (index, value) => {
    setFormData(prev => {
      const updated = [...(prev.preferred_overseas_locations || ['', '', ''])]
      updated[index] = value
      return { ...prev, preferred_overseas_locations: updated }
    })
  }

  const languages = formData.languages || []
  const addLanguage = () => {
    setFormData(prev => ({ ...prev, languages: [...(prev.languages || []), { ...EMPTY_LANGUAGE }] }))
  }
  const updateLanguage = (index, field, value) => {
    setFormData(prev => {
      const updated = [...(prev.languages || [])]
      updated[index] = { ...updated[index], [field]: value }
      return { ...prev, languages: updated }
    })
  }
  const removeLanguage = (index) => {
    setFormData(prev => ({ ...prev, languages: (prev.languages || []).filter((_, i) => i !== index) }))
  }

  return (
    <div className="space-y-6">
      <h3 className="text-lg font-semibold text-gray-900">Job Preferences</h3>

      <fieldset aria-describedby={errors.preferred_job_type ? 'step6-job-type-error' : undefined}>
        <legend className="label">Preferred Job Type <span className="text-danger-600">*</span></legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
          {JOB_TYPE_OPTIONS.map(type => {
            const isSelected = (formData.preferred_job_type || []).includes(type.id)
            return (
              <label key={type.id} className="choice-card items-center p-3 sm:p-4">
                <input type="checkbox" checked={isSelected} onChange={() => handleJobTypeToggle(type.id)}
                  aria-invalid={errors.preferred_job_type ? 'true' : undefined}
                  className="checkbox mt-0" />
                <span className={isSelected ? 'text-primary-800 font-semibold' : 'text-gray-800 font-medium'}>{type.label}</span>
              </label>
            )
          })}
        </div>
        <FieldError id="step6-job-type-error">{errors.preferred_job_type}</FieldError>
      </fieldset>

      <div>
        <p className="label">Preferred Occupation <span className="text-danger-600">*</span></p>
        <p className="text-sm text-gray-600 mb-3">Enter up to 3 job titles you&apos;re interested in.</p>
        <div className="space-y-4">
          {[0, 1, 2].map(i => (
            <FloatingLabelInput key={i} label={`Occupation ${i + 1}${i === 0 ? ' *' : ''}`} name={`occupation_${i}`}
              value={occupations[i] || ''} onChange={(e) => updateOccupation(i, e.target.value)}
              error={i === 0 ? errors.preferred_occupations : undefined} />
          ))}
        </div>
      </div>

      <div>
        <p className="label flex items-center gap-2"><MapPin className="w-4 h-4 text-gray-500" aria-hidden="true" /> Preferred Work Location (Local)</p>
        <div className="space-y-4">
          {[0, 1, 2].map(i => (
            <FloatingLabelInput key={i} label={`City/Municipality ${i + 1}`} name={`local_loc_${i}`}
              value={localLocations[i] || ''} onChange={(e) => updateLocalLocation(i, e.target.value)} />
          ))}
        </div>
      </div>

      <button type="button" onClick={() => setShowOverseas(!showOverseas)} aria-expanded={showOverseas}
        className="btn-ghost btn-sm -ml-3">
        <Globe className="w-4 h-4" aria-hidden="true" />
        {showOverseas ? 'Hide Overseas Locations' : 'Add Overseas Locations'}
      </button>

      <AnimatedSection show={showOverseas}>
        <div className="mt-4">
          <p className="label flex items-center gap-2"><Globe className="w-4 h-4 text-gray-500" aria-hidden="true" /> Preferred Work Location (Overseas)</p>
          <div className="space-y-4">
            {[0, 1, 2].map(i => (
              <FloatingLabelInput key={i} label={`Country ${i + 1}`} name={`overseas_loc_${i}`}
                value={overseasLocations[i] || ''} onChange={(e) => updateOverseasLocation(i, e.target.value)} />
            ))}
          </div>
        </div>
      </AnimatedSection>
      <FieldError>{errors.locations}</FieldError>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FloatingLabelInput label="Expected Salary (Min ₱)" name="expected_salary_min" value={formData.expected_salary_min} onChange={handleChange} type="number" inputMode="numeric" min="0" />
        <FloatingLabelInput label="Expected Salary (Max ₱)" name="expected_salary_max" value={formData.expected_salary_max} onChange={handleChange} type="number" inputMode="numeric" min="0" />
      </div>
      <FieldError>{errors.salary}</FieldError>

      <div>
        <p id="step6-relocate-label" className="label">Willing to Relocate</p>
        <div role="group" aria-labelledby="step6-relocate-label" className="grid grid-cols-2 gap-3">
          {['yes', 'no'].map(val => (
            <button key={val} type="button" aria-pressed={formData.willing_to_relocate === val} onClick={() => handleChange({ target: { name: 'willing_to_relocate', value: val } })}
              className={segmentClass(formData.willing_to_relocate === val)}>
              {val === 'yes' ? 'Yes' : 'No'}
            </button>
          ))}
        </div>
      </div>

      <div className="pt-4 border-t border-gray-200">
        <h3 className="text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2">
          <Languages className="w-5 h-5 text-gray-500" aria-hidden="true" /> Language Proficiency
        </h3>
        <p className="text-sm text-gray-600 mb-4">Optional — add languages you speak.</p>

        {languages.map((lang, index) => (
          <div key={index} className="flex items-start gap-2 sm:gap-3 mb-3 animate-scale-in">
            <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-2 gap-3">
              <FloatingLabelInput label="Language" name={`lang_name_${index}`} value={lang.language} onChange={(e) => updateLanguage(index, 'language', e.target.value)} required />
              <SearchableSelect label="Proficiency Level" name={`lang_prof_${index}`} value={lang.proficiency} onChange={(e) => updateLanguage(index, 'proficiency', e.target.value)} options={PROFICIENCY_LEVELS} required />
            </div>
            <button type="button" onClick={() => removeLanguage(index)} aria-label={`Remove language ${index + 1}`}
              className="btn-icon mt-0.5 hover:bg-danger-50 hover:text-danger-700">
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        ))}

        <button type="button" onClick={addLanguage} className="btn-ghost btn-sm -ml-3">
          <Plus className="w-4 h-4" aria-hidden="true" /> Add Language
        </button>
      </div>
    </div>
  )
}

export { Step6JobPreferences, JOB_TYPE_OPTIONS, PROFICIENCY_LEVELS }
