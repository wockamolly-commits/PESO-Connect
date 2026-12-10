import { useState, useRef, useEffect, useMemo } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../config/supabase'
import { useAuth } from '../../contexts/AuthContext'
import {
    Briefcase,
    FileText,
    Plus,
    X,
    Loader2,
    AlertCircle,
    CheckCircle,
    Info,
    MapPin,
    Clock,
    Users,
    GraduationCap,
    Zap,
    ChevronRight,
    ChevronLeft,
    Sparkles,
    Search,
    Heart,
    Globe,
    Settings,
    Languages,
    TrendingUp,
    Brain,
} from 'lucide-react'
import { deepAnalyzeJobRequirements, expandJobRequirementAliases } from '../../services/geminiService'
import Select from '../../components/common/Select'
import psgcData from '../../data/psgc.json'
import coursesData from '../../data/courses.json'
import { SearchableSelect } from '../../components/forms/SearchableSelect'
import { SKILL_VOCAB, getSuggestedSkillsFromTitle, getSuggestedSkillsFromDescription, getSuggestedSkillsFromVocab } from '../../utils/jobSkillRecommender'
import { getMarketTrendSkills, getSkillSupplyCounts } from '../../utils/employerSkillSuggestions'
import KycStatusNotice from '../../components/kyc/KycStatusNotice'
import { isKycBlocking } from '../../utils/kycStatusCopy'

// --- PSGC helpers ---
const CITY_OR_MUNICIPALITY_SUFFIX = /\b(city|municipality)\b/gi
function normalizeLocationName(value = '') {
    return value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\bsto\b\.?/g, 'santo')
        .replace(/\bof\b/g, '')
        .replace(CITY_OR_MUNICIPALITY_SUFFIX, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
}
function sortNames(names) {
    return [...names].sort((a, b) => a.localeCompare(b))
}
function findProvinceByName(provinceName) {
    if (!provinceName) return null
    return psgcData.provinces.find(p =>
        p.name === provinceName || normalizeLocationName(p.name) === normalizeLocationName(provinceName)
    ) || null
}
function findMunicipalityByName(province, municipalityName) {
    if (!province || !municipalityName) return null
    return province.municipalities.find(m =>
        m.name === municipalityName || normalizeLocationName(m.name) === normalizeLocationName(municipalityName)
    ) || null
}

// Inline field error: text under a field, referenced by aria-describedby.
const FieldError = ({ id, children }) => (
    children ? (
        <p id={id} className="field-error">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            {children}
        </p>
    ) : null
)

// Single-choice pill (native radio, styled as a chip).
const ChipRadio = ({ name, checked, onChange, children }) => (
    <label
        className={`chip relative cursor-pointer select-none has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary-500 ${checked ? 'chip-active' : ''}`}
    >
        <input type="radio" name={name} className="sr-only" checked={checked} onChange={onChange} />
        {children}
    </label>
)

// Standardized skills by category — skills sourced from SKILL_VOCAB for consistency with the recommender
const SKILL_CATEGORIES = {
    agriculture: { name: 'Agriculture', skills: SKILL_VOCAB.agriculture },
    energy:      { name: 'Energy & Utilities', skills: SKILL_VOCAB.energy },
    retail:      { name: 'Retail & Service', skills: SKILL_VOCAB.retail },
    it:          { name: 'Information Technology', skills: SKILL_VOCAB.it },
    trades:      { name: 'Skilled Trades', skills: SKILL_VOCAB.trades },
    hospitality: { name: 'Hospitality', skills: SKILL_VOCAB.hospitality },
}

const ALL_SKILLS = Object.values(SKILL_CATEGORIES).flatMap(cat => cat.skills)

const EMPLOYMENT_TYPES = [
    { value: 'permanent', label: 'Permanent / Full-time' },
    { value: 'part-time', label: 'Part-time' },
    { value: 'contractual', label: 'Contractual' },
    { value: 'project-based', label: 'Project-based' },
    { value: 'internship', label: 'Internship / OJT' },
]

const WORK_ARRANGEMENTS = [
    { value: 'on-site', label: 'On-site' },
    { value: 'remote', label: 'Work from Home / Remote' },
    { value: 'hybrid', label: 'Hybrid' },
]

const EXPERIENCE_LEVELS = [
    { value: 'entry', label: 'Entry Level (No exp)' },
    { value: '1-3', label: '1-3 Years' },
    { value: '3-5', label: '3-5 Years' },
    { value: '5+', label: '5+ Years' },
]

const EDUCATION_OPTIONS = [
    { value: 'none', label: 'No formal education required' },
    { value: 'elementary', label: 'Elementary Graduate' },
    { value: 'high-school', label: 'High School Graduate (Old Curriculum)' },
    { value: 'senior-high', label: 'Senior High School Graduate (K-12)' },
    { value: 'vocational', label: 'Vocational/TESDA Certificate' },
    { value: 'college', label: 'College Graduate' },
    { value: 'postgraduate', label: 'Postgraduate' },
]

const DISABILITY_OPTIONS = [
    { value: 'visual', label: 'Visual' },
    { value: 'hearing', label: 'Hearing' },
    { value: 'speech', label: 'Speech' },
    { value: 'physical', label: 'Physical' },
    { value: 'mental', label: 'Mental' },
    { value: 'others', label: 'Others' },
]

const COMMON_LANGUAGES = ['English', 'Tagalog', 'Ilocano', 'Pangasinense', 'Cebuano', 'Hiligaynon']
const COMMON_BENEFITS = ['Health Insurance', 'SSS/PhilHealth/Pag-IBIG', 'Transportation Allowance', 'Meal Allowance', 'Performance Bonus', '13th Month Pay', 'Paid Leave', 'Training & Development']

const PostJobWizard = () => {
    const { currentUser, userData, isVerified } = useAuth()
    const navigate = useNavigate()
    const { id: editId } = useParams()
    const isEditMode = Boolean(editId)

    // Current step (1-5)
    const [currentStep, setCurrentStep] = useState(1)
    const prevStepRef = useRef(currentStep)
    useEffect(() => {
        if (currentStep !== prevStepRef.current) {
            window.scrollTo({ top: 0, behavior: 'smooth' })
        }
        prevStepRef.current = currentStep
    }, [currentStep])

    const [fetchingJob, setFetchingJob] = useState(false)

    const DRAFT_KEY = currentUser ? `peso-job-draft-${currentUser.uid}` : null

    const DEFAULT_JOB_DATA = {
        title: '', category: '', type: 'permanent', workArrangement: 'on-site',
        workProvince: '', workCity: '', vacancies: 1,
        jobSummary: '', keyResponsibilities: '', salaryMin: '', salaryMax: '', benefits: [],
        educationLevel: 'high-school', courseStrand: '', experienceLevel: 'entry',
        requiredSkills: [], preferredSkills: [], requiredLanguages: [], licensesCertifications: '',
        acceptsPwd: false, pwdDisabilities: [], acceptsOfw: false, otherQualifications: '',
        deadline: '', filterMode: 'strict', aiMatchingEnabled: true,
    }

    const [jobData, setJobData] = useState(DEFAULT_JOB_DATA)

    // Skills autocomplete UI state (required skills)
    const [skillInput, setSkillInput] = useState('')
    const [skillSuggestions, setSkillSuggestions] = useState([])
    const [showSuggestions, setShowSuggestions] = useState(false)
    const skillInputRef = useRef(null)
    const suggestionsRef = useRef(null)

    // AI skill suggestions panel state
    const [aiSuggestionsLoading, setAiSuggestionsLoading] = useState(false)
    const [aiSuggestionsGenerated, setAiSuggestionsGenerated] = useState(false)
    const [aiRequiredSkillSuggestions, setAiRequiredSkillSuggestions] = useState([])
    const [aiPreferredSkillSuggestions, setAiPreferredSkillSuggestions] = useState([])
    const [aiSoftSkillSuggestions, setAiSoftSkillSuggestions] = useState([])
    const [aiSuggestionsSource, setAiSuggestionsSource] = useState('llm')

    // Market trend (green panel) and supply counts (badge on chips)
    const [marketTrendSkills, setMarketTrendSkills] = useState([])
    const [skillSupplyCounts, setSkillSupplyCounts] = useState(new Map())

    // Preferred skills input (plain tag input)
    const [preferredSkillInput, setPreferredSkillInput] = useState('')
    // Language input
    const [languageInput, setLanguageInput] = useState('')
    // Benefit input
    const [benefitInput, setBenefitInput] = useState('')

    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [success, setSuccess] = useState(false)
    const [stepErrors, setStepErrors] = useState({})

    // Close suggestions when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (suggestionsRef.current && !suggestionsRef.current.contains(e.target) &&
                skillInputRef.current && !skillInputRef.current.contains(e.target)) {
                setShowSuggestions(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    // --- PSGC cascading options ---
    const resolvedProvince = useMemo(() => findProvinceByName(jobData.workProvince), [jobData.workProvince])
    const resolvedProvinceName = resolvedProvince?.name ?? jobData.workProvince
    const resolvedCity = useMemo(() => findMunicipalityByName(resolvedProvince, jobData.workCity), [resolvedProvince, jobData.workCity])
    const resolvedCityName = resolvedCity?.name ?? jobData.workCity
    const provinceOptions = useMemo(() => sortNames(psgcData.provinces.map(p => p.name)), [])
    const cityOptions = useMemo(() => {
        if (!resolvedProvince) return []
        return sortNames(resolvedProvince.municipalities.map(m => m.name))
    }, [resolvedProvince])

    const handleProvinceChange = (e) => {
        setJobData(prev => ({ ...prev, workProvince: e.target.value, workCity: '' }))
    }
    const handleWorkCityChange = (e) => {
        updateJobData('workCity', e.target.value)
    }

    // Filter required-skill suggestions
    useEffect(() => {
        if (skillInput.trim()) {
            const filtered = ALL_SKILLS.filter(skill =>
                skill.toLowerCase().includes(skillInput.toLowerCase()) &&
                !jobData.requiredSkills.includes(skill)
            ).slice(0, 6)
            setSkillSuggestions(filtered)
            setShowSuggestions(filtered.length > 0)
        } else {
            setSkillSuggestions([])
            setShowSuggestions(false)
        }
    }, [skillInput, jobData.requiredSkills])

    // Fetch existing job data when editing
    useEffect(() => {
        if (!isEditMode || !currentUser) return

        const fetchJob = async () => {
            setFetchingJob(true)
            try {
                const { data, error } = await supabase
                    .from('job_postings')
                    .select('*')
                    .eq('id', editId)
                    .eq('employer_id', currentUser.uid)
                    .maybeSingle()
                if (error) throw error
                if (!data) {
                    setError('Job not found or you do not have permission to edit it.')
                    return
                }
                setJobData({
                    title: data.title || '',
                    category: data.category || '',
                    type: data.type || 'permanent',
                    workArrangement: data.work_arrangement || 'on-site',
                    workProvince: data.work_province || '',
                    workCity: data.work_city || '',
                    vacancies: data.vacancies || 1,

                    jobSummary: data.job_summary || data.description || '',
                    keyResponsibilities: data.key_responsibilities || '',
                    salaryMin: data.salary_min != null ? String(data.salary_min) : '',
                    salaryMax: data.salary_max != null ? String(data.salary_max) : '',
                    benefits: data.benefits || [],

                    educationLevel: data.education_level || 'high-school',
                    courseStrand: data.course_strand || '',
                    experienceLevel: data.experience_level || 'entry',
                    requiredSkills: data.requirements || [],
                    preferredSkills: data.preferred_skills || [],
                    requiredLanguages: data.required_languages || [],
                    licensesCertifications: data.licenses_certifications || '',

                    acceptsPwd: !!data.accepts_pwd,
                    pwdDisabilities: data.pwd_disabilities || [],
                    acceptsOfw: !!data.accepts_ofw,
                    otherQualifications: data.other_qualifications || '',

                    deadline: data.deadline || '',
                    filterMode: data.filter_mode || 'strict',
                    aiMatchingEnabled: data.ai_matching_enabled ?? true,
                })
            } catch (err) {
                console.error('Error fetching job for edit:', err)
                setError('Failed to load job data.')
            } finally {
                setFetchingJob(false)
            }
        }

        fetchJob()
    }, [isEditMode, editId, currentUser])

    // Restore draft once currentUser is known (new posts only)
    useEffect(() => {
        if (isEditMode || !DRAFT_KEY) return
        try {
            const saved = localStorage.getItem(DRAFT_KEY)
            if (saved) setJobData(JSON.parse(saved))
        } catch { /* ignore */ }
    }, [DRAFT_KEY])

    // Autosave draft to localStorage on every jobData change (new posts only)
    useEffect(() => {
        if (isEditMode || !DRAFT_KEY) return
        try { localStorage.setItem(DRAFT_KEY, JSON.stringify(jobData)) } catch { /* ignore */ }
    }, [jobData])

    // Reset AI suggestions when moving away from step 3 so they re-generate fresh
    useEffect(() => {
        if (currentStep !== 3) {
            setAiSuggestionsGenerated(false)
            setAiRequiredSkillSuggestions([])
            setAiPreferredSkillSuggestions([])
            setAiSoftSkillSuggestions([])
        }
    }, [currentStep])

    // Load market trend + supply counts when entering step 3
    useEffect(() => {
        if (currentStep !== 3 || !jobData.category) return
        let cancelled = false
        Promise.all([
            getMarketTrendSkills(jobData.category, 12),
            getSkillSupplyCounts(jobData.category),
        ]).then(([trend, supply]) => {
            if (cancelled) return
            setMarketTrendSkills(trend)
            setSkillSupplyCounts(supply)
        })
        return () => { cancelled = true }
    }, [currentStep, jobData.category])

    const updateJobData = (field, value) => {
        setJobData(prev => ({ ...prev, [field]: value }))
        if (stepErrors[field]) {
            setStepErrors(prev => ({ ...prev, [field]: null }))
        }
    }

    // Required skills handlers
    const addSkill = (skill) => {
        if (skill && !jobData.requiredSkills.includes(skill)) {
            updateJobData('requiredSkills', [...jobData.requiredSkills, skill])
        }
        setSkillInput('')
        setShowSuggestions(false)
        skillInputRef.current?.focus()
    }

    const removeSkill = (skill) => {
        updateJobData('requiredSkills', jobData.requiredSkills.filter(s => s !== skill))
    }

    const handleSkillKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault()
            if (skillSuggestions.length > 0) {
                addSkill(skillSuggestions[0])
            } else if (skillInput.trim()) {
                addSkill(skillInput.trim())
            }
        }
    }

    const buildDeterministicFallback = () => {
        const fromTitle = getSuggestedSkillsFromTitle(jobData.title, jobData.category)
        const descText = [jobData.jobSummary, jobData.keyResponsibilities].join(' ')
        const fromDesc = getSuggestedSkillsFromDescription(descText)
        const fromVocab = getSuggestedSkillsFromVocab(jobData.keyResponsibilities, jobData.category)
        const existing = new Set([...jobData.requiredSkills, ...jobData.preferredSkills].map(s => s.toLowerCase()))
        return [...new Set([...fromTitle, ...fromDesc, ...fromVocab])]
            .filter(s => !existing.has(s.toLowerCase()))
            .slice(0, 12)
    }

    const handleGenerateAiSuggestions = async () => {
        setAiSuggestionsLoading(true)
        try {
            const result = await deepAnalyzeJobRequirements({
                title: jobData.title,
                category: jobData.category,
                jobSummary: jobData.jobSummary,
                keyResponsibilities: jobData.keyResponsibilities,
                experienceLevel: jobData.experienceLevel,
                requiredSkills: jobData.requiredSkills,
                preferredSkills: jobData.preferredSkills,
            })
            if (result.error) throw new Error(result.error)

            const existingRequired = new Set(jobData.requiredSkills.map(s => s.toLowerCase()))
            const existingPreferred = new Set(jobData.preferredSkills.map(s => s.toLowerCase()))

            const nextRequired = (result.requiredSkills || [])
                .filter(s => !existingRequired.has(s.toLowerCase()) && !existingPreferred.has(s.toLowerCase()))
                .slice(0, 8)
            const nextPreferred = (result.preferredSkills || [])
                .filter(s => !existingRequired.has(s.toLowerCase()) && !existingPreferred.has(s.toLowerCase()))
                .filter(s => !nextRequired.some(r => r.toLowerCase() === s.toLowerCase()))
                .slice(0, 6)
            const nextSoft = (result.softSkills || [])
                .filter(s => !existingRequired.has(s.toLowerCase()) && !existingPreferred.has(s.toLowerCase()))
                .filter(s => !nextRequired.some(r => r.toLowerCase() === s.toLowerCase()))
                .slice(0, 6)

            setAiRequiredSkillSuggestions(nextRequired)
            setAiPreferredSkillSuggestions(nextPreferred)
            setAiSoftSkillSuggestions(nextSoft)
            setAiSuggestionsSource('llm')
            setAiSuggestionsGenerated(true)
        } catch (err) {
            console.warn('AI job skill suggestions failed:', err?.message || err)
            setAiRequiredSkillSuggestions(buildDeterministicFallback())
            setAiPreferredSkillSuggestions([])
            setAiSoftSkillSuggestions([])
            setAiSuggestionsSource('fallback')
            setAiSuggestionsGenerated(true)
        } finally {
            setAiSuggestionsLoading(false)
        }
    }

    // Generic tag helpers (preferred skills, languages, benefits)
    const addTag = (field, input, setInput) => {
        const value = input.trim()
        if (!value) return
        if (!jobData[field].includes(value)) {
            updateJobData(field, [...jobData[field], value])
        }
        setInput('')
    }

    const removeTag = (field, value) => {
        updateJobData(field, jobData[field].filter(v => v !== value))
    }

    const tagKeyDown = (field, input, setInput) => (e) => {
        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            addTag(field, input, setInput)
        }
    }

    // Toggle PWD disability
    const toggleDisability = (value) => {
        const current = jobData.pwdDisabilities
        updateJobData(
            'pwdDisabilities',
            current.includes(value) ? current.filter(d => d !== value) : [...current, value]
        )
    }

    // Validation
    const validateStep = (step) => {
        const errors = {}

        if (step === 1) {
            const title = jobData.title.trim()
            if (!title) {
                errors.title = 'Job title is required'
            } else if (title.length < 5) {
                errors.title = 'Job title must be at least 5 characters'
            } else if (title.length > 100) {
                errors.title = 'Job title must be 100 characters or less'
            }
            if (!jobData.category) {
                errors.category = 'Please select a category'
            }
            if (!jobData.type) {
                errors.type = 'Please select an employment type'
            }
            if (!jobData.workArrangement) {
                errors.workArrangement = 'Please select a work arrangement'
            }
            if (['on-site', 'hybrid'].includes(jobData.workArrangement)) {
                if (!jobData.workProvince) {
                    errors.workProvince = 'Province is required for on-site or hybrid roles'
                } else if (!jobData.workCity) {
                    errors.workCity = 'City / Municipality is required'
                }
            }
            if (!jobData.vacancies || Number(jobData.vacancies) < 1) {
                errors.vacancies = 'At least 1 vacancy is required'
            }
        }

        if (step === 2) {
            if (!jobData.salaryMin || isNaN(jobData.salaryMin) || Number(jobData.salaryMin) < 0) {
                errors.salaryMin = 'Valid minimum salary is required'
            }
            if (!jobData.salaryMax || isNaN(jobData.salaryMax) || Number(jobData.salaryMax) < 0) {
                errors.salaryMax = 'Valid maximum salary is required'
            }
            if (Number(jobData.salaryMax) < Number(jobData.salaryMin)) {
                errors.salaryMax = 'Maximum salary must be greater than minimum'
            }
            if (!jobData.jobSummary || jobData.jobSummary.trim().length < 50) {
                errors.jobSummary = 'Job summary must be at least 50 characters'
            }
            if (!jobData.keyResponsibilities || jobData.keyResponsibilities.trim().length < 20) {
                errors.keyResponsibilities = 'Please describe the key responsibilities'
            }
        }

        if (step === 3) {
            if (!jobData.educationLevel) {
                errors.educationLevel = 'Please select a minimum education level'
            }
            if (!jobData.experienceLevel) {
                errors.experienceLevel = 'Please select a minimum experience level'
            }
            if (jobData.requiredSkills.length === 0) {
                errors.requiredSkills = 'At least one required skill is needed'
            }
            if (jobData.requiredLanguages.length === 0) {
                errors.requiredLanguages = 'At least one required language is needed'
            }
        }

        if (step === 4) {
            if (jobData.acceptsPwd && jobData.pwdDisabilities.length === 0) {
                errors.pwdDisabilities = 'Please select at least one disability category'
            }
        }

        if (step === 5) {
            if (jobData.deadline) {
                const today = new Date()
                today.setHours(0, 0, 0, 0)
                const deadline = new Date(jobData.deadline)
                if (deadline < today) {
                    errors.deadline = 'Deadline must be a future date'
                }
            }
            if (!jobData.filterMode) {
                errors.filterMode = 'Please select a matching mode'
            }
        }

        setStepErrors(errors)
        return Object.keys(errors).length === 0
    }

    const handleNextStep = () => {
        if (validateStep(currentStep)) {
            setCurrentStep(prev => Math.min(prev + 1, 5))
        }
    }

    const handlePrevStep = () => {
        setCurrentStep(prev => Math.max(prev - 1, 1))
    }

    // Publish or update job
    const publishJob = async () => {
        // Build final arrays by flushing any text still in tag inputs (state updates are async,
        // so we compute the merged values directly here rather than calling addTag)
        const mergeTag = (existing, pending) => {
            const v = pending.trim()
            return v && !existing.includes(v) ? [...existing, v] : existing
        }
        const finalPreferredSkills = mergeTag(jobData.preferredSkills, preferredSkillInput)
        const finalLanguages = mergeTag(jobData.requiredLanguages, languageInput)
        const finalBenefits = mergeTag(jobData.benefits, benefitInput)

        // Validate every step before submit
        for (let s = 1; s <= 5; s++) {
            if (!validateStep(s)) {
                setCurrentStep(s)
                return
            }
        }

        setLoading(true)
        setError('')

        try {
            // Legacy description = Summary + Responsibilities combined
            const combinedDescription = [
                jobData.jobSummary.trim(),
                '',
                'Key Responsibilities:',
                jobData.keyResponsibilities.trim(),
            ].join('\n')

            const jobDocument = {
                title: jobData.title.trim(),
                category: jobData.category,
                type: jobData.type,
                work_arrangement: jobData.workArrangement,
                work_province: jobData.workProvince || null,
                work_city: jobData.workCity || null,
                location: jobData.workCity && jobData.workProvince
                    ? `${jobData.workCity}, ${jobData.workProvince}`
                    : (jobData.workCity || jobData.workProvince || ''),
                vacancies: Number(jobData.vacancies),

                job_summary: jobData.jobSummary.trim(),
                key_responsibilities: jobData.keyResponsibilities.trim(),
                description: combinedDescription,
                salary_range: `PHP ${Number(jobData.salaryMin).toLocaleString()} - ${Number(jobData.salaryMax).toLocaleString()}`,
                salary_min: Number(jobData.salaryMin),
                salary_max: Number(jobData.salaryMax),
                benefits: finalBenefits,

                education_level: jobData.educationLevel,
                course_strand: jobData.courseStrand.trim() || null,
                experience_level: jobData.experienceLevel,
                requirements: jobData.requiredSkills,
                preferred_skills: finalPreferredSkills,
                required_languages: finalLanguages,
                licenses_certifications: jobData.licensesCertifications.trim() || null,

                accepts_pwd: jobData.acceptsPwd,
                pwd_disabilities: jobData.acceptsPwd ? jobData.pwdDisabilities : [],
                accepts_ofw: jobData.acceptsOfw,
                other_qualifications: jobData.otherQualifications.trim() || null,

                deadline: jobData.deadline || null,
                filter_mode: jobData.filterMode,
                ai_matching_enabled: jobData.aiMatchingEnabled,

                employer_id: currentUser.uid,
                employer_name: userData?.name || 'Unknown',
            }

            let savedJobId = null
            if (isEditMode) {
                jobDocument.updated_at = new Date().toISOString()
                const { error } = await supabase
                    .from('job_postings')
                    .update(jobDocument)
                    .eq('id', editId)
                    .eq('employer_id', currentUser.uid)
                if (error) throw error
                savedJobId = editId
            } else {
                jobDocument.status = 'open'
                const { data: insertedJob, error } = await supabase
                    .from('job_postings')
                    .insert(jobDocument)
                    .select('id')
                    .single()
                if (error) throw error
                savedJobId = insertedJob.id
            }

            if (savedJobId) {
                (async () => {
                    try {
                        const allRequirements = [...jobData.requiredSkills, ...finalPreferredSkills].filter(Boolean)
                        if (!allRequirements.length) return
                        const aliases = await expandJobRequirementAliases(allRequirements)
                        if (!aliases || !Object.keys(aliases).length) return
                        await supabase
                            .from('job_postings')
                            .update({ requirement_aliases: aliases })
                            .eq('id', savedJobId)
                            .eq('employer_id', currentUser.uid)
                    } catch (err) {
                        console.warn('expandJobRequirementAliases background update failed:', err?.message)
                    }
                })()
            }

            if (DRAFT_KEY) localStorage.removeItem(DRAFT_KEY)
            setSuccess(true)
            setTimeout(() => {
                navigate('/my-listings')
            }, 2000)
        } catch (err) {
            console.error('Error saving job:', err)
            setError(isEditMode ? 'Failed to update job. Please try again.' : 'Failed to post job. Please try again.')
        } finally {
            setLoading(false)
        }
    }

    // Steps configuration
    const steps = [
        { number: 1, title: 'Overview', icon: Briefcase },
        { number: 2, title: 'Role & Pay', icon: FileText },
        { number: 3, title: 'Qualifications', icon: GraduationCap },
        { number: 4, title: 'Inclusivity', icon: Heart },
        { number: 5, title: 'Review', icon: CheckCircle },
    ]

    // Verification check
    if (!isVerified()) {
        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="card max-w-md text-center">
                    <div className="w-16 h-16 bg-amber-50 ring-1 ring-inset ring-amber-200 rounded-full flex items-center justify-center mx-auto mb-4">
                        <AlertCircle className="w-8 h-8 text-amber-700" aria-hidden="true" />
                    </div>
                    <h2 className="text-2xl font-bold text-gray-900 mb-2">Verification Required</h2>
                    {isKycBlocking(userData?.kyc_status) ? (
                        <KycStatusNotice
                            status={userData.kyc_status}
                            className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6 text-amber-900"
                        />
                    ) : (
                        <p className="text-gray-600 mb-6">
                            Your account must be verified by the PESO administrator before you can post job openings.
                        </p>
                    )}
                    <button onClick={() => navigate('/dashboard')} className="btn-primary">
                        Return to Dashboard
                    </button>
                </div>
            </div>
        )
    }

    if (fetchingJob) {
        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="card max-w-md text-center" role="status">
                    <Loader2 className="w-8 h-8 text-primary-700 animate-spin mx-auto mb-4" aria-hidden="true" />
                    <p className="text-gray-600">Loading job data...</p>
                </div>
            </div>
        )
    }

    if (success) {
        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="card max-w-md text-center animate-fade-in" role="status">
                    <div className="w-16 h-16 bg-emerald-50 ring-1 ring-inset ring-emerald-200 rounded-full flex items-center justify-center mx-auto mb-4">
                        <CheckCircle className="w-8 h-8 text-emerald-700" aria-hidden="true" />
                    </div>
                    <h2 className="text-2xl font-bold text-gray-900 mb-2">
                        {isEditMode ? 'Job Updated Successfully!' : 'Job Posted Successfully!'}
                    </h2>
                    <p className="text-gray-600">
                        {isEditMode
                            ? 'Your changes have been saved. Redirecting to your listings...'
                            : jobData.aiMatchingEnabled
                                ? 'AI matching is enabled. Qualified candidates will be notified automatically.'
                                : 'Your job listing is now live. Redirecting to your listings...'}
                    </p>
                </div>
            </div>
        )
    }

    // Reusable tag input renderer
    const renderTagInput = (field, input, setInput, placeholder, suggestions = [], errorId) => (
        <>
            <div className="flex gap-2">
                <input
                    id={`tag-input-${field}`}
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={tagKeyDown(field, input, setInput)}
                    className="input-field flex-1 min-w-0"
                    placeholder={placeholder}
                    aria-invalid={errorId ? 'true' : undefined}
                    aria-describedby={errorId}
                />
                <button
                    type="button"
                    onClick={() => addTag(field, input, setInput)}
                    className="btn-primary shrink-0 px-3"
                    aria-label="Add"
                >
                    <Plus className="w-5 h-5" aria-hidden="true" />
                </button>
            </div>
            {jobData[field].length > 0 && (
                <div className="flex flex-wrap gap-2 mt-3">
                    {jobData[field].map(value => (
                        <span
                            key={value}
                            className="inline-flex items-center gap-1 max-w-full pl-3 pr-1 py-1 bg-primary-50 text-primary-800 ring-1 ring-inset ring-primary-200 rounded-full text-sm font-medium break-words"
                        >
                            {value}
                            <button
                                type="button"
                                onClick={() => removeTag(field, value)}
                                className="btn-icon-sm -my-1 w-7 h-7 rounded-full text-primary-700 hover:bg-primary-100 hover:text-primary-900"
                                aria-label={`Remove ${value}`}
                            >
                                <X className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </span>
                    ))}
                </div>
            )}
            {suggestions.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                    {suggestions
                        .filter(s => !jobData[field].includes(s))
                        .slice(0, 6)
                        .map(s => (
                            <button
                                key={s}
                                type="button"
                                onClick={() => {
                                    if (!jobData[field].includes(s)) {
                                        updateJobData(field, [...jobData[field], s])
                                    }
                                }}
                                className="chip"
                            >
                                + {s}
                            </button>
                        ))}
                </div>
            )}
        </>
    )

    return (
        <div className="min-h-screen py-6 sm:py-8 px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl mx-auto">
                {/* Header */}
                <div className="mb-6 sm:mb-8">
                    <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-2">{isEditMode ? 'Edit Job Listing' : 'Post a New Job'}</h1>
                    <p className="text-gray-600">Complete all steps to publish your job listing.</p>
                </div>

                {/* Progress Bar */}
                <div className="mb-6 sm:mb-8">
                    <div className="flex items-center justify-between mb-3 sm:mb-4">
                        {steps.map((step, index) => (
                            <div key={step.number} className={`flex items-center ${index < steps.length - 1 ? 'flex-1 md:flex-none' : ''}`}>
                                <div aria-hidden="true" className={`
                                    flex items-center justify-center shrink-0 w-9 h-9 sm:w-10 sm:h-10 rounded-full font-semibold transition-colors duration-200 ease-out-quart
                                    ${currentStep === step.number
                                        ? 'bg-primary-700 text-white ring-4 ring-primary-100'
                                        : currentStep > step.number
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-white text-gray-500 ring-1 ring-inset ring-gray-300'
                                    }
                                `}>
                                    {currentStep > step.number ? (
                                        <CheckCircle className="w-5 h-5" />
                                    ) : (
                                        <step.icon className="w-5 h-5" />
                                    )}
                                </div>
                                {index < steps.length - 1 && (
                                    <div aria-hidden="true" className={`
                                        flex-1 md:flex-none md:w-16 h-1 mx-1.5 sm:mx-2 rounded-full transition-colors duration-200 ease-out-quart
                                        ${currentStep > step.number ? 'bg-emerald-600' : 'bg-gray-200'}
                                    `} />
                                )}
                            </div>
                        ))}
                    </div>
                    <div className="flex justify-center sm:justify-between text-sm sm:text-xs md:text-sm">
                        {steps.map(step => (
                            <span
                                key={step.number}
                                aria-current={currentStep === step.number ? 'step' : undefined}
                                className={`
                                ${currentStep === step.number ? 'text-primary-700 font-semibold' : 'text-gray-600 sr-only sm:not-sr-only'}
                            `}>
                                {step.title}
                            </span>
                        ))}
                    </div>
                </div>

                {/* Form Card */}
                <div className="card">
                    {error && (
                        <div className="alert-error mb-6" role="alert">
                            <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" aria-hidden="true" />
                            <p>{error}</p>
                        </div>
                    )}

                    {/* ========================= Step 1: Job Overview ========================= */}
                    {currentStep === 1 && (
                        <div className="space-y-6 animate-fade-in">
                            <h2 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
                                <Briefcase className="w-6 h-6 text-primary-700" aria-hidden="true" />
                                Basic Information
                            </h2>

                            {/* Job Title */}
                            <div>
                                <label htmlFor="job-title" className="label">Job / Position Title *</label>
                                <input
                                    id="job-title"
                                    type="text"
                                    value={jobData.title}
                                    onChange={(e) => updateJobData('title', e.target.value)}
                                    className="input-field"
                                    placeholder="e.g. Electrician, Plumber, Welder"
                                    maxLength={100}
                                    aria-invalid={stepErrors.title ? 'true' : undefined}
                                    aria-describedby={stepErrors.title ? 'job-title-error' : undefined}
                                />
                                <FieldError id="job-title-error">{stepErrors.title}</FieldError>
                            </div>

                            {/* Category */}
                            <fieldset aria-describedby={stepErrors.category ? 'job-category-error' : undefined}>
                                <legend className="label">Job Category *</legend>
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3">
                                    {Object.entries(SKILL_CATEGORIES).map(([key, cat]) => (
                                        <label key={key} className="choice-card items-center gap-2.5 p-3">
                                            <input
                                                type="radio"
                                                name="job-category"
                                                value={key}
                                                className="radio mt-0"
                                                checked={jobData.category === key}
                                                onChange={() => updateJobData('category', key)}
                                                aria-invalid={stepErrors.category ? 'true' : undefined}
                                            />
                                            <span className="min-w-0 font-medium text-gray-900 text-sm">{cat.name}</span>
                                        </label>
                                    ))}
                                </div>
                                <FieldError id="job-category-error">{stepErrors.category}</FieldError>
                            </fieldset>

                            {/* Nature of Work */}
                            <fieldset aria-describedby={stepErrors.type ? 'job-type-error' : undefined}>
                                <legend className="label">Nature of Work *</legend>
                                <div className="flex flex-wrap gap-2">
                                    {EMPLOYMENT_TYPES.map(opt => (
                                        <ChipRadio
                                            key={opt.value}
                                            name="job-type"
                                            checked={jobData.type === opt.value}
                                            onChange={() => updateJobData('type', opt.value)}
                                        >
                                            {opt.label}
                                        </ChipRadio>
                                    ))}
                                </div>
                                <FieldError id="job-type-error">{stepErrors.type}</FieldError>
                            </fieldset>

                            {/* Work Arrangement */}
                            <fieldset aria-describedby={stepErrors.workArrangement ? 'work-arrangement-error' : undefined}>
                                <legend className="label">Work Arrangement *</legend>
                                <div className="flex flex-wrap gap-2">
                                    {WORK_ARRANGEMENTS.map(opt => (
                                        <ChipRadio
                                            key={opt.value}
                                            name="work-arrangement"
                                            checked={jobData.workArrangement === opt.value}
                                            onChange={() => updateJobData('workArrangement', opt.value)}
                                        >
                                            {opt.label}
                                        </ChipRadio>
                                    ))}
                                </div>
                                <FieldError id="work-arrangement-error">{stepErrors.workArrangement}</FieldError>
                            </fieldset>

                            {/* Place of Work Location */}
                            <fieldset className="space-y-3">
                                <legend className="label">
                                    Place of Work (Location)
                                    {['on-site', 'hybrid'].includes(jobData.workArrangement) && ' *'}
                                </legend>
                                {jobData.workArrangement === 'remote' ? (
                                    <p className="text-sm text-gray-600 italic">Not applicable for remote roles.</p>
                                ) : (
                                    <div className="space-y-3">
                                        <SearchableSelect
                                            label="Province"
                                            name="workProvince"
                                            value={resolvedProvinceName || ''}
                                            onChange={handleProvinceChange}
                                            options={provinceOptions}
                                            icon={MapPin}
                                            required={['on-site', 'hybrid'].includes(jobData.workArrangement)}
                                            error={stepErrors.workProvince}
                                        />
                                        <SearchableSelect
                                            label="City / Municipality"
                                            name="workCity"
                                            value={resolvedCityName || ''}
                                            onChange={handleWorkCityChange}
                                            options={cityOptions}
                                            icon={MapPin}
                                            required={['on-site', 'hybrid'].includes(jobData.workArrangement)}
                                            error={stepErrors.workCity}
                                        />
                                    </div>
                                )}
                            </fieldset>

                            {/* Vacancies */}
                            <div>
                                <label htmlFor="job-vacancies" className="label">Number of Vacancies *</label>
                                <input
                                    id="job-vacancies"
                                    type="number"
                                    inputMode="numeric"
                                    min="1"
                                    value={jobData.vacancies}
                                    onChange={(e) => updateJobData('vacancies', e.target.value)}
                                    className="input-field w-32"
                                    aria-invalid={stepErrors.vacancies ? 'true' : undefined}
                                    aria-describedby={stepErrors.vacancies ? 'job-vacancies-error' : undefined}
                                />
                                <FieldError id="job-vacancies-error">{stepErrors.vacancies}</FieldError>
                            </div>
                        </div>
                    )}

                    {/* ========================= Step 2: Role Details & Compensation ========================= */}
                    {currentStep === 2 && (
                        <div className="space-y-6 animate-fade-in">
                            <h2 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
                                <FileText className="w-6 h-6 text-primary-700" aria-hidden="true" />
                                Role Details & Compensation
                            </h2>

                            {/* Salary Range */}
                            <fieldset>
                                <legend className="label">Salary Range (PHP/month) *</legend>
                                <div className="flex flex-col sm:flex-row gap-2 sm:gap-4">
                                    <div className="flex-1 min-w-0">
                                        <div className="input-group">
                                            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-medium text-gray-500" aria-hidden="true">₱</span>
                                            <input
                                                type="number"
                                                inputMode="numeric"
                                                value={jobData.salaryMin}
                                                onChange={(e) => updateJobData('salaryMin', e.target.value)}
                                                className="input-field pl-8"
                                                placeholder="Minimum"
                                                aria-label="Minimum salary (PHP per month)"
                                                aria-invalid={stepErrors.salaryMin ? 'true' : undefined}
                                                aria-describedby={stepErrors.salaryMin ? 'salary-min-error' : undefined}
                                            />
                                        </div>
                                        <FieldError id="salary-min-error">{stepErrors.salaryMin}</FieldError>
                                    </div>
                                    <span className="flex items-center self-center sm:self-auto sm:h-11 text-sm sm:text-base text-gray-600" aria-hidden="true">to</span>
                                    <div className="flex-1 min-w-0">
                                        <div className="input-group">
                                            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-medium text-gray-500" aria-hidden="true">₱</span>
                                            <input
                                                type="number"
                                                inputMode="numeric"
                                                value={jobData.salaryMax}
                                                onChange={(e) => updateJobData('salaryMax', e.target.value)}
                                                className="input-field pl-8"
                                                placeholder="Maximum"
                                                aria-label="Maximum salary (PHP per month)"
                                                aria-invalid={stepErrors.salaryMax ? 'true' : undefined}
                                                aria-describedby={stepErrors.salaryMax ? 'salary-max-error' : undefined}
                                            />
                                        </div>
                                        <FieldError id="salary-max-error">{stepErrors.salaryMax}</FieldError>
                                    </div>
                                </div>
                            </fieldset>

                            {/* Job Summary */}
                            <div>
                                <label htmlFor="job-summary" className="label">
                                    Job Summary *
                                    <span className="label-optional ml-2">
                                        ({jobData.jobSummary.length}/50 min)
                                    </span>
                                </label>
                                <textarea
                                    id="job-summary"
                                    rows={4}
                                    value={jobData.jobSummary}
                                    onChange={(e) => updateJobData('jobSummary', e.target.value)}
                                    className="input-field"
                                    placeholder="A short overview of the role and its impact on the company..."
                                    aria-invalid={stepErrors.jobSummary ? 'true' : undefined}
                                    aria-describedby={stepErrors.jobSummary ? 'job-summary-error' : undefined}
                                />
                                <FieldError id="job-summary-error">{stepErrors.jobSummary}</FieldError>
                            </div>

                            {/* Key Responsibilities */}
                            <div>
                                <label htmlFor="job-responsibilities" className="label">Key Responsibilities *</label>
                                <textarea
                                    id="job-responsibilities"
                                    rows={6}
                                    value={jobData.keyResponsibilities}
                                    onChange={(e) => updateJobData('keyResponsibilities', e.target.value)}
                                    className="input-field"
                                    aria-invalid={stepErrors.keyResponsibilities ? 'true' : undefined}
                                    aria-describedby={stepErrors.keyResponsibilities ? 'job-responsibilities-error' : undefined}
                                    placeholder={'List the main duties. One per line, e.g.:\n- Install and repair electrical wiring\n- Diagnose equipment issues\n- Ensure safety compliance'}
                                />
                                <FieldError id="job-responsibilities-error">{stepErrors.keyResponsibilities}</FieldError>
                            </div>

                            {/* Benefits */}
                            <div>
                                <label htmlFor="tag-input-benefits" className="label">Benefits & Perks <span className="label-optional">(Optional)</span></label>
                                {renderTagInput('benefits', benefitInput, setBenefitInput, 'Add a benefit and press Enter', COMMON_BENEFITS)}
                            </div>
                        </div>
                    )}

                    {/* ========================= Step 3: Qualifications & Skills ========================= */}
                    {currentStep === 3 && (
                        <div className="space-y-6 animate-fade-in">
                            <h2 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
                                <GraduationCap className="w-6 h-6 text-primary-700" aria-hidden="true" />
                                Qualifications & Skills
                            </h2>

                            {/* Education Level */}
                            <div>
                                <label htmlFor="education-level" className="label">Minimum Education Level *</label>
                                <Select
                                    id="education-level"
                                    icon={GraduationCap}
                                    invalid={!!stepErrors.educationLevel}
                                    ariaDescribedBy={stepErrors.educationLevel ? 'education-level-error' : undefined}
                                    options={EDUCATION_OPTIONS}
                                    value={jobData.educationLevel}
                                    onChange={(val) => {
                                        updateJobData('educationLevel', val)
                                        if (!['senior-high', 'college', 'postgraduate'].includes(val)) {
                                            updateJobData('courseStrand', '')
                                        }
                                    }}
                                    placeholder="Select education level"
                                />
                                <FieldError id="education-level-error">{stepErrors.educationLevel}</FieldError>
                            </div>

                            {/* Course / Strand — shown only when education level is SHS, college, or postgraduate */}
                            {['senior-high', 'college', 'postgraduate'].includes(jobData.educationLevel) && (
                                <div>
                                    <SearchableSelect
                                        label="Course / SHS Strand (Optional)"
                                        name="courseStrand"
                                        value={jobData.courseStrand}
                                        onChange={(e) => {
                                            updateJobData('courseStrand', e.target.value)
                                        }}
                                        options={
                                            jobData.educationLevel === 'senior-high'
                                                ? coursesData.seniorHigh
                                                : jobData.educationLevel === 'postgraduate'
                                                    ? coursesData.graduate
                                                    : coursesData.tertiary
                                        }
                                        grouped
                                        placeholder="Select a course or strand"
                                    />
                                </div>
                            )}

                            {/* Experience Level */}
                            <fieldset aria-describedby={stepErrors.experienceLevel ? 'experience-level-error' : undefined}>
                                <legend className="label">Work Experience Minimum Timeframe *</legend>
                                <div className="flex flex-wrap gap-2">
                                    {EXPERIENCE_LEVELS.map(level => (
                                        <ChipRadio
                                            key={level.value}
                                            name="experience-level"
                                            checked={jobData.experienceLevel === level.value}
                                            onChange={() => updateJobData('experienceLevel', level.value)}
                                        >
                                            {level.label}
                                        </ChipRadio>
                                    ))}
                                </div>
                                <FieldError id="experience-level-error">{stepErrors.experienceLevel}</FieldError>
                            </fieldset>

                            {/* Required Skills (autocomplete) */}
                            <div>
                                <label htmlFor="required-skills" className="label">Required Skills *</label>
                                <div className="input-group">
                                    <Search className="input-icon" aria-hidden="true" />
                                    <input
                                        id="required-skills"
                                        ref={skillInputRef}
                                        type="text"
                                        autoComplete="off"
                                        aria-autocomplete="list"
                                        aria-expanded={showSuggestions}
                                        aria-invalid={stepErrors.requiredSkills ? 'true' : undefined}
                                        aria-describedby={stepErrors.requiredSkills ? 'required-skills-error' : undefined}
                                        value={skillInput}
                                        onChange={(e) => setSkillInput(e.target.value)}
                                        onKeyDown={handleSkillKeyDown}
                                        onFocus={() => skillInput && setShowSuggestions(true)}
                                        className="input-field pl-10"
                                        placeholder="Type to search skills..."
                                    />

                                    {showSuggestions && (
                                        <div
                                            ref={suggestionsRef}
                                            className="menu-panel absolute z-dropdown left-0 right-0 mt-1.5 max-h-60 overflow-y-auto overscroll-contain"
                                        >
                                            {skillSuggestions.map((skill, index) => (
                                                <button
                                                    key={skill}
                                                    type="button"
                                                    onClick={() => addSkill(skill)}
                                                    data-index={index}
                                                    className="menu-item"
                                                >
                                                    <span>{skill}</span>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <FieldError id="required-skills-error">{stepErrors.requiredSkills}</FieldError>

                                {jobData.requiredSkills.length > 0 && (
                                    <div className="flex flex-wrap gap-2 mt-3">
                                        {jobData.requiredSkills.map(skill => {
                                            const supplyCount = skillSupplyCounts.get(skill.toLowerCase())
                                            return (
                                                <span
                                                    key={skill}
                                                    className="inline-flex items-center gap-1 max-w-full pl-3 pr-1 py-1 bg-primary-50 text-primary-800 ring-1 ring-inset ring-primary-200 rounded-full text-sm font-medium break-words"
                                                >
                                                    {skill}
                                                    {supplyCount > 0 && (
                                                        <span
                                                            className="ml-1 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold leading-none"
                                                            title={`${supplyCount} jobseeker${supplyCount !== 1 ? 's' : ''} in San Carlos have this skill`}
                                                        >
                                                            {supplyCount}
                                                        </span>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => removeSkill(skill)}
                                                        className="btn-icon-sm -my-1 w-7 h-7 rounded-full text-primary-700 hover:bg-primary-100 hover:text-primary-900"
                                                        aria-label={`Remove ${skill}`}
                                                    >
                                                        <X className="w-4 h-4" aria-hidden="true" />
                                                    </button>
                                                </span>
                                            )
                                        })}
                                    </div>
                                )}

                                {/* AI skill suggestions panel */}
                                <div className="mt-4 p-4 bg-primary-50 border border-primary-100 rounded-xl">
                                    <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                                        <div className="flex items-center gap-2">
                                            <Brain className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                            <span className="text-sm font-semibold text-primary-900">AI Skill Suggestions</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={handleGenerateAiSuggestions}
                                            disabled={aiSuggestionsLoading}
                                            aria-busy={aiSuggestionsLoading}
                                            className="btn-primary btn-sm w-full sm:w-auto shrink-0"
                                        >
                                            {aiSuggestionsLoading
                                                ? <Loader2 className="w-4 h-4 animate-spin" />
                                                : <Sparkles className="w-4 h-4" />}
                                            {aiSuggestionsLoading ? 'Analyzing...' : (aiSuggestionsGenerated ? 'Regenerate AI suggestions' : 'Generate AI skill suggestions')}
                                        </button>
                                    </div>

                                    {!aiSuggestionsGenerated && !aiSuggestionsLoading && (
                                        <p className="text-xs text-primary-800">
                                            Click the button to let AI review your job title, category, and description for skill suggestions. Nothing will be added automatically — you choose what to include.
                                        </p>
                                    )}

                                    {aiSuggestionsLoading && (
                                        <div className="mt-2 flex items-center gap-2 p-3 bg-white border border-primary-100 rounded-lg" role="status">
                                            <Loader2 className="w-4 h-4 text-primary-700 animate-spin flex-shrink-0" aria-hidden="true" />
                                            <p className="text-xs text-primary-800 font-medium">Analyzing your job details…</p>
                                        </div>
                                    )}

                                    {aiSuggestionsGenerated && !aiSuggestionsLoading && (
                                        <div className="mt-3 space-y-4">
                                            {aiSuggestionsSource === 'llm' ? (
                                                <>
                                                    {aiRequiredSkillSuggestions.filter(s => !jobData.requiredSkills.includes(s)).length > 0 && (
                                                        <div>
                                                            <p className="text-[11px] uppercase tracking-wide font-semibold text-primary-800 mb-1">
                                                                AI Suggested Required Skills
                                                            </p>
                                                            <p className="text-xs text-primary-800 mb-2">
                                                                Skills the AI identified as essential for this role. Review before adding.
                                                            </p>
                                                            <div className="flex flex-wrap gap-2">
                                                                {aiRequiredSkillSuggestions
                                                                    .filter(s => !jobData.requiredSkills.includes(s))
                                                                    .map(skill => (
                                                                        <button
                                                                            key={skill}
                                                                            type="button"
                                                                            onClick={() => {
                                                                                addSkill(skill)
                                                                                setAiRequiredSkillSuggestions(prev => prev.filter(s => s !== skill))
                                                                            }}
                                                                            className="chip"
                                                                        >
                                                                            <span className="leading-none">+</span>
                                                                            <span>{skill}</span>
                                                                        </button>
                                                                    ))
                                                                }
                                                            </div>
                                                        </div>
                                                    )}
                                                    {aiRequiredSkillSuggestions.filter(s => !jobData.requiredSkills.includes(s)).length === 0 && (
                                                        <p className="text-xs text-primary-800 italic">
                                                            No new suggestions. Try adding more job description details and regenerate.
                                                        </p>
                                                    )}
                                                </>
                                            ) : (
                                                <div>
                                                    <p className="text-[11px] uppercase tracking-wide font-semibold text-primary-800 mb-1">
                                                        Suggested Skills From Job Description
                                                    </p>
                                                    <p className="text-xs text-primary-800 mb-2">
                                                        AI suggestions were unavailable, so we used your job title, description, and vocabulary.
                                                    </p>
                                                    <div className="flex flex-wrap gap-2">
                                                        {aiRequiredSkillSuggestions
                                                            .filter(s => !jobData.requiredSkills.includes(s))
                                                            .map(skill => (
                                                                <button
                                                                    key={skill}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        addSkill(skill)
                                                                        setAiRequiredSkillSuggestions(prev => prev.filter(s => s !== skill))
                                                                    }}
                                                                    className="chip"
                                                                >
                                                                    <span className="leading-none">+</span>
                                                                    <span>{skill}</span>
                                                                </button>
                                                            ))
                                                        }
                                                    </div>
                                                    {aiRequiredSkillSuggestions.filter(s => !jobData.requiredSkills.includes(s)).length === 0 && (
                                                        <p className="text-xs text-primary-800 italic">All suggestions have been added, or none were found.</p>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>

                                {/* 🌱 Market Trending Skills panel */}
                                {marketTrendSkills.length > 0 && (() => {
                                    const fresh = marketTrendSkills.filter(d => !jobData.requiredSkills.includes(d.requirement))
                                    if (fresh.length === 0) return null
                                    return (
                                        <div className="mt-4 p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                                            <div className="flex items-center gap-2 mb-2">
                                                <TrendingUp className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                                                <p className="text-sm font-medium text-emerald-900">
                                                    Trending in San Carlos — add skills jobseekers already have
                                                </p>
                                            </div>
                                            <p className="text-xs text-emerald-800 mb-3">
                                                These skills are commonly listed by local jobseekers. Using them maximises your applicant pool.
                                            </p>
                                            <div className="flex flex-wrap gap-2">
                                                {fresh.map(d => {
                                                    const supplyCount = skillSupplyCounts.get(d.requirement.toLowerCase())
                                                    return (
                                                        <button
                                                            key={d.requirement}
                                                            type="button"
                                                            onClick={() => addSkill(d.requirement)}
                                                            className="chip border-emerald-300 text-emerald-800 hover:border-emerald-500 hover:bg-emerald-50"
                                                            title={`Requested in ${d.demand_count} open job${d.demand_count !== 1 ? 's' : ''}`}
                                                        >
                                                            + {d.requirement}
                                                            {supplyCount > 0 && (
                                                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold leading-none">
                                                                    {supplyCount} seekers
                                                                </span>
                                                            )}
                                                        </button>
                                                    )
                                                })}
                                            </div>
                                        </div>
                                    )
                                })()}

                            {/* Preferred Skills */}
                            <div>
                                <label htmlFor="tag-input-preferredSkills" className="label">Preferred Skills <span className="label-optional">(Optional)</span></label>
                                <p className="field-hint mt-0 mb-2">Nice-to-have skills for AI bonus scoring.</p>
                                {renderTagInput('preferredSkills', preferredSkillInput, setPreferredSkillInput, 'Add a preferred skill and press Enter')}
                                {aiSuggestionsGenerated && aiSuggestionsSource === 'llm' && aiPreferredSkillSuggestions.filter(s => !jobData.preferredSkills.includes(s) && !jobData.requiredSkills.includes(s)).length > 0 && (
                                    <div className="mt-3">
                                        <div className="flex items-center gap-1.5 mb-1">
                                            <Brain className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" />
                                            <p className="text-[11px] uppercase tracking-wide font-semibold text-primary-800">
                                                AI Suggested Preferred Skills
                                            </p>
                                        </div>
                                        <p className="text-xs text-gray-600 mb-2">
                                            Bonus hard skills that can strengthen this posting without being strict requirements.
                                        </p>
                                        <div className="flex flex-wrap gap-2">
                                            {aiPreferredSkillSuggestions
                                                .filter(s => !jobData.preferredSkills.includes(s) && !jobData.requiredSkills.includes(s))
                                                .map(skill => (
                                                    <button
                                                        key={skill}
                                                        type="button"
                                                        onClick={() => {
                                                            updateJobData('preferredSkills', [...jobData.preferredSkills, skill])
                                                            setAiPreferredSkillSuggestions(prev => prev.filter(s => s !== skill))
                                                        }}
                                                        className="chip"
                                                    >
                                                        <span className="leading-none">+</span>
                                                        <span>{skill}</span>
                                                    </button>
                                                ))
                                            }
                                        </div>
                                    </div>
                                )}
                                {aiSuggestionsGenerated && aiSoftSkillSuggestions.filter(s => !jobData.preferredSkills.includes(s) && !jobData.requiredSkills.includes(s)).length > 0 && (
                                    <div className="mt-3">
                                        <div className="flex items-center gap-1.5 mb-1">
                                            <Sparkles className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" />
                                            <p className="text-[11px] uppercase tracking-wide font-semibold text-primary-800">
                                                Nice-to-have Skills
                                            </p>
                                        </div>
                                        <p className="text-xs text-gray-600 mb-2">
                                            Soft skills relevant to this role. Add any that apply.
                                        </p>
                                        <div className="flex flex-wrap gap-2">
                                            {aiSoftSkillSuggestions
                                                .filter(s => !jobData.preferredSkills.includes(s) && !jobData.requiredSkills.includes(s))
                                                .map(skill => (
                                                    <button
                                                        key={skill}
                                                        type="button"
                                                        onClick={() => {
                                                            updateJobData('preferredSkills', [...jobData.preferredSkills, skill])
                                                            setAiSoftSkillSuggestions(prev => prev.filter(s => s !== skill))
                                                        }}
                                                        className="chip"
                                                    >
                                                        <span className="leading-none">+</span>
                                                        <span>{skill}</span>
                                                    </button>
                                                ))
                                            }
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Required Languages */}
                            <div>
                                <label htmlFor="tag-input-requiredLanguages" className="label flex items-center gap-2">
                                    <Languages className="w-4 h-4 text-gray-500" aria-hidden="true" />
                                    Required Languages / Dialects *
                                </label>
                                {renderTagInput('requiredLanguages', languageInput, setLanguageInput, 'e.g. English, Tagalog, Ilocano', COMMON_LANGUAGES, stepErrors.requiredLanguages ? 'required-languages-error' : undefined)}
                                <FieldError id="required-languages-error">{stepErrors.requiredLanguages}</FieldError>
                            </div>

                            {/* Licenses / Certifications */}
                            <div>
                                <label htmlFor="job-licenses" className="label">Licenses, Certifications & Eligibility <span className="label-optional">(Optional)</span></label>
                                <textarea
                                    id="job-licenses"
                                    rows={3}
                                    value={jobData.licensesCertifications}
                                    onChange={(e) => updateJobData('licensesCertifications', e.target.value)}
                                    className="input-field"
                                    placeholder="e.g. Professional Driver's License, CPA, Civil Service Eligibility, TESDA NC II"
                                />
                            </div>
                        </div>
                    )}

                    {/* ========================= Step 4: Inclusive Hiring ========================= */}
                    {currentStep === 4 && (
                        <div className="space-y-6 animate-fade-in">
                            <h2 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
                                <Heart className="w-6 h-6 text-primary-700" aria-hidden="true" />
                                Inclusive Hiring & Special Qualifications
                            </h2>

                            {/* Accepts PWD */}
                            <fieldset>
                                <legend className="label">Accepts Persons with Disabilities (PWD)? *</legend>
                                <div className="flex gap-2">
                                    {[{ v: true, l: 'Yes' }, { v: false, l: 'No' }].map(opt => (
                                        <ChipRadio
                                            key={String(opt.v)}
                                            name="accepts-pwd"
                                            checked={jobData.acceptsPwd === opt.v}
                                            onChange={() => updateJobData('acceptsPwd', opt.v)}
                                        >
                                            <span className="px-2">{opt.l}</span>
                                        </ChipRadio>
                                    ))}
                                </div>

                                {jobData.acceptsPwd && (
                                    <fieldset
                                        className="mt-4 p-4 bg-gray-50 border border-gray-200 rounded-xl"
                                        aria-describedby={stepErrors.pwdDisabilities ? 'pwd-disabilities-error' : undefined}
                                    >
                                        <legend className="sr-only">Accommodated disabilities</legend>
                                        <p className="text-sm font-medium text-gray-800 mb-3" aria-hidden="true">Accommodated disabilities: *</p>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                                            {DISABILITY_OPTIONS.map(opt => (
                                                <label
                                                    key={opt.value}
                                                    className="choice-card items-center gap-2.5 min-h-[44px] px-3 py-2"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={jobData.pwdDisabilities.includes(opt.value)}
                                                        onChange={() => toggleDisability(opt.value)}
                                                        className="checkbox mt-0"
                                                        aria-invalid={stepErrors.pwdDisabilities ? 'true' : undefined}
                                                    />
                                                    <span className="min-w-0 break-words text-sm text-gray-800">{opt.label}</span>
                                                </label>
                                            ))}
                                        </div>
                                        <FieldError id="pwd-disabilities-error">{stepErrors.pwdDisabilities}</FieldError>
                                    </fieldset>
                                )}
                            </fieldset>

                            {/* Accepts OFWs */}
                            <fieldset>
                                <legend className="label flex items-center gap-2">
                                    <Globe className="w-4 h-4 text-gray-500" aria-hidden="true" />
                                    Accepts Returning OFWs? *
                                </legend>
                                <div className="flex gap-2">
                                    {[{ v: true, l: 'Yes' }, { v: false, l: 'No' }].map(opt => (
                                        <ChipRadio
                                            key={String(opt.v)}
                                            name="accepts-ofw"
                                            checked={jobData.acceptsOfw === opt.v}
                                            onChange={() => updateJobData('acceptsOfw', opt.v)}
                                        >
                                            <span className="px-2">{opt.l}</span>
                                        </ChipRadio>
                                    ))}
                                </div>
                            </fieldset>

                            {/* Other Qualifications */}
                            <div>
                                <label htmlFor="job-other-qualifications" className="label">Other Qualifications <span className="label-optional">(Optional)</span></label>
                                <textarea
                                    id="job-other-qualifications"
                                    rows={3}
                                    value={jobData.otherQualifications}
                                    onChange={(e) => updateJobData('otherQualifications', e.target.value)}
                                    className="input-field"
                                    placeholder="Any other physical or geographical requirements not covered above."
                                />
                            </div>
                        </div>
                    )}

                    {/* ========================= Step 5: Posting Settings + Review ========================= */}
                    {currentStep === 5 && (
                        <div className="space-y-6 animate-fade-in">
                            <h2 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
                                <Settings className="w-6 h-6 text-primary-700" aria-hidden="true" />
                                Posting Settings
                            </h2>

                            {/* Deadline */}
                            <div>
                                <label htmlFor="job-deadline" className="label">Application Deadline / Valid Until <span className="label-optional">(Optional)</span></label>
                                <input
                                    id="job-deadline"
                                    type="date"
                                    value={jobData.deadline}
                                    onChange={(e) => updateJobData('deadline', e.target.value)}
                                    className="input-field sm:max-w-xs"
                                    aria-invalid={stepErrors.deadline ? 'true' : undefined}
                                    aria-describedby={stepErrors.deadline ? 'job-deadline-hint job-deadline-error' : 'job-deadline-hint'}
                                />
                                <p id="job-deadline-hint" className="field-hint">If empty, the posting runs until manually closed.</p>
                                <FieldError id="job-deadline-error">{stepErrors.deadline}</FieldError>
                            </div>

                            {/* Filter Mode */}
                            <fieldset>
                                <legend className="label">Applicant Matching Mode *</legend>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                                    <label className="choice-card">
                                        <input
                                            type="radio"
                                            name="filter-mode"
                                            value="strict"
                                            className="radio"
                                            checked={jobData.filterMode === 'strict'}
                                            onChange={() => updateJobData('filterMode', 'strict')}
                                        />
                                        <span className="min-w-0">
                                            <span className="flex items-center gap-2 font-semibold text-gray-900">
                                                <CheckCircle className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                                Strict Matching
                                            </span>
                                            <span className="block mt-1 text-sm text-gray-600">
                                                Only candidates who meet <strong>all</strong> requirements can apply. Best for specialized roles.
                                            </span>
                                        </span>
                                    </label>
                                    <label className="choice-card">
                                        <input
                                            type="radio"
                                            name="filter-mode"
                                            value="flexible"
                                            className="radio"
                                            checked={jobData.filterMode === 'flexible'}
                                            onChange={() => updateJobData('filterMode', 'flexible')}
                                        />
                                        <span className="min-w-0">
                                            <span className="flex items-center gap-2 font-semibold text-gray-900">
                                                <Users className="w-4 h-4 text-primary-700" aria-hidden="true" />
                                                Flexible Matching
                                            </span>
                                            <span className="block mt-1 text-sm text-gray-600">
                                                Candidates can apply and <strong>justify skill gaps</strong>. Best for entry-level or trainable roles.
                                            </span>
                                        </span>
                                    </label>
                                </div>
                                {jobData.filterMode === 'flexible' && (
                                    <div className="alert-warning mt-3">
                                        <Info className="w-5 h-5 text-amber-700 flex-shrink-0 mt-0.5" aria-hidden="true" />
                                        <p>
                                            Applicants without exact skill matches will need to provide a written justification explaining why they&apos;re suitable.
                                        </p>
                                    </div>
                                )}
                            </fieldset>

                            {/* AI Matching */}
                            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-10 h-10 shrink-0 bg-emerald-600 rounded-xl flex items-center justify-center" aria-hidden="true">
                                            <Sparkles className="w-5 h-5 text-white" />
                                        </div>
                                        <div className="min-w-0">
                                            <label htmlFor="ai-matching-enabled" className="block font-semibold text-gray-900 cursor-pointer">Enable AI Matching</label>
                                            <p id="ai-matching-hint" className="text-sm text-gray-700">Automatically notify qualified candidates</p>
                                        </div>
                                    </div>

                                    <input
                                        id="ai-matching-enabled"
                                        type="checkbox"
                                        role="switch"
                                        className="switch"
                                        checked={!!jobData.aiMatchingEnabled}
                                        onChange={() => updateJobData('aiMatchingEnabled', !jobData.aiMatchingEnabled)}
                                        aria-describedby="ai-matching-hint"
                                    />
                                </div>
                                {jobData.aiMatchingEnabled && (
                                    <div className="mt-3 flex items-start gap-2 text-sm text-emerald-800">
                                        <Zap className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                                        <span>Job seekers with matching skills will be notified and prioritized.</span>
                                    </div>
                                )}
                            </div>

                            {/* Review Summary */}
                            <div className="pt-6 border-t border-gray-100">
                                <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2 mb-4">
                                    <CheckCircle className="w-5 h-5 text-primary-700" aria-hidden="true" />
                                    Review Your Job Posting
                                </h3>

                                <div className="space-y-4">
                                    <div className="p-4 bg-gray-50 rounded-xl">
                                        <h3 className="text-lg font-bold text-gray-900">{jobData.title || 'Untitled role'}</h3>
                                        <div className="flex flex-wrap gap-2 mt-2">
                                            {jobData.category && <span className="badge badge-info capitalize">{jobData.category}</span>}
                                            <span className="badge badge-success">{EMPLOYMENT_TYPES.find(t => t.value === jobData.type)?.label}</span>
                                            <span className="badge badge-neutral">{WORK_ARRANGEMENTS.find(a => a.value === jobData.workArrangement)?.label}</span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                                        <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                                            <MapPin className="w-5 h-5 shrink-0 text-gray-500" aria-hidden="true" />
                                            <span className="min-w-0 break-words text-gray-700">
                                                {jobData.workArrangement === 'remote'
                                                    ? 'Remote'
                                                    : jobData.workCity && jobData.workProvince
                                                        ? `${jobData.workCity}, ${jobData.workProvince}`
                                                        : (jobData.workCity || jobData.workProvince || '—')
                                                }
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                                            <span className="w-5 h-5 flex items-center justify-center text-sm font-bold text-gray-500" aria-hidden="true">₱</span>
                                            <span className="text-gray-700">
                                                ₱{Number(jobData.salaryMin || 0).toLocaleString()} - ₱{Number(jobData.salaryMax || 0).toLocaleString()}/mo
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                                            <Clock className="w-5 h-5 text-gray-500" aria-hidden="true" />
                                            <span className="text-gray-700">{EXPERIENCE_LEVELS.find(e => e.value === jobData.experienceLevel)?.label}</span>
                                        </div>
                                        <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                                            <Users className="w-5 h-5 text-gray-500" aria-hidden="true" />
                                            <span className="text-gray-700">{jobData.vacancies} Vacancy(ies)</span>
                                        </div>
                                    </div>

                                    {jobData.jobSummary && (
                                        <div>
                                            <h4 className="font-semibold text-gray-700 mb-2">Summary</h4>
                                            <p className="text-gray-600 whitespace-pre-wrap text-sm">{jobData.jobSummary}</p>
                                        </div>
                                    )}

                                    {jobData.keyResponsibilities && (
                                        <div>
                                            <h4 className="font-semibold text-gray-700 mb-2">Key Responsibilities</h4>
                                            <p className="text-gray-600 whitespace-pre-wrap text-sm">{jobData.keyResponsibilities}</p>
                                        </div>
                                    )}

                                    {jobData.requiredSkills.length > 0 && (
                                        <div>
                                            <h4 className="font-semibold text-gray-700 mb-2">Required Skills</h4>
                                            <div className="flex flex-wrap gap-2">
                                                {jobData.requiredSkills.map(skill => (
                                                    <span key={skill} className="px-3 py-1 bg-primary-50 text-primary-800 ring-1 ring-inset ring-primary-200 rounded-full text-sm font-medium">
                                                        {skill}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {jobData.requiredLanguages.length > 0 && (
                                        <div>
                                            <h4 className="font-semibold text-gray-700 mb-2">Required Languages</h4>
                                            <div className="flex flex-wrap gap-2">
                                                {jobData.requiredLanguages.map(lang => (
                                                    <span key={lang} className="px-3 py-1 bg-gray-100 text-gray-700 rounded-full text-sm">
                                                        {lang}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                                        <div className="p-3 bg-gray-50 rounded-lg">
                                            <p className="text-xs text-gray-600 uppercase tracking-wide">Accepts PWD</p>
                                            <p className="text-gray-700 font-medium">
                                                {jobData.acceptsPwd
                                                    ? `Yes (${jobData.pwdDisabilities.join(', ') || '—'})`
                                                    : 'No'}
                                            </p>
                                        </div>
                                        <div className="p-3 bg-gray-50 rounded-lg">
                                            <p className="text-xs text-gray-600 uppercase tracking-wide">Accepts Returning OFWs</p>
                                            <p className="text-gray-700 font-medium">{jobData.acceptsOfw ? 'Yes' : 'No'}</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Navigation Buttons */}
                    <div className="flex justify-between gap-3 mt-6 sm:mt-8 pt-6 border-t border-gray-100">
                        {currentStep > 1 ? (
                            <button
                                type="button"
                                onClick={handlePrevStep}
                                className="btn-secondary shrink-0"
                            >
                                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
                                Back
                            </button>
                        ) : (
                            <div />
                        )}

                        {currentStep < 5 ? (
                            <button
                                type="button"
                                onClick={handleNextStep}
                                className="btn-primary min-w-0"
                            >
                                Continue
                                <ChevronRight className="w-5 h-5" aria-hidden="true" />
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={publishJob}
                                disabled={loading}
                                aria-busy={loading}
                                className="btn-primary min-w-0"
                            >
                                {loading ? (
                                    <>
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                        {isEditMode ? 'Saving...' : 'Publishing...'}
                                    </>
                                ) : (
                                    <>
                                        <CheckCircle className="w-5 h-5" />
                                        {isEditMode ? 'Save Changes' : 'Publish Job'}
                                    </>
                                )}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    )
}

export default PostJobWizard
