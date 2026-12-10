import { useCallback, useEffect, useRef, useState } from 'react'

export const CAPTURE_MAX_DIM = 1600
export const CAPTURE_QUALITY = 0.85

// Front camera for the selfie. ID photos prefer the rear camera at a high
// resolution and fall back to any camera (desktops usually have one webcam).
const CONSTRAINTS = {
    user: [{ video: { facingMode: 'user' } }],
    environment: [
        { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } },
        { video: true },
    ],
}

// The user said no (or the page is not a secure context): asking again with
// other constraints would only prompt again or fail the same way.
const isPermissionError = (err) => err?.name === 'NotAllowedError' || err?.name === 'SecurityError'

const stopTracks = (stream) => stream?.getTracks().forEach(t => t.stop())

/**
 * Owns one camera stream for a <video>.
 *
 * Every start gets a generation number; stop() and each new start bump it. A
 * start that resolves after it was superseded (unmount, stop(), React
 * StrictMode's double mount in development) stops only the stream it got and
 * never touches the live one: stopping the shared stream there used to leave
 * the preview black.
 *
 * status: starting | live | unavailable. `userFacing` says whether the live
 * camera faces the user (mirror its preview, never the captured image).
 */
export function useCameraStream({ facingMode = 'user' } = {}) {
    const videoRef = useRef(null)
    const streamRef = useRef(null)
    const generationRef = useRef(0)
    const [status, setStatus] = useState('starting')
    const [userFacing, setUserFacing] = useState(facingMode === 'user')

    const stop = useCallback(() => {
        generationRef.current += 1
        stopTracks(streamRef.current)
        streamRef.current = null
    }, [])

    const start = useCallback(async () => {
        const generation = ++generationRef.current
        const superseded = () => generation !== generationRef.current
        setStatus('starting')
        if (!navigator.mediaDevices?.getUserMedia) {
            setStatus('unavailable')
            return
        }
        let stream = null
        for (const constraints of CONSTRAINTS[facingMode] ?? CONSTRAINTS.user) {
            try {
                stream = await navigator.mediaDevices.getUserMedia(constraints)
                break
            } catch (err) {
                if (superseded() || isPermissionError(err)) break
            }
        }
        if (superseded()) {
            stopTracks(stream)
            return
        }
        if (!stream) {
            setStatus('unavailable')
            return
        }
        stopTracks(streamRef.current)
        streamRef.current = stream
        const settings = stream.getVideoTracks?.()[0]?.getSettings?.() ?? {}
        setUserFacing(settings.facingMode ? settings.facingMode === 'user' : facingMode === 'user')
        if (videoRef.current) videoRef.current.srcObject = stream
        setStatus('live')
    }, [facingMode])

    useEffect(() => {
        start()
        return stop
    }, [start, stop])

    // Attach the stream once the <video> exists.
    useEffect(() => {
        if (status === 'live' && videoRef.current && streamRef.current
            && videoRef.current.srcObject !== streamRef.current) {
            videoRef.current.srcObject = streamRef.current
        }
    }, [status])

    return { videoRef, status, userFacing, start, stop }
}

/**
 * Draws the current video frame (never mirrored) into a JPEG whose long side
 * is at most maxDim. Resolves null when nothing could be captured.
 */
export function captureVideoFrame(video, { maxDim = CAPTURE_MAX_DIM, quality = CAPTURE_QUALITY } = {}) {
    return new Promise((resolve) => {
        if (!video) return resolve(null)
        const vw = video.videoWidth || 640
        const vh = video.videoHeight || 480
        const scale = Math.min(1, maxDim / Math.max(vw, vh))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(vw * scale)
        canvas.height = Math.round(vh * scale)
        const ctx = canvas.getContext('2d')
        if (!ctx) return resolve(null)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        canvas.toBlob((blob) => resolve(blob || null), 'image/jpeg', quality)
    })
}
