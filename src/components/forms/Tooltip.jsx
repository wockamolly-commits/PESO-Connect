import { useLayoutEffect, useRef, useState } from 'react'
import { HelpCircle } from 'lucide-react'

const EDGE_MARGIN = 8

function Tooltip({ text }) {
  const [isVisible, setIsVisible] = useState(false)
  const anchorRef = useRef(null)
  const tipRef = useRef(null)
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

  return (
    <span ref={anchorRef} className="relative inline-flex ml-1">
      <button
        type="button"
        onMouseEnter={() => setIsVisible(true)}
        onMouseLeave={() => setIsVisible(false)}
        onFocus={() => setIsVisible(true)}
        onBlur={() => setIsVisible(false)}
        onClick={(e) => { e.preventDefault(); setIsVisible(!isVisible) }}
        className="relative text-gray-400 hover:text-primary-500 transition-colors after:absolute after:-inset-3 after:content-['']"
        aria-label="Help"
      >
        <HelpCircle className="w-4 h-4" />
      </button>
      {isVisible && (
        <div
          ref={tipRef}
          className="absolute bottom-full left-0 mb-2 px-3 py-2 text-xs text-white bg-gray-800 rounded-lg shadow-lg whitespace-normal w-56 max-w-[calc(100vw-1rem)] z-50 animate-scale-in"
          style={placement ? { left: placement.offset } : { visibility: 'hidden' }}
        >
          {text}
          <div
            className="absolute top-full -translate-x-1/2 -mt-1 w-2 h-2 bg-gray-800 rotate-45"
            style={{ left: placement ? placement.arrow : '50%' }}
          />
        </div>
      )}
    </span>
  )
}

export { Tooltip }
