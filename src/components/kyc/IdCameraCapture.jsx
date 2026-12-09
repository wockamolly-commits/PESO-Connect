import { useEffect, useState } from 'react'
import { Camera, Check, Loader2, RotateCcw } from 'lucide-react'
import { captureVideoFrame, useCameraStream } from '../../hooks/useCameraStream'

/**
 * In-app camera for a document photo (ID front/back, business document).
 * Prefers the rear camera; the captured image is never mirrored, so the text
 * stays readable. `shape` picks the framing guide: an ID card or an A4 page.
 */
const IdCameraCapture = ({ label, shape = 'card', onUse, onUnavailable }) => {
    const { videoRef, status, userFacing, start, stop } = useCameraStream({ facingMode: 'environment' })
    const [shot, setShot] = useState(null) // { blob, url }

    useEffect(() => {
        if (status === 'unavailable') onUnavailable?.()
    }, [status, onUnavailable])

    useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])

    const capture = async () => {
        const blob = await captureVideoFrame(videoRef.current)
        if (!blob) return
        stop()
        setShot({ blob, url: URL.createObjectURL(blob) })
    }

    const retake = () => {
        setShot(null)
        start()
    }

    if (status === 'unavailable') return null

    const guide = shape === 'document'
        ? 'h-[90%] aspect-[1/1.414]'
        : 'w-[85%] aspect-[1.586/1]'
    return (
        <div className="space-y-3">
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-gray-900">
                {!shot && status === 'starting' && (
                    <div className="absolute inset-0 flex items-center justify-center text-white">
                        <Loader2 className="h-8 w-8 animate-spin" aria-label="Starting camera" />
                    </div>
                )}
                {!shot && status === 'live' && (
                    <>
                        <video
                            ref={videoRef}
                            autoPlay
                            playsInline
                            muted
                            className={`h-full w-full object-contain ${userFacing ? '-scale-x-100' : ''}`}
                        />
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
                            <div
                                data-testid="id-frame-guide"
                                className={`${guide} rounded-xl border-2 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]`}
                            />
                        </div>
                    </>
                )}
                {shot && (
                    <img src={shot.url} alt={`${label} photo`} className="h-full w-full object-contain" />
                )}
            </div>
            {!shot && status === 'live' && (
                <p className="text-xs text-gray-500">Fit the {shape === 'document' ? 'page' : 'card'} inside the frame, in good light, with no glare.</p>
            )}
            <div className="flex flex-wrap gap-2">
                {!shot && status === 'live' && (
                    <button type="button" onClick={capture} className="btn-primary flex items-center gap-2">
                        <Camera className="h-5 w-5" /> Take photo
                    </button>
                )}
                {shot && (
                    <>
                        <button type="button" onClick={retake} className="btn-secondary flex items-center gap-2">
                            <RotateCcw className="h-5 w-5" /> Retake
                        </button>
                        <button type="button" onClick={() => onUse(shot.blob)} className="btn-primary flex items-center gap-2">
                            <Check className="h-5 w-5" /> Use photo
                        </button>
                    </>
                )}
            </div>
        </div>
    )
}

export default IdCameraCapture
