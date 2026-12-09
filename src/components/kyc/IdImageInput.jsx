import { useEffect, useRef, useState } from 'react'
import { Upload, Loader2, FileText } from 'lucide-react'
import { resizeImageToJpeg } from '../../utils/fileUtils'

const MAX_BYTES = 8 * 1024 * 1024

/**
 * Picks one document image (or, with allowPdf, a PDF). Images are downscaled to
 * <=1600px JPEG (which also strips EXIF/GPS) before being handed to onChange.
 */
const IdImageInput = ({ label, onChange, allowPdf = false }) => {
    const inputRef = useRef(null)
    const [previewUrl, setPreviewUrl] = useState(null)
    const [fileName, setFileName] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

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
            setPreviewUrl(isPdf ? null : URL.createObjectURL(blob))
            onChange(blob)
        } catch (err) {
            setError(err.message || 'Could not process that file.')
        } finally {
            setBusy(false)
        }
    }

    return (
        <div>
            <span className="label">{label}</span>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 p-6 text-center hover:border-primary-400">
                {busy ? (
                    <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
                ) : previewUrl ? (
                    <img src={previewUrl} alt={`${label} preview`} className="max-h-48 rounded-lg" />
                ) : fileName ? (
                    <FileText className="h-8 w-8 text-primary-600" />
                ) : (
                    <Upload className="h-8 w-8 text-gray-400" />
                )}
                <span className="mt-2 text-sm text-gray-600">
                    {fileName || (allowPdf ? 'Choose a JPEG, PNG or PDF (max 8 MB)' : 'Choose a JPEG or PNG (max 8 MB)')}
                </span>
                <input
                    ref={inputRef}
                    type="file"
                    accept={accept}
                    aria-label={label}
                    className="sr-only"
                    onChange={handleFile}
                />
            </label>
            {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
        </div>
    )
}

export default IdImageInput
