import { useRef, useState } from 'react'
import { AlertCircle, ImagePlus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '../../config/supabase'
import JobFairBanner from '../jobFairs/JobFairBanner'
import { createEvent, updateEvent } from '../../services/jobFairService'
import Modal from '../common/Modal'

const BANNER_BUCKET = 'job-fair-banners'
const BANNER_ACCEPT = 'image/png,image/jpeg,image/webp'
const MAX_BANNER_SIZE = 5 * 1024 * 1024

const EMPTY_FORM = {
    title: '',
    description: '',
    event_date: '',
    end_date: '',
    registration_deadline: '',
    location: '',
    companies: '',
    google_form_url: '',
    banner_url: '',
    is_registration_open: true,
    is_highlighted: false,
}

function toFormValues(event) {
    if (!event) return EMPTY_FORM
    const toDatetimeLocal = (iso) => {
        if (!iso) return ''
        return iso.slice(0, 16)
    }
    return {
        title: event.title || '',
        description: event.description || '',
        event_date: toDatetimeLocal(event.event_date),
        end_date: toDatetimeLocal(event.end_date),
        registration_deadline: toDatetimeLocal(event.registration_deadline),
        location: event.location || '',
        companies: (event.companies || []).join(', '),
        google_form_url: event.google_form_url || '',
        banner_url: event.banner_url || '',
        is_registration_open: event.is_registration_open ?? true,
        is_highlighted: event.is_highlighted ?? false,
    }
}

function isTemporaryFacebookCdnUrl(url) {
    if (!url) return false
    try {
        const { hostname } = new URL(url)
        return hostname.includes('fbcdn.net') || hostname.startsWith('scontent.')
    } catch {
        return false
    }
}

function sanitizeFileName(name) {
    const extension = name.split('.').pop()?.toLowerCase() || 'jpg'
    const baseName = name
        .replace(/\.[^/.]+$/, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'banner'

    return `${baseName}.${extension}`
}

function validateBannerFile(file) {
    if (!file.type || !BANNER_ACCEPT.split(',').includes(file.type)) {
        return 'Upload a PNG, JPG, or WebP image.'
    }

    if (file.size > MAX_BANNER_SIZE) {
        return 'Banner image must be 5MB or smaller.'
    }

    return ''
}

function toUploadMessage(error) {
    const message = error?.message || 'Failed to upload banner.'
    const lowerMessage = message.toLowerCase()

    if (lowerMessage.includes('bucket')) {
        return 'Job fair banner storage is not configured yet. Apply the job-fair-banners bucket SQL first.'
    }

    if (lowerMessage.includes('row-level security') || lowerMessage.includes('policy')) {
        return 'Banner upload is blocked by storage permissions. Check the job-fair-banners bucket policies.'
    }

    return message
}

export function JobFairFormModal({ event, onClose, onSaved }) {
    const isEdit = Boolean(event)
    const [form, setForm] = useState(toFormValues(event))
    const [saving, setSaving] = useState(false)
    const [uploadingBanner, setUploadingBanner] = useState(false)
    const [bannerError, setBannerError] = useState('')
    const fileInputRef = useRef(null)

    const set = (field, value) => setForm(f => ({ ...f, [field]: value }))

    const handleBannerUpload = async (e) => {
        const file = e.target.files?.[0]
        if (!file) return

        const validationError = validateBannerFile(file)
        if (validationError) {
            setBannerError(validationError)
            if (fileInputRef.current) fileInputRef.current.value = ''
            return
        }

        setBannerError('')
        setUploadingBanner(true)

        try {
            const eventSegment = event?.id || 'drafts'
            const fileName = sanitizeFileName(file.name)
            const storagePath = `${eventSegment}/${Date.now()}-${fileName}`
            const { error: uploadError } = await supabase.storage
                .from(BANNER_BUCKET)
                .upload(storagePath, file, {
                    cacheControl: '31536000',
                    upsert: false,
                    contentType: file.type,
                })

            if (uploadError) throw uploadError

            const { data } = supabase.storage
                .from(BANNER_BUCKET)
                .getPublicUrl(storagePath)

            set('banner_url', data.publicUrl)
            toast.success('Banner uploaded.')
        } catch (uploadError) {
            setBannerError(toUploadMessage(uploadError))
        } finally {
            setUploadingBanner(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    const handleSubmit = async (e) => {
        e.preventDefault()
        if (!form.title.trim()) {
            toast.error('Title is required.')
            return
        }
        if (!form.event_date) {
            toast.error('Event date is required.')
            return
        }
        setSaving(true)
        try {
            const payload = {
                title: form.title.trim(),
                description: form.description.trim() || null,
                event_date: form.event_date ? new Date(form.event_date).toISOString() : null,
                end_date: form.end_date ? new Date(form.end_date).toISOString() : null,
                registration_deadline: form.registration_deadline ? new Date(form.registration_deadline).toISOString() : null,
                location: form.location.trim() || null,
                companies: form.companies
                    ? form.companies.split(',').map(s => s.trim()).filter(Boolean)
                    : [],
                google_form_url: form.google_form_url.trim() || null,
                banner_url: form.banner_url.trim() || null,
                is_registration_open: form.is_registration_open,
                is_highlighted: form.is_highlighted,
            }

            const saved = isEdit
                ? await updateEvent(event.id, payload)
                : await createEvent(payload)

            toast.success(isEdit ? 'Event updated.' : 'Event created.')
            onSaved(saved)
        } catch (err) {
            console.error(err)
            toast.error('Failed to save event.')
        } finally {
            setSaving(false)
        }
    }

    const busy = saving || uploadingBanner

    return (
        <Modal
            open
            onClose={onClose}
            title={isEdit ? 'Edit Job Fair Event' : 'New Job Fair Event'}
            size="xl"
            dismissible={!busy}
            closeOnBackdrop={false}
            footer={
                <>
                    <button
                        type="button"
                        onClick={onClose}
                        className="btn-secondary"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        form="job-fair-form"
                        disabled={saving}
                        aria-busy={saving}
                        className="btn-primary"
                    >
                        {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                        {isEdit ? 'Save Changes' : 'Create Event'}
                    </button>
                </>
            }
        >
            <form id="job-fair-form" onSubmit={handleSubmit} className="space-y-5">
                {/* Title */}
                <div>
                    <label htmlFor="job-fair-title" className="label">
                        Title <span className="text-danger-600" aria-hidden="true">*</span>
                    </label>
                    <input
                        id="job-fair-title"
                        type="text"
                        value={form.title}
                        onChange={e => set('title', e.target.value)}
                        className="input-field"
                        placeholder="e.g. Mega Job Fair 2026"
                        aria-required="true"
                    />
                </div>

                {/* Description */}
                <div>
                    <label htmlFor="job-fair-description" className="label">Description</label>
                    <textarea
                        id="job-fair-description"
                        value={form.description}
                        onChange={e => set('description', e.target.value)}
                        rows={4}
                        className="textarea"
                        placeholder="Describe the event..."
                    />
                </div>

                {/* Dates */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label htmlFor="job-fair-event-date" className="label">
                            Event Date <span className="text-danger-600" aria-hidden="true">*</span>
                        </label>
                        <input
                            id="job-fair-event-date"
                            type="datetime-local"
                            value={form.event_date}
                            onChange={e => set('event_date', e.target.value)}
                            className="input-field"
                            aria-required="true"
                        />
                    </div>
                    <div>
                        <label htmlFor="job-fair-end-date" className="label">End Date</label>
                        <input
                            id="job-fair-end-date"
                            type="datetime-local"
                            value={form.end_date}
                            onChange={e => set('end_date', e.target.value)}
                            className="input-field"
                        />
                    </div>
                </div>

                {/* Registration deadline + location */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label htmlFor="job-fair-deadline" className="label">Registration Deadline</label>
                        <input
                            id="job-fair-deadline"
                            type="datetime-local"
                            value={form.registration_deadline}
                            onChange={e => set('registration_deadline', e.target.value)}
                            className="input-field"
                        />
                    </div>
                    <div>
                        <label htmlFor="job-fair-location" className="label">Location</label>
                        <input
                            id="job-fair-location"
                            type="text"
                            value={form.location}
                            onChange={e => set('location', e.target.value)}
                            className="input-field"
                            placeholder="e.g. San Carlos City Coliseum"
                        />
                    </div>
                </div>

                {/* Companies */}
                <div>
                    <label htmlFor="job-fair-companies" className="label">
                        Participating Companies
                    </label>
                    <input
                        id="job-fair-companies"
                        type="text"
                        value={form.companies}
                        onChange={e => set('companies', e.target.value)}
                        className="input-field"
                        placeholder="ACME Corp, TechCo, GreenBuild (comma-separated)"
                    />
                </div>

                {/* Google Form URL */}
                <div>
                    <label htmlFor="job-fair-form-url" className="label">Google Form URL</label>
                    <input
                        id="job-fair-form-url"
                        type="url"
                        value={form.google_form_url}
                        onChange={e => set('google_form_url', e.target.value)}
                        className="input-field"
                        placeholder="https://forms.google.com/..."
                    />
                </div>

                {/* Banner image */}
                <div>
                    <p className="label">Banner Image</p>
                    <div className="mb-3 overflow-hidden rounded-xl border border-gray-200">
                        <JobFairBanner src={form.banner_url} title={form.title || 'Job fair'} />
                    </div>
                    {bannerError && (
                        <p id="job-fair-banner-error" className="field-error mb-3" role="alert">
                            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                            <span>{bannerError}</span>
                        </p>
                    )}
                    {isTemporaryFacebookCdnUrl(form.banner_url) && (
                        <div className="alert-warning mb-3">
                            <AlertCircle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                            <span>Facebook image links expire. Upload the image file here or use a permanent image URL.</span>
                        </div>
                    )}
                    <input
                        ref={fileInputRef}
                        id="job-fair-banner-upload"
                        type="file"
                        accept={BANNER_ACCEPT}
                        onChange={handleBannerUpload}
                        className="peer sr-only"
                        disabled={uploadingBanner || saving}
                        aria-describedby={bannerError ? 'job-fair-banner-error' : undefined}
                    />
                    <label
                        htmlFor="job-fair-banner-upload"
                        className={`mb-4 flex min-h-[2.75rem] cursor-pointer items-center justify-center gap-2 rounded-control border border-dashed border-gray-300 bg-white px-3 py-3 text-sm font-medium text-gray-700 transition-colors duration-150 hover:border-primary-400 hover:bg-primary-50 hover:text-primary-800 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-500 ${
                            uploadingBanner || saving ? 'pointer-events-none opacity-60' : ''
                        }`}
                    >
                        {uploadingBanner ? (
                            <Loader2 className="h-4 w-4 animate-spin text-primary-700" aria-hidden="true" />
                        ) : (
                            <ImagePlus className="h-4 w-4 text-gray-500" aria-hidden="true" />
                        )}
                        {uploadingBanner ? 'Uploading banner...' : 'Upload PNG, JPG, or WebP'}
                    </label>
                    <label htmlFor="job-fair-banner-url" className="label">Banner Image URL</label>
                    <input
                        id="job-fair-banner-url"
                        type="url"
                        value={form.banner_url}
                        onChange={e => {
                            setBannerError('')
                            set('banner_url', e.target.value)
                        }}
                        className="input-field"
                        placeholder="https://..."
                        aria-describedby="job-fair-banner-url-hint"
                    />
                    <p id="job-fair-banner-url-hint" className="field-hint">
                        Use the uploader for event photos. The URL field is only for permanent public image links.
                    </p>
                </div>

                {/* Toggles */}
                <div className="flex flex-col sm:flex-row sm:gap-8">
                    <label className="choice items-center">
                        <input
                            type="checkbox"
                            role="switch"
                            className="switch"
                            checked={form.is_registration_open}
                            onChange={e => set('is_registration_open', e.target.checked)}
                        />
                        <span>Registration Open</span>
                    </label>
                    <label className="choice items-center">
                        <input
                            type="checkbox"
                            role="switch"
                            className="switch"
                            checked={form.is_highlighted}
                            onChange={e => set('is_highlighted', e.target.checked)}
                        />
                        <span>Featured / Highlighted</span>
                    </label>
                </div>
            </form>
        </Modal>
    )
}

export default JobFairFormModal
