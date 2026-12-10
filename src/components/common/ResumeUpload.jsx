import { useEffect, useState, useRef } from 'react'
import { supabase } from '../../config/supabase'
import { Upload, FileText, X, Loader2, AlertCircle } from 'lucide-react'
import { getResumeSignedUrl, normalizeResumePath, RESUME_BUCKET } from '../../utils/resumeUtils'

const MAX_SIZE = 5 * 1024 * 1024 // 5MB

/**
 * Reusable resume upload component.
 *
 * Props:
 *   userId       — current user's UUID (required)
 *   storagePath  — path within resumes bucket, e.g. "{userId}/resume.pdf" (required)
 *   currentUrl   — existing resume URL to display (optional)
 *   onUploaded   — callback(publicUrl) after successful upload (required)
 *   onRemoved    — callback() after resume removed (optional)
 *   label        — display label (default: "Resume")
 *   optional     — show "(optional)" text (default: true)
 */
export default function ResumeUpload({
    userId,
    storagePath,
    currentUrl,
    existingUrl,
    onUploaded,
    onUploadComplete,
    onRemoved,
    label = 'Resume',
    optional = true,
}) {
    const [uploading, setUploading] = useState(false)
    const [error, setError] = useState('')
    const [fileName, setFileName] = useState('')
    const [displayUrl, setDisplayUrl] = useState('')
    const fileRef = useRef(null)
    const uploadCallback = onUploaded || onUploadComplete
    const storedResumePath = currentUrl || existingUrl

    useEffect(() => {
        let isCancelled = false
        const loadDisplayUrl = async () => {
            if (!storedResumePath) {
                setDisplayUrl('')
                return
            }

            try {
                const signedUrl = await getResumeSignedUrl(storedResumePath)
                if (!isCancelled) setDisplayUrl(signedUrl)
            } catch {
                if (!isCancelled) setDisplayUrl('')
            }
        }

        loadDisplayUrl()
        return () => { isCancelled = true }
    }, [storedResumePath])

    const validate = (file) => {
        if (!file) return 'No file selected'
        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
            return 'Only PDF files are accepted'
        }
        if (file.size > MAX_SIZE) {
            return `File too large. Maximum size is 5MB (yours: ${(file.size / 1024 / 1024).toFixed(1)}MB)`
        }
        return null
    }

    const handleUpload = async (e) => {
        const file = e.target.files?.[0]
        if (!file) return

        const validationError = validate(file)
        if (validationError) {
            setError(validationError)
            if (fileRef.current) fileRef.current.value = ''
            return
        }

        setError('')
        setUploading(true)
        setFileName(file.name)

        try {
            const { error: uploadError } = await supabase.storage
                .from(RESUME_BUCKET)
                .upload(storagePath, file, {
                    cacheControl: '3600',
                    upsert: true,
                })

            if (uploadError) throw uploadError

            if (typeof uploadCallback !== 'function') {
                throw new Error('No upload callback was provided.')
            }
            uploadCallback(storagePath)
        } catch (err) {
            setError(`Upload failed: ${err.message}`)
            setFileName('')
        } finally {
            setUploading(false)
            if (fileRef.current) fileRef.current.value = ''
        }
    }

    const handleRemove = async () => {
        setUploading(true)
        try {
            await supabase.storage.from(RESUME_BUCKET).remove([normalizeResumePath(storedResumePath || storagePath)])
            setFileName('')
            onRemoved?.()
        } catch (err) {
            setError(`Remove failed: ${err.message}`)
        } finally {
            setUploading(false)
        }
    }

    const displayName = fileName || (displayUrl ? 'resume.pdf' : '')

    const errorId = `resume-upload-error-${userId || 'self'}`

    return (
        <div>
            <span className="label">
                {label} {optional && <span className="label-optional">(optional)</span>}
            </span>

            {error && (
                <p id={errorId} className="field-error mt-0 mb-2" role="alert">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                    {error}
                </p>
            )}

            {displayUrl ? (
                <div className="flex items-center gap-2 sm:gap-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                    <FileText className="w-5 h-5 text-emerald-700 flex-shrink-0" aria-hidden="true" />
                    <a
                        href={displayUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-medium text-emerald-800 hover:underline underline-offset-2 rounded-sm truncate flex-1 min-w-0"
                    >
                        {displayName}
                    </a>
                    <div className="flex items-center gap-1 flex-shrink-0">
                        <label className="btn-ghost btn-sm cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary-500">
                            Replace
                            <input
                                type="file"
                                accept=".pdf,application/pdf"
                                onChange={handleUpload}
                                className="sr-only"
                                ref={fileRef}
                                disabled={uploading}
                                aria-label={`Replace ${label}`}
                                aria-describedby={error ? errorId : undefined}
                            />
                        </label>
                        {onRemoved && (
                            <button
                                type="button"
                                onClick={handleRemove}
                                disabled={uploading}
                                className="btn-icon-sm text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                                aria-label={`Remove ${label}`}
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>
                </div>
            ) : (
                <label className={`flex items-center gap-3 p-4 border-2 border-dashed rounded-xl transition-colors duration-150 has-[:focus-visible]:border-primary-500 has-[:focus-visible]:bg-primary-50/40 ${
                    uploading ? 'border-gray-300 bg-gray-50 cursor-progress' : 'border-gray-300 cursor-pointer hover:border-primary-400 hover:bg-primary-50/40'
                }`}>
                    {uploading ? (
                        <Loader2 className="w-5 h-5 shrink-0 text-primary-600 animate-spin" aria-hidden="true" />
                    ) : (
                        <Upload className="w-5 h-5 shrink-0 text-gray-500" aria-hidden="true" />
                    )}
                    <span className="min-w-0 text-sm text-gray-700" aria-live="polite">
                        {uploading ? 'Uploading...' : 'Click to upload PDF (max 5MB)'}
                    </span>
                    <input
                        type="file"
                        accept=".pdf,application/pdf"
                        onChange={handleUpload}
                        className="sr-only"
                        ref={fileRef}
                        disabled={uploading}
                        aria-label={`Upload ${label} (PDF, max 5MB)`}
                        aria-describedby={error ? errorId : undefined}
                    />
                </label>
            )}
        </div>
    )
}
