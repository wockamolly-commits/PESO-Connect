import { useEffect, useState } from 'react'
import { Camera, RotateCcw, Loader2 } from 'lucide-react'
import { captureVideoFrame, useCameraStream } from '../../hooks/useCameraStream'

const GUIDANCE = 'Allow camera access, or open this page on your phone to continue.'

/**
 * Live selfie capture. Deliberately has no file input: the selfie must come
 * from the camera in this session.
 */
const CameraCapture = ({ pose, onCapture }) => {
    const { videoRef, status, start, stop } = useCameraStream({ facingMode: 'user' })
    const [previewUrl, setPreviewUrl] = useState(null)

    // Release the preview object URL when replaced or on unmount.
    useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

    const capture = async () => {
        const blob = await captureVideoFrame(videoRef.current)
        if (!blob) return
        stop()
        setPreviewUrl(URL.createObjectURL(blob))
        onCapture(blob)
    }

    const retake = () => {
        setPreviewUrl(null)
        start()
    }

    if (status === 'unavailable') {
        return (
            <div className="alert-warning" role="alert">
                {GUIDANCE}
            </div>
        )
    }

    const captured = !!previewUrl
    return (
        <div className="space-y-3">
            {pose && <p className="alert-info font-medium">{pose}</p>}
            <div className="relative mx-auto aspect-[4/3] w-full max-h-[60dvh] max-w-[80dvh] overflow-hidden rounded-xl bg-gray-900">
                {!captured && status === 'starting' && (
                    <div className="absolute inset-0 flex items-center justify-center text-white">
                        <Loader2 className="h-8 w-8 animate-spin" aria-label="Starting camera" />
                    </div>
                )}
                {!captured && status === 'live' && (
                    <video ref={videoRef} autoPlay playsInline muted className="h-full w-full -scale-x-100 object-cover" />
                )}
                {captured && (
                    <img src={previewUrl} alt="Your captured selfie" className="h-full w-full -scale-x-100 object-cover" />
                )}
            </div>
            {!captured && status === 'live' && (
                <button type="button" onClick={capture} className="btn-primary w-full sm:w-auto">
                    <Camera className="h-5 w-5" aria-hidden="true" /> Take photo
                </button>
            )}
            {captured && (
                <button type="button" onClick={retake} className="btn-secondary w-full sm:w-auto">
                    <RotateCcw className="h-5 w-5" aria-hidden="true" /> Retake
                </button>
            )}
        </div>
    )
}

export default CameraCapture
