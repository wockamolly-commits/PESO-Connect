import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, RotateCcw, Loader2 } from 'lucide-react'

const MAX_DIM = 1600
const QUALITY = 0.85
const GUIDANCE = 'Allow camera access, or open this page on your phone to continue.'

/**
 * Live selfie capture. Deliberately has no file input: the selfie must come
 * from the camera in this session.
 */
const CameraCapture = ({ pose, onCapture }) => {
    const videoRef = useRef(null)
    const streamRef = useRef(null)
    const [status, setStatus] = useState('starting') // starting | live | captured | unavailable
    const [previewUrl, setPreviewUrl] = useState(null)

    const stopStream = useCallback(() => {
        streamRef.current?.getTracks().forEach(t => t.stop())
        streamRef.current = null
    }, [])

    // Each start owns the stream it gets. A start that was cancelled while
    // waiting for the camera (unmount, or React StrictMode's double mount in
    // development) stops only its own stream and never touches the live one;
    // stopping streamRef there used to leave the preview black.
    const startStream = useCallback(async (isCancelled = () => false) => {
        setStatus('starting')
        if (!navigator.mediaDevices?.getUserMedia) {
            setStatus('unavailable')
            return
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } })
            if (isCancelled()) {
                stream.getTracks().forEach(t => t.stop())
                return
            }
            stopStream()
            streamRef.current = stream
            if (videoRef.current) videoRef.current.srcObject = stream
            setStatus('live')
        } catch {
            if (!isCancelled()) setStatus('unavailable')
        }
    }, [stopStream])

    useEffect(() => {
        let cancelled = false
        startStream(() => cancelled)
        return () => {
            cancelled = true
            stopStream()
        }
    }, [startStream, stopStream])

    // Attach the stream once the <video> exists.
    useEffect(() => {
        if (status === 'live' && videoRef.current && streamRef.current
            && videoRef.current.srcObject !== streamRef.current) {
            videoRef.current.srcObject = streamRef.current
        }
    }, [status])

    // Release the preview object URL when replaced or on unmount.
    useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

    const capture = () => {
        const video = videoRef.current
        if (!video) return
        const vw = video.videoWidth || 640
        const vh = video.videoHeight || 480
        const scale = Math.min(1, MAX_DIM / Math.max(vw, vh))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(vw * scale)
        canvas.height = Math.round(vh * scale)
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        canvas.toBlob((blob) => {
            if (!blob) return
            stopStream()
            setPreviewUrl(URL.createObjectURL(blob))
            setStatus('captured')
            onCapture(blob)
        }, 'image/jpeg', QUALITY)
    }

    const retake = () => {
        setPreviewUrl(null)
        startStream()
    }

    if (status === 'unavailable') {
        return (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800" role="alert">
                {GUIDANCE}
            </div>
        )
    }

    return (
        <div className="space-y-3">
            {pose && <p className="rounded-xl bg-primary-50 p-3 text-sm font-medium text-primary-800">{pose}</p>}
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-gray-900">
                {status === 'starting' && (
                    <div className="absolute inset-0 flex items-center justify-center text-white">
                        <Loader2 className="h-8 w-8 animate-spin" aria-label="Starting camera" />
                    </div>
                )}
                {status === 'live' && (
                    <video ref={videoRef} autoPlay playsInline muted className="h-full w-full -scale-x-100 object-cover" />
                )}
                {status === 'captured' && previewUrl && (
                    <img src={previewUrl} alt="Your captured selfie" className="h-full w-full -scale-x-100 object-cover" />
                )}
            </div>
            {status === 'live' && (
                <button type="button" onClick={capture} className="btn-primary flex items-center gap-2">
                    <Camera className="h-5 w-5" /> Take photo
                </button>
            )}
            {status === 'captured' && (
                <button type="button" onClick={retake} className="btn-secondary flex items-center gap-2">
                    <RotateCcw className="h-5 w-5" /> Retake
                </button>
            )}
        </div>
    )
}

export default CameraCapture
