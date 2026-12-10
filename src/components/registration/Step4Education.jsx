import { useState } from 'react'
import { GraduationCap, Calendar, Plus, X, CheckCircle, AlertCircle, Check } from 'lucide-react'
import { FloatingLabelInput } from '../forms/FloatingLabelInput'
import { SearchableSelect } from '../forms/SearchableSelect'
import { AnimatedSection } from '../forms/AnimatedSection'
import { Tooltip } from '../forms/Tooltip'
import { SchoolPicker } from '../forms/SchoolPicker'
import CertificateUpload from '../common/CertificateUpload'
import coursesData from '../../data/courses.json'
import { countTrainingCertificates, getTrainingCertificateRecord } from '../../utils/reverification'
import { buildCertificateFingerprint } from '../../utils/certificateUtils'

const EDUCATION_LEVELS = [
  'Elementary (Grades 1-6)',
  'High School (Old Curriculum)',
  'Junior High School (Grades 7-10)',
  'Senior High School (Grades 11-12)',
  'Tertiary',
  'Graduate Studies / Post-graduate'
]

const CERTIFICATE_LEVELS = ['NC I', 'NC II', 'NC III', 'NC IV', 'None', 'Others']

const EMPTY_TRAINING = {
  course: '',
  institution: '',
  hours: '',
  skills_acquired: '',
  certificate_level: '',
  certificate_path: ''
}

const EDUCATION_CARDS = [
  { value: 'Elementary (Grades 1-6)', description: 'Primary education' },
  { value: 'High School (Old Curriculum)', description: 'Pre-K12 secondary (4-year)' },
  { value: 'Junior High School (Grades 7-10)', description: 'K-12 lower secondary' },
  { value: 'Senior High School (Grades 11-12)', description: 'K-12 upper secondary with tracks' },
  { value: 'Tertiary', description: 'College / University degree' },
  { value: 'Graduate Studies / Post-graduate', description: "Master's or Doctoral program" }
]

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

export const LEVELS_WITH_COURSE = ['Senior High School (Grades 11-12)', 'Tertiary', 'Graduate Studies / Post-graduate']

function Step4Education({ formData, handleChange, setFormData, errors = {} }) {
  // Set only when the picker could not save a typed school (service failure).
  const [unsavedSchoolName, setUnsavedSchoolName] = useState('')
  const isCurrentlyInSchool = formData.currently_in_school === true
  const showDidNotGraduate = !isCurrentlyInSchool && !!formData.highest_education
  const showUndergraduateFields = !isCurrentlyInSchool && formData.did_not_graduate === true
  const showCourseField = LEVELS_WITH_COURSE.includes(formData.highest_education)
  const showYearGraduated = !!formData.highest_education && !showUndergraduateFields

  const getCourseOptions = () => {
    const level = formData.highest_education
    if (!level) return []
    if (level === 'Senior High School (Grades 11-12)') return coursesData.seniorHigh
    if (level === 'Tertiary') return coursesData.tertiary
    if (level === 'Graduate Studies / Post-graduate') return coursesData.graduate
    return []
  }

  const courseOptions = getCourseOptions()

  const handleSchoolChange = ({ school_id, school_name }) => {
    setUnsavedSchoolName('')
    setFormData(prev => ({ ...prev, school_id, school_name }))
  }

  const continueWithTypedSchool = () => {
    const school_name = unsavedSchoolName
    setUnsavedSchoolName('')
    setFormData(prev => ({ ...prev, school_id: null, school_name }))
  }

  const handleEducationLevelChange = (value) => {
    setFormData(prev => ({
      ...prev,
      highest_education: value,
      course_or_field: '',
      did_not_graduate: prev.currently_in_school ? true : false,
      education_level_reached: '',
      year_last_attended: ''
    }))
  }

  const handleCurrentlyInSchool = (value) => {
    setFormData(prev => ({
      ...prev,
      currently_in_school: value,
      did_not_graduate: value ? true : false,
      education_level_reached: value ? '' : prev.education_level_reached,
      year_last_attended: value ? '' : prev.year_last_attended
    }))
  }

  const getLevelReachedPlaceholder = () => {
    const level = formData.highest_education
    if (level === 'Elementary (Grades 1-6)') return 'e.g., Grade 4'
    if (level === 'High School (Old Curriculum)') return 'e.g., 3rd Year'
    if (level === 'Junior High School (Grades 7-10)') return 'e.g., Grade 9'
    if (level === 'Senior High School (Grades 11-12)') return 'e.g., Grade 11'
    if (level === 'Tertiary') return 'e.g., 3rd Year'
    if (level === 'Graduate Studies / Post-graduate') return 'e.g., Completed coursework'
    return ''
  }

  const trainings = formData.vocational_training || []
  const certificateCount = countTrainingCertificates(trainings)

  const addTraining = () => {
    if (trainings.length >= 3) return
    setFormData(prev => ({ ...prev, vocational_training: [...(prev.vocational_training || []), { ...EMPTY_TRAINING }] }))
  }

  const updateTraining = (index, field, value) => {
    setFormData(prev => {
      const updated = [...(prev.vocational_training || [])]
      updated[index] = { ...updated[index], [field]: value }
      return { ...prev, vocational_training: updated }
    })
  }

  const getOtherTrainingFingerprints = (currentIndex) =>
    trainings
      .flatMap((training, index) => index === currentIndex ? [] : getTrainingCertificateRecord(training, index))
      .map(buildCertificateFingerprint)
      .filter(Boolean)

  const removeTraining = (index) => {
    setFormData(prev => ({
      ...prev,
      vocational_training: (prev.vocational_training || []).filter((_, i) => i !== index)
    }))
  }

  return (
    <div className="space-y-6">
      <div className="border border-gray-200 rounded-2xl p-4 sm:p-5 space-y-5">
        <div className="flex items-center gap-2">
          <GraduationCap className="w-5 h-5 text-primary-700" aria-hidden="true" />
          <h3 className="text-lg font-semibold text-gray-900">Formal Education</h3>
          {formData.highest_education && (
            <CheckCircle className="w-4 h-4 text-emerald-600 ml-1" aria-hidden="true" />
          )}
        </div>
        <p className="text-sm text-gray-600 -mt-3">Tell us about your highest educational attainment</p>

        <div>
          <p id="step4-in-school-label" className="label">Currently in School <span className="text-danger-600">*</span></p>
          <div role="group" aria-labelledby="step4-in-school-label" aria-describedby={errors.currently_in_school ? 'step4-in-school-error' : undefined} className="grid grid-cols-2 gap-3">
            {[{ label: 'Yes', value: true }, { label: 'No', value: false }].map(opt => (
              <button key={opt.label} type="button" aria-pressed={formData.currently_in_school === opt.value} onClick={() => handleCurrentlyInSchool(opt.value)}
                className={segmentClass(formData.currently_in_school === opt.value)}>
                {opt.label}
              </button>
            ))}
          </div>
          <FieldError id="step4-in-school-error">{errors.currently_in_school}</FieldError>
        </div>

        <div>
          <p id="step4-education-level-label" className="label">Highest Education Level <span className="text-danger-600">*</span></p>
          <div role="group" aria-labelledby="step4-education-level-label" aria-describedby={errors.highest_education ? 'step4-education-level-error' : undefined} className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {EDUCATION_CARDS.map(card => {
              const isSelected = formData.highest_education === card.value
              return (
                <button key={card.value} type="button" aria-pressed={isSelected} onClick={() => handleEducationLevelChange(card.value)}
                  className={`flex items-start justify-between gap-3 p-3.5 rounded-xl border text-left transition-[border-color,background-color,box-shadow] duration-150 ${isSelected ? 'border-primary-600 bg-primary-50/60 ring-1 ring-primary-600' : 'border-gray-300 bg-white hover:border-gray-400'}`}>
                  <span className="min-w-0">
                    <span className={`block text-sm leading-snug ${isSelected ? 'text-primary-800 font-semibold' : 'text-gray-900 font-medium'}`}>{card.value}</span>
                    <span className="block text-xs text-gray-600 leading-snug mt-0.5">{card.description}</span>
                  </span>
                  {isSelected && <Check className="w-4 h-4 mt-0.5 shrink-0 text-primary-700" strokeWidth={2.5} aria-hidden="true" />}
                </button>
              )
            })}
          </div>
          <FieldError id="step4-education-level-error">{errors.highest_education}</FieldError>
        </div>

        <div>
          <p className="label">School or Institution <span className="text-danger-600">*</span></p>
          <SchoolPicker
            value={{ school_id: formData.school_id ?? null, school_name: formData.school_name || '' }}
            defaultProvince={formData.province}
            defaultCity={formData.city}
            onChange={handleSchoolChange}
            onSubmitError={setUnsavedSchoolName}
            error={errors.school_name}
          />
          {unsavedSchoolName && (
            <button type="button" onClick={continueWithTypedSchool}
              className="link mt-1 inline-flex items-center min-h-[2.75rem] text-sm">
              Continue with this name for now
            </button>
          )}
        </div>

        <AnimatedSection show={showCourseField}>
          <div className="mt-1">
            <SearchableSelect label="Course / Field of Study" name="course_or_field" value={formData.course_or_field} onChange={handleChange}
              options={courseOptions} grouped={courseOptions.length > 0 && typeof courseOptions[0] === 'object' && 'courses' in courseOptions[0]}
              placeholder="Search or select a course..." />
          </div>
        </AnimatedSection>

        <AnimatedSection show={showYearGraduated}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-1">
            <FloatingLabelInput
              label={isCurrentlyInSchool ? 'Expected Graduation Year' : 'Year Graduated'}
              name="year_graduated" value={formData.year_graduated} onChange={handleChange}
              type="text" inputMode="numeric" pattern="[0-9]{4}" icon={Calendar}
              maxLength={4} placeholder="e.g. 2024"
            />
          </div>
        </AnimatedSection>

        <AnimatedSection show={showDidNotGraduate}>
          <label className="choice mt-1">
            <input type="checkbox" checked={formData.did_not_graduate || false}
              onChange={(e) => setFormData(prev => ({
                ...prev,
                did_not_graduate: e.target.checked,
                ...(!e.target.checked ? { education_level_reached: '', year_last_attended: '' } : { year_graduated: '' })
              }))}
              className="checkbox" />
            <span>I did not graduate</span>
          </label>
        </AnimatedSection>

        <AnimatedSection show={showUndergraduateFields}>
          <div className="space-y-4 mt-1 p-4 bg-primary-50/60 border border-primary-100 rounded-xl">
            <p className="text-sm text-primary-800 font-medium">Please provide the following details:</p>
            <FloatingLabelInput label="Level Reached" name="education_level_reached" value={formData.education_level_reached} onChange={handleChange} placeholder={getLevelReachedPlaceholder()} />
            <FloatingLabelInput label="Year Last Attended" name="year_last_attended" value={formData.year_last_attended} onChange={handleChange} type="text" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="e.g. 2024" />
          </div>
        </AnimatedSection>
      </div>

      <div className="pt-4 border-t border-gray-200">
        <h3 className="text-lg font-semibold text-gray-900 mb-2">
          Technical/Vocational Training
          <Tooltip text="Include TESDA courses or any vocational/technical training you have completed." />
        </h3>
        <p className="text-sm text-gray-600 mb-4">Optional - add up to 3 training entries.</p>
        {errors.vocational_training_certificates && (
          <div role="alert" className="alert-error mb-4">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errors.vocational_training_certificates}</span>
          </div>
        )}
        {trainings.length > 0 && (
          <p className="text-sm text-gray-600 mb-4">
            {certificateCount} of {trainings.length} training entr{trainings.length === 1 ? 'y has' : 'ies have'} proof of completion uploaded.
          </p>
        )}

        {trainings.map((training, index) => (
          <div key={index} className="relative p-4 rounded-xl border border-gray-200 bg-gray-50 mb-4 animate-scale-in">
            <button type="button" onClick={() => removeTraining(index)} aria-label={`Remove training ${index + 1}`}
              className="btn-icon-sm absolute top-2 right-2 hover:bg-danger-50 hover:text-danger-700">
              <X className="w-[1.125rem] h-[1.125rem]" aria-hidden="true" />
            </button>
            <p className="text-sm font-semibold text-gray-800 mb-3 pr-10">Training {index + 1}</p>
            <div className="space-y-3">
              <FloatingLabelInput label="Training/Vocational Course" name={`training_course_${index}`} value={training.course} onChange={(e) => updateTraining(index, 'course', e.target.value)} />
              <FloatingLabelInput label="Training Institution" name={`training_institution_${index}`} value={training.institution} onChange={(e) => updateTraining(index, 'institution', e.target.value)} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <FloatingLabelInput label="Hours of Training" name={`training_hours_${index}`} value={training.hours} onChange={(e) => updateTraining(index, 'hours', e.target.value)} type="number" inputMode="numeric" min="1" />
                <SearchableSelect label="Certificate Received" name={`training_cert_${index}`} value={training.certificate_level} onChange={(e) => updateTraining(index, 'certificate_level', e.target.value)} options={CERTIFICATE_LEVELS} />
              </div>
              <FloatingLabelInput label="Skills Acquired" name={`training_skills_${index}`} value={training.skills_acquired} onChange={(e) => updateTraining(index, 'skills_acquired', e.target.value)} />
              <div className="rounded-xl border border-gray-200 bg-white p-3 sm:p-4">
                {!training.certificate_path?.trim() && (
                  <div className="alert-error mb-3 py-2 items-center font-medium">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Proof of Completion Required</span>
                  </div>
                )}
                <CertificateUpload
                  userId={formData.userId}
                  value={getTrainingCertificateRecord(training, index)}
                  onChange={(files) => {
                    const selectedFile = files?.[0]
                    updateTraining(index, 'certificate_path', selectedFile?.path || '')
                    updateTraining(index, 'certificate_file_name', selectedFile?.name || '')
                    updateTraining(index, 'certificate_size', selectedFile?.size || null)
                  }}
                  inputId={`training-certificate-${index}`}
                  maxFiles={1}
                  removeFromStorage={false}
                  uploadLabel="Upload Certificate"
                  helperText="PDF / JPG / PNG, 5MB"
                  disallowedFingerprints={getOtherTrainingFingerprints(index)}
                  duplicateErrorMessage="This certificate is already attached to another Technical/Vocational Training entry."
                />
              </div>
            </div>
          </div>
        ))}

        {trainings.length < 3 && (
          <button type="button" onClick={addTraining} className="btn-ghost btn-sm -ml-3">
            <Plus className="w-4 h-4" aria-hidden="true" /> Add Training
          </button>
        )}
      </div>
    </div>
  )
}

export { Step4Education, EDUCATION_LEVELS, CERTIFICATE_LEVELS }
