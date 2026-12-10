import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { HelpCircle } from 'lucide-react'

const EDGE_MARGIN = 8

/*
 * Help tooltip next to a field label. Opens on hover, keyboard focus or tap;
 * Escape closes it. The bubble is measured so it stays inside the viewport.
 *
 *   <label className="label">Civil status <Tooltip text="..." /></label>
 */
function Tooltip({ text, label = 'Help' }) {
  const [isVisible, setIsVisible] = useState(false)
  const anchorRef = useRef(null)
  const tipRef = useRef(null)
  const tipId = useId()
  // Horizontal placement, measured so the bubble stays inside the viewport on narrow screens.
  const [placement, setPlacement] = useState(null)

  useLayoutEffect(() => {
    if (!isVisible) {
      setPlacement(null)
      return
    }
    const anchor = anchorRef.current
    const tip = tipRef.current
    if (!anchor || !tip) return
    const anchorRect = anchor.getBoundingClientRect()
    const width = tip.offsetWidth
    const viewport = window.innerWidth || document.documentElement.clientWidth
    const anchorCenter = anchorRect.left + anchorRect.width / 2
    const maxLeft = Math.max(EDGE_MARGIN, viewport - EDGE_MARGIN - width)
    const left = Math.min(Math.max(anchorCenter - width / 2, EDGE_MARGIN), maxLeft)
    setPlacement({ offset: left - anchorRect.left, arrow: anchorCenter - left })
  }, [isVisible, text])

  useEffect(() => {
    if (!isVisible) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setIsVisible(false)
      }
    }
    const onPointerDown = (event) => {
      if (anchorRef.current && !anchorRef.current.contains(event.target)) setIsVisible(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [isVisible])

  return (
    <span ref={anchorRef} className="relative inline-flex ml-1 align-middle">
      <button
        type="button"
        onMouseEnter={() => setIsVisible(true)}
        onMouseLeave={() => setIsVisible(false)}
        onFocus={() => setIsVisible(true)}
        onBlur={() => setIsVisible(false)}
        onClick={(e) => { e.preventDefault(); setIsVisible(!isVisible) }}
        className="relative rounded-full text-gray-400 hover:text-primary-700 transition-colors duration-150 after:absolute after:-inset-3 after:content-['']"
        aria-label={label}
        aria-describedby={isVisible ? tipId : undefined}
      >
        <HelpCircle className="w-4 h-4" />
      </button>
      {isVisible && (
        <div
          ref={tipRef}
          id={tipId}
          role="tooltip"
          className="absolute bottom-full left-0 mb-2.5 px-3 py-2 text-[0.8125rem] font-normal leading-5 text-white bg-gray-900 rounded-lg shadow-popover whitespace-normal w-64 max-w-[calc(100vw-1rem)] z-popover animate-pop-in"
          style={placement ? { left: placement.offset } : { visibility: 'hidden' }}
        >
          {text}
          <div
            className="absolute top-full -translate-x-1/2 -mt-1 w-2 h-2 bg-gray-900 rotate-45 rounded-[1px]"
            style={{ left: placement ? placement.arrow : '50%' }}
          />
        </div>
      )}
    </span>
  )
}

export { Tooltip }
