import { User, Calendar, Ruler, AlertCircle } from 'lucide-react'
import { FloatingLabelInput } from '../forms/FloatingLabelInput'
import { SearchableSelect } from '../forms/SearchableSelect'
import { AnimatedSection } from '../forms/AnimatedSection'
import { Tooltip } from '../forms/Tooltip'

const SUFFIX_OPTIONS = ['Jr.', 'Sr.', 'III', 'IV', 'V']
const CIVIL_STATUS_OPTIONS = ['Single', 'Married', 'Widowed', 'Separated', 'Solo Parent']
const DISABILITY_TYPES = ['Visual', 'Hearing', 'Speech', 'Physical', 'Mental', 'Others']
const RELIGION_OPTIONS = [
  'Roman Catholic', 'Islam', 'Iglesia ni Cristo', 'Evangelical Christianity',
  'Philippine Independent Church (Aglipayan)', 'Seventh-day Adventist',
  'Bible Baptist Church', 'United Church of Christ in the Philippines',
  'Jehovah\'s Witnesses', 'Church of Christ', 'Born Again Christian',
  'Others', 'Prefer not to say'
]

// Segmented single-choice buttons (Yes / No, Male / Female).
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

function Step2PersonalInfo({ formData, handleChange, setFormData, errors = {} }) {
  const handleDisabilityToggle = (type) => {
    const current = formData.disability_type || []
    const updated = current.includes(type)
      ? current.filter(t => t !== type)
      : [...current, type]
    setFormData(prev => ({ ...prev, disability_type: updated }))
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FloatingLabelInput label="Surname" name="surname" value={formData.surname} onChange={handleChange} icon={User} required error={errors.surname} />
        <FloatingLabelInput label="First Name" name="first_name" value={formData.first_name} onChange={handleChange} required error={errors.first_name} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FloatingLabelInput label="Middle Name" name="middle_name" value={formData.middle_name} onChange={handleChange} />
        <SearchableSelect label="Suffix" name="suffix" value={formData.suffix} onChange={handleChange} options={SUFFIX_OPTIONS} placeholder="None" />
      </div>

      <FloatingLabelInput label="Date of Birth" name="date_of_birth" value={formData.date_of_birth} onChange={handleChange} type="date" icon={Calendar} required error={errors.date_of_birth} max={new Date().toISOString().split('T')[0]} />

      <div>
        <p id="step2-sex-label" className="label">Sex <span className="text-danger-600">*</span></p>
        <div role="group" aria-labelledby="step2-sex-label" aria-describedby={errors.sex ? 'step2-sex-error' : undefined} className="grid grid-cols-2 gap-3">
          {['Male', 'Female'].map(option => (
            <button key={option} type="button" aria-pressed={formData.sex === option} onClick={() => handleChange({ target: { name: 'sex', value: option } })}
              className={segmentClass(formData.sex === option)}>
              {option}
            </button>
          ))}
        </div>
        <FieldError id="step2-sex-error">{errors.sex}</FieldError>
      </div>

      <SearchableSelect label="Civil Status" name="civil_status" value={formData.civil_status} onChange={handleChange} options={CIVIL_STATUS_OPTIONS} required error={errors.civil_status} />

      <SearchableSelect label="Religion" name="religion" value={formData.religion} onChange={handleChange} options={RELIGION_OPTIONS} error={errors.religion} />

      <AnimatedSection show={formData.religion === 'Others'}>
        <FloatingLabelInput label="Please specify religion" name="religion_specify" value={formData.religion_specify} onChange={handleChange} required error={errors.religion_specify} />
      </AnimatedSection>

      <FloatingLabelInput label="Height (cm)" name="height_cm" value={formData.height_cm} onChange={handleChange} type="number" inputMode="numeric" min="50" max="300" icon={Ruler} error={errors.height_cm} />

      <div>
        <p id="step2-pwd-label" className="label">
          Person with Disability (PWD) <span className="text-danger-600">*</span>
          <Tooltip text="Select 'Yes' if you have any form of disability. This helps us connect you with inclusive employers." />
        </p>
        <div role="group" aria-labelledby="step2-pwd-label" className="grid grid-cols-2 gap-3">
          {[{ label: 'Yes', value: true }, { label: 'No', value: false }].map(opt => (
            <button key={opt.label} type="button" aria-pressed={formData.is_pwd === opt.value}
              onClick={() => setFormData(prev => ({ ...prev, is_pwd: opt.value, ...(!opt.value && { disability_type: [], pwd_id_number: '' }) }))}
              className={segmentClass(formData.is_pwd === opt.value)}>
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <AnimatedSection show={formData.is_pwd === true}>
        <div className="space-y-4 mt-4 p-4 rounded-xl border border-gray-200 bg-gray-50">
          <fieldset aria-describedby={errors.disability_type ? 'step2-disability-error' : undefined}>
            <legend className="label">
              Disability Type <span className="text-danger-600">*</span>
              <Tooltip text="Select all types of disability that apply to you." />
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-4">
              {DISABILITY_TYPES.map(type => (
                <label key={type} className="choice">
                  <input type="checkbox" checked={(formData.disability_type || []).includes(type)} onChange={() => handleDisabilityToggle(type)}
                    aria-invalid={errors.disability_type ? 'true' : undefined}
                    className="checkbox" />
                  <span className="min-w-0 break-words">{type}</span>
                </label>
              ))}
            </div>
            <FieldError id="step2-disability-error">{errors.disability_type}</FieldError>
          </fieldset>
          <AnimatedSection show={(formData.disability_type || []).includes('Others')}>
            <FloatingLabelInput label="Please specify disability" name="disability_type_specify" value={formData.disability_type_specify} onChange={handleChange} required error={errors.disability_type_specify} />
          </AnimatedSection>
          <FloatingLabelInput label="PWD ID Number" name="pwd_id_number" value={formData.pwd_id_number} onChange={handleChange} />
        </div>
      </AnimatedSection>
    </div>
  )
}

export { Step2PersonalInfo, SUFFIX_OPTIONS, CIVIL_STATUS_OPTIONS, DISABILITY_TYPES, RELIGION_OPTIONS }
