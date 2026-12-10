import { useEffect, useId, useRef, useState } from 'react'
import { Upload, Loader2, FileText, Camera, AlertCircle } from 'lucide-react'
import { resizeImageToJpeg } from '../../utils/fileUtils'
import IdCameraCapture from './IdCameraCapture'

const MAX_BYTES = 8 * 1024 * 1024
const CAMERA_UNAVAILABLE = 'The camera is not available. Allow camera access, or upload a photo instead.'

/**
 * Picks one document image (or, with allowPdf, a PDF), from a file or the
 * in-app camera. Uploaded images are downscaled to <=1600px JPEG (which also
 * strips EXIF/GPS) before being handed to onChange; camera photos are captured
 * at that size. `value` shows an already chosen file (e.g. kept for a retry)
 * that the user can replace.
 */
const IdImageInput = ({ label, onChange, allowPdf = false, value = null }) => {
    const inputRef = useRef(null)
    const [chosen, setChosen] = useState(value) // the blob handed to onChange (or kept)
    const [previewUrl, setPreviewUrl] = useState(null)
    const [fileName, setFileName] = useState(() =>
        value?.type === 'application/pdf' ? 'Previously chosen document' : '')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [cameraOpen, setCameraOpen] = useState(false)
    const errorId = useId()

    // One object URL per chosen image, revoked when replaced or on unmount.
    useEffect(() => {
        if (!chosen || chosen.type === 'application/pdf') {
            setPreviewUrl(null)
            return undefined
        }
        const url = URL.createObjectURL(chosen)
        setPreviewUrl(url)
        return () => URL.revokeObjectURL(url)
    }, [chosen])

    const accept = allowPdf ? 'image/jpeg,image/png,application/pdf' : 'image/jpeg,image/png'

    const handleFile = async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        setError('')
        const isPdf = file.type === 'application/pdf'
        const isImage = file.type === 'image/jpeg' || file.type === 'image/png'
        if (!isImage && !(allowPdf && isPdf)) {
            setError(allowPdf ? 'Please choose a JPEG, PNG or PDF file.' : 'Please choose a JPEG or PNG image.')
            return
        }
        if (file.size > MAX_BYTES) {
            setError('That file is larger than 8 MB. Please choose a smaller one.')
            return
        }
        setBusy(true)
        try {
            const blob = isPdf ? file : await resizeImageToJpeg(file, { maxDim: 1600, quality: 0.85 })
            if (blob.size > MAX_BYTES) {
                setError('That file is larger than 8 MB. Please choose a smaller one.')
                return
            }
            setFileName(file.name)
            setChosen(blob)
            onChange(blob)
        } catch (err) {
            setError(err.message || 'Could not process that file.')
        } finally {
            setBusy(false)
        }
    }

    const acceptPhoto = (blob) => {
        setError('')
        setFileName('')
        setChosen(blob)
        setCameraOpen(false)
        onChange(blob)
    }

    const openCamera = () => {
        setError('')
        setCameraOpen(true)
    }

    // Unmounting the camera view releases the camera.
    const cameraUnavailable = () => {
        setCameraOpen(false)
        setError(CAMERA_UNAVAILABLE)
    }

    if (cameraOpen) {
        return (
            <div>
                <span className="label">{label}</span>
                <IdCameraCapture
                    label={label}
                    shape={allowPdf ? 'document' : 'card'}
                    onUse={acceptPhoto}
                    onUnavailable={cameraUnavailable}
                />
                <button
                    type="button"
                    onClick={() => setCameraOpen(false)}
                    className="btn-ghost mt-3 -ml-1"
                >
                    <Upload className="h-4 w-4" aria-hidden="true" /> Upload a file instead
                </button>
            </div>
        )
    }

    return (
        <div>
            <span className="label">{label}</span>
            <label className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed bg-white p-4 text-center transition-colors duration-150 hover:border-primary-500 hover:bg-primary-50/40 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary-500 sm:p-6 ${error ? 'border-danger-500' : 'border-gray-300'}`}>
                {busy ? (
                    <Loader2 className="h-8 w-8 animate-spin text-primary-700" aria-hidden="true" />
                ) : previewUrl ? (
                    <img src={previewUrl} alt={`${label} preview`} className="max-h-48 max-w-full rounded-lg" />
                ) : fileName ? (
                    <FileText className="h-8 w-8 text-primary-700" aria-hidden="true" />
                ) : (
                    <Upload className="h-8 w-8 text-gray-500" aria-hidden="true" />
                )}
                <span className="mt-2 text-sm text-gray-600">
                    {fileName || (previewUrl ? 'Tap to upload a different file' : (allowPdf
                        ? 'Upload file: JPEG, PNG or PDF (max 8 MB)'
                        : 'Upload file: JPEG or PNG (max 8 MB)'))}
                </span>
                <input
                    ref={inputRef}
                    type="file"
                    accept={accept}
                    aria-label={label}
                    aria-invalid={error ? 'true' : undefined}
                    aria-describedby={error ? errorId : undefined}
                    className="sr-only"
                    onChange={handleFile}
                />
            </label>
            <button type="button" onClick={openCamera} className="btn-secondary mt-3 w-full sm:w-auto">
                <Camera className="h-5 w-5" aria-hidden="true" /> Take photo
            </button>
            {error && (
                <p id={errorId} className="field-error" role="alert">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                </p>
            )}
        </div>
    )
}

export default IdImageInput
