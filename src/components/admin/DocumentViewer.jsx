import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import {
    ZoomIn, ZoomOut, Download, X, Maximize2, FileText, Loader2, XCircle, RotateCcw,
} from 'lucide-react'

const MIN_ZOOM = 0.1
const MAX_ZOOM = 5
const STEP = 1.25
const PADDING = 32 // px kept free around a fitted image

const getDocumentPath = (src = '') => {
    if (!src) return ''
    const withoutQuery = src.split('?')[0] || ''
    return withoutQuery.toLowerCase()
}

const isImageDocument = (src = '') => {
    if (!src) return false
    if (src.startsWith('data:image')) return true
    const path = getDocumentPath(src)
    return ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg'].some((ext) => path.endsWith(ext))
}

const isPdfDocument = (src = '') => {
    if (!src) return false
    const normalized = src.toLowerCase()
    return normalized.includes('application/pdf') || getDocumentPath(src).endsWith('.pdf')
}

const clamp = (z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

/**
 * Full-screen document viewer. Rendered into document.body so no admin layout
 * (sidebar, header, transformed containers) can cover it. Images open fitted
 * to the screen; zooming changes the image's real size, so every part of a
 * zoomed image can be scrolled to.
 */
const DocumentViewer = ({ documentViewer, onClose }) => {
    const [zoom, setZoom] = useState(1)
    const [fitZoom, setFitZoom] = useState(1)
    const [natural, setNatural] = useState(null) // { w, h } once the image has loaded
    const [imageError, setImageError] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const stageRef = useRef(null)

    const src = documentViewer?.src
    const title = documentViewer?.title || 'Document'

    // New document: back to the loading state.
    useEffect(() => {
        setNatural(null)
        setImageError(false)
        setZoom(1)
        setFitZoom(1)
    }, [src])

    const computeFit = useCallback((size = natural) => {
        const stage = stageRef.current
        if (!stage || !size) return 1
        const w = Math.max(1, stage.clientWidth - PADDING * 2)
        const h = Math.max(1, stage.clientHeight - PADDING * 2)
        return Math.min(1, w / size.w, h / size.h)
    }, [natural])

    // Keep "fit" correct when the window is resized while fitted.
    useLayoutEffect(() => {
        if (!natural) return
        const onResize = () => {
            const next = computeFit()
            setZoom((z) => (Math.abs(z - fitZoom) < 0.001 ? next : z))
            setFitZoom(next)
        }
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
    }, [natural, fitZoom, computeFit])

    const handleLoad = (e) => {
        const size = { w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 }
        const fit = computeFit(size)
        setNatural(size)
        setFitZoom(fit)
        setZoom(fit)
    }

    const zoomBy = useCallback((factor) => setZoom((z) => clamp(z * factor)), [])
    const fit = useCallback(() => setZoom(fitZoom), [fitZoom])
    const actualSize = useCallback(() => setZoom(1), [])

    // Keyboard shortcuts + no background scrolling while open.
    useEffect(() => {
        if (!documentViewer) return
        const onKey = (e) => {
            if (e.key === 'Escape') onClose()
            else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(STEP) }
            else if (e.key === '-') { e.preventDefault(); zoomBy(1 / STEP) }
            else if (e.key === '0') { e.preventDefault(); fit() }
            else if (e.key === '1') { e.preventDefault(); actualSize() }
        }
        window.addEventListener('keydown', onKey)
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => {
            window.removeEventListener('keydown', onKey)
            document.body.style.overflow = previousOverflow
        }
    }, [documentViewer, onClose, zoomBy, fit, actualSize])

    const onWheel = (e) => {
        if (!(e.ctrlKey || e.metaKey)) return
        e.preventDefault()
        zoomBy(e.deltaY > 0 ? 1 / 1.1 : 1.1)
    }

    if (!documentViewer) return null

    const isImage = isImageDocument(src)
    const isPdf = !isImage && isPdfDocument(src)
    const loading = isImage && !natural && !imageError
    const btn = 'inline-flex items-center justify-center min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors disabled:opacity-40 disabled:hover:bg-white/10'

    const viewer = (
        <div
            className="fixed inset-0 z-[1000] flex flex-col bg-slate-950/95"
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            {/* Toolbar */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-white/10 px-3 py-2.5 sm:px-4 sm:py-3">
                <h3 className="min-w-[8rem] flex-1 truncate text-sm font-semibold text-white sm:text-base">{title}</h3>
                <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1 sm:gap-1.5">
                    {isImage && natural && (
                        <>
                            <button type="button" className={btn} onClick={() => zoomBy(1 / STEP)} disabled={zoom <= MIN_ZOOM} title="Zoom out (-)" aria-label="Zoom out">
                                <ZoomOut className="h-5 w-5" />
                            </button>
                            <span className="min-w-[3rem] text-center text-xs font-medium text-white/80 sm:min-w-[3.5rem] sm:text-sm">{Math.round(zoom * 100)}%</span>
                            <button type="button" className={btn} onClick={() => zoomBy(STEP)} disabled={zoom >= MAX_ZOOM} title="Zoom in (+)" aria-label="Zoom in">
                                <ZoomIn className="h-5 w-5" />
                            </button>
                            <div className="mx-1 hidden h-6 w-px bg-white/20 sm:block" />
                            <button type="button" className={btn} onClick={fit} title="Fit to screen (0)" aria-label="Fit to screen">
                                <Maximize2 className="h-5 w-5" />
                            </button>
                            <button type="button" className={`${btn} px-2.5 text-xs font-semibold`} onClick={actualSize} title="Actual size (1)" aria-label="Actual size">
                                1:1
                            </button>
                            <div className="mx-1 hidden h-6 w-px bg-white/20 sm:block" />
                        </>
                    )}
                    <a href={src} download={title.replace(/\s/g, '_')} className={btn} title="Download" aria-label="Download">
                        <Download className="h-5 w-5" />
                    </a>
                    <button type="button" className={btn} onClick={onClose} title="Close (Esc)" aria-label="Close">
                        <X className="h-5 w-5" />
                    </button>
                </div>
            </div>

            {/* Stage: a click on the empty background closes the viewer. */}
            <div
                ref={stageRef}
                className="flex min-h-0 flex-1 overflow-auto"
                onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
                onWheel={isImage ? onWheel : undefined}
            >
                {isImage ? (
                    <>
                        {loading && (
                            <div className="m-auto flex flex-col items-center gap-3">
                                <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
                                <p className="text-sm text-slate-400">Loading document...</p>
                            </div>
                        )}
                        {imageError ? (
                            <div className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center shadow-2xl sm:p-8">
                                <XCircle className="mx-auto mb-4 h-16 w-16 text-red-400" />
                                <h4 className="mb-2 text-lg font-semibold text-white">Failed to load image</h4>
                                <p className="mb-4 text-sm text-slate-400">The document could not be displayed.</p>
                                <button
                                    type="button"
                                    onClick={() => { setImageError(false); setAttempt((a) => a + 1) }}
                                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 font-medium text-white transition-colors hover:bg-indigo-500"
                                >
                                    <RotateCcw className="h-4 w-4" /> Retry
                                </button>
                            </div>
                        ) : (
                            // m-auto centres the image when it is smaller than the stage and
                            // lets it scroll from its edges when it is larger.
                            <img
                                key={`${src}#${attempt}`}
                                src={src}
                                alt={title}
                                draggable={false}
                                className={`m-auto max-w-none select-none rounded-lg shadow-2xl ${natural ? '' : 'hidden'}`}
                                style={natural ? { width: natural.w * zoom, height: natural.h * zoom, margin: `auto` } : undefined}
                                onLoad={handleLoad}
                                onError={() => setImageError(true)}
                            />
                        )}
                    </>
                ) : isPdf ? (
                    <iframe src={src} title={title} className="m-2 min-h-0 min-w-0 flex-1 rounded-xl sm:m-4 border border-slate-800 bg-white" />
                ) : (
                    <div className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center shadow-2xl sm:p-8">
                        <FileText className="mx-auto mb-4 h-16 w-16 text-indigo-400" />
                        <h4 className="mb-2 break-words text-lg font-semibold text-white">{title}</h4>
                        <p className="mb-4 text-sm text-slate-400">This document cannot be previewed inline.</p>
                        <a
                            href={src}
                            download={title.replace(/\s/g, '_')}
                            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 font-medium text-white transition-colors hover:bg-indigo-500"
                        >
                            <Download className="h-4 w-4" /> Download File
                        </a>
                    </div>
                )}
            </div>

            {isImage && natural && (
                <div className="hidden shrink-0 py-2 text-center text-xs text-white/40 sm:block">
                    Ctrl + scroll or +/- to zoom · 0 to fit · 1 for actual size · Esc to close
                </div>
            )}
        </div>
    )

    return createPortal(viewer, document.body)
}

export { DocumentViewer }
export default DocumentViewer
