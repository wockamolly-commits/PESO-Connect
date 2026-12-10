import { useCallback, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

/*
 * Accessible dialog used across the app (public pages and admin).
 *
 *   <Modal open={isOpen} onClose={close} title="Reject employer"
 *          description="The reason is shown to the employer."
 *          footer={<><button className="btn-secondary" onClick={close}>Cancel</button>
 *                    <button className="btn-danger" onClick={reject}>Reject</button></>}>
 *     ...body...
 *   </Modal>
 *
 * - Renders into document.body, so it is never clipped by a scrolling parent.
 * - Moves focus inside on open, keeps Tab inside, returns focus on close.
 * - Escape and a click on the backdrop call onClose, unless `dismissible` is false
 *   (use that while a request is in flight). Long forms pass closeOnBackdrop={false}
 *   so a stray click outside does not throw away what was typed.
 * - Phones get a bottom sheet; wider screens a centred dialog.
 * - `bare` renders children straight into the panel for custom layouts
 *   (e.g. a document viewer); you then own the header/body/footer markup.
 */

const SIZES = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-2xl',
  '2xl': 'sm:max-w-4xl',
  full: 'sm:max-w-6xl',
}

const FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',')

// Shared across instances so nested dialogs lock scroll once and only the
// top-most dialog reacts to Escape.
const openStack = []
let lockedOverflow = null

function lockScroll() {
  if (openStack.length === 1) {
    lockedOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
}

function unlockScroll() {
  if (openStack.length === 0) {
    document.body.style.overflow = lockedOverflow ?? ''
    lockedOverflow = null
  }
}

function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissible = true,
  closeOnBackdrop = true,
  hideCloseButton = false,
  initialFocusRef,
  bare = false,
  className = '',
  bodyClassName = '',
  labelledBy,
  ariaLabel,
  role = 'dialog',
}) {
  const panelRef = useRef(null)
  const tokenRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const dismissibleRef = useRef(dismissible)
  const titleId = useId()
  const descriptionId = useId()

  onCloseRef.current = onClose
  dismissibleRef.current = dismissible

  const requestClose = useCallback(() => {
    if (dismissibleRef.current && onCloseRef.current) onCloseRef.current()
  }, [])

  useEffect(() => {
    if (!open) return undefined
    const token = {}
    tokenRef.current = token
    const previouslyFocused = document.activeElement
    openStack.push(token)
    lockScroll()

    // Focus the requested element, else the first field/button, else the panel.
    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current
      if (!panel) return
      const target =
        initialFocusRef?.current ||
        panel.querySelector('[data-autofocus]') ||
        panel.querySelector(FOCUSABLE)
      ;(target || panel).focus({ preventScroll: true })
    }, 0)

    const onKeyDown = (event) => {
      if (openStack[openStack.length - 1] !== token) return
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        event.stopPropagation()
        requestClose()
        return
      }
      if (event.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const items = Array.from(panel.querySelectorAll(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      )
      if (items.length === 0) {
        event.preventDefault()
        panel.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', onKeyDown)
      const index = openStack.indexOf(token)
      if (index !== -1) openStack.splice(index, 1)
      unlockScroll()
      if (previouslyFocused && typeof previouslyFocused.focus === 'function' && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true })
      }
    }
    // initialFocusRef is read once on open on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, requestClose])

  if (!open) return null

  const hasHeader = !bare && (title || !hideCloseButton)

  const dialog = (
    <div className="fixed inset-0 z-modal flex items-end justify-center sm:items-center sm:p-6">
      <div
        className="absolute inset-0 bg-gray-950/50 animate-fade-in"
        aria-hidden="true"
        data-testid="modal-backdrop"
        onMouseDown={(event) => {
          if (closeOnBackdrop && event.target === event.currentTarget) requestClose()
        }}
      />
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy || (title ? titleId : undefined)}
        aria-label={!labelledBy && !title ? ariaLabel : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`modal-panel outline-none ${SIZES[size] || SIZES.md} ${className}`}
      >
        {bare ? (
          children
        ) : (
          <>
            {hasHeader && (
              <div className={`modal-header ${title ? '' : 'pb-0'}`}>
                <div className="min-w-0">
                  {title && (
                    <h2 id={titleId} className="modal-title">
                      {title}
                    </h2>
                  )}
                  {description && (
                    <p id={descriptionId} className="modal-description">
                      {description}
                    </p>
                  )}
                </div>
                {!hideCloseButton && (
                  <button
                    type="button"
                    onClick={requestClose}
                    disabled={!dismissible}
                    className="btn-icon -mr-2 -mt-1"
                    aria-label="Close"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}
              </div>
            )}
            <div className={`modal-body ${hasHeader ? '' : 'pt-5 sm:pt-6'} ${bodyClassName}`}>{children}</div>
            {footer && <div className="modal-footer">{footer}</div>}
          </>
        )}
      </div>
    </div>
  )

  return createPortal(dialog, document.body)
}

export { Modal }
export default Modal
