import { useState, useRef, useEffect, useLayoutEffect, useCallback, useId } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Check } from 'lucide-react'

/*
 * Custom single-select (listbox) used instead of native <select>.
 *
 *   <label htmlFor="job-type" className="label">Job type</label>
 *   <Select id="job-type" options={[{ value, label, description?, icon? }]}
 *           value={value} onChange={(nextValue) => ...} placeholder="Any type" />
 *
 * - Pair `id` with a <label htmlFor>, or pass `ariaLabel`. With neither, the
 *   placeholder is used as the accessible name.
 * - `invalid` draws the error state (also sets aria-invalid).
 * - `size="sm"` for dense toolbars and table filters.
 * - The option list renders in a portal, so a scrolling parent or a modal
 *   never clips it, and it opens upward when there is no room below.
 * - Keyboard: Arrow keys, Home/End, Enter/Space, Escape, Tab, type-ahead.
 */

const LIST_MAX_HEIGHT = 288
const GAP = 6
const EDGE = 8

const Select = ({
  options,
  value,
  onChange,
  placeholder = 'Select option',
  icon: Icon = null,
  disabled = false,
  className = '',
  id,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  invalid = false,
  size = 'md',
  name,
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [position, setPosition] = useState(null)

  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const listboxRef = useRef(null)
  const typeAheadRef = useRef('')
  const typeAheadTimerRef = useRef(null)
  const reactId = useId()
  const listboxId = `select-listbox${reactId}`

  const selectedOption = options.find((opt) => opt.value === value)
  const selectedIndex = options.findIndex((opt) => opt.value === value)

  // Close when clicking outside the trigger and the (portalled) list.
  useEffect(() => {
    if (!isOpen) return undefined
    const handleClickOutside = (event) => {
      const inTrigger = containerRef.current?.contains(event.target)
      const inList = listboxRef.current?.contains(event.target)
      if (!inTrigger && !inList) {
        setIsOpen(false)
        setHighlightedIndex(-1)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  // Place the list under the trigger (or above it when there is no room).
  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth
    const spaceBelow = viewportHeight - rect.bottom - GAP - EDGE
    const spaceAbove = rect.top - GAP - EDGE
    const openUp = spaceBelow < Math.min(LIST_MAX_HEIGHT, 200) && spaceAbove > spaceBelow
    const maxHeight = Math.max(120, Math.min(LIST_MAX_HEIGHT, openUp ? spaceAbove : spaceBelow))
    const width = Math.min(Math.max(rect.width, 180), viewportWidth - EDGE * 2)
    const left = Math.min(Math.max(rect.left, EDGE), viewportWidth - EDGE - width)
    setPosition({
      left,
      width,
      maxHeight,
      ...(openUp
        ? { bottom: viewportHeight - rect.top + GAP }
        : { top: rect.bottom + GAP }),
      openUp,
    })
  }, [])

  useLayoutEffect(() => {
    if (!isOpen) {
      setPosition(null)
      return undefined
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [isOpen, updatePosition])

  // Scroll highlighted option into view
  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && listboxRef.current) {
      const option = listboxRef.current.querySelector(`[data-index="${highlightedIndex}"]`)
      if (option && typeof option.scrollIntoView === 'function') {
        option.scrollIntoView({ block: 'nearest' })
      }
    }
  }, [isOpen, highlightedIndex, position])

  const openDropdown = useCallback(() => {
    if (!disabled) {
      setIsOpen(true)
      setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0)
    }
  }, [disabled, selectedIndex])

  const closeDropdown = useCallback(() => {
    setIsOpen(false)
    triggerRef.current?.focus()
  }, [])

  const selectOption = useCallback(
    (optionValue) => {
      onChange(optionValue)
      closeDropdown()
    },
    [onChange, closeDropdown]
  )

  const handleKeyDown = useCallback(
    (e) => {
      if (disabled) return

      if (!isOpen) {
        if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
          e.preventDefault()
          openDropdown()
        }
        return
      }

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault()
          setHighlightedIndex((prev) => (prev + 1) % options.length)
          break
        case 'ArrowUp':
          e.preventDefault()
          setHighlightedIndex((prev) => (prev - 1 + options.length) % options.length)
          break
        case 'Home':
          e.preventDefault()
          setHighlightedIndex(0)
          break
        case 'End':
          e.preventDefault()
          setHighlightedIndex(options.length - 1)
          break
        case 'Enter':
        case ' ':
          e.preventDefault()
          if (highlightedIndex >= 0 && highlightedIndex < options.length) {
            selectOption(options[highlightedIndex].value)
          }
          break
        case 'Escape':
          // Handled here so an enclosing dialog does not close too.
          e.preventDefault()
          e.stopPropagation()
          closeDropdown()
          break
        case 'Tab':
          setIsOpen(false)
          setHighlightedIndex(-1)
          break
        default:
          // Type-ahead: single printable character
          if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            typeAheadRef.current += e.key.toLowerCase()

            clearTimeout(typeAheadTimerRef.current)
            typeAheadTimerRef.current = setTimeout(() => {
              typeAheadRef.current = ''
            }, 500)

            const query = typeAheadRef.current
            const matchIndex = options.findIndex((opt) =>
              (opt.label ?? '').toLowerCase().startsWith(query)
            )
            if (matchIndex >= 0) {
              setHighlightedIndex(matchIndex)
            }
          }
          break
      }
    },
    [isOpen, disabled, options, highlightedIndex, openDropdown, closeDropdown, selectOption]
  )

  // Clean up type-ahead timer on unmount
  useEffect(() => {
    return () => clearTimeout(typeAheadTimerRef.current)
  }, [])

  const getOptionId = (index) => `${listboxId}-option-${index}`

  const accessibleName = ariaLabel ?? (ariaLabelledBy || id ? undefined : placeholder)
  const isSmall = size === 'sm'

  const triggerState = disabled
    ? 'cursor-not-allowed bg-gray-50 text-gray-500 border-gray-300'
    : invalid
      ? `border-danger-500 cursor-pointer ${isOpen ? 'ring-[3px] ring-danger-500/20' : ''}`
      : isOpen
        ? 'border-primary-500 ring-[3px] ring-primary-500/20 cursor-pointer'
        : 'border-gray-300 hover:border-gray-400 cursor-pointer focus-visible:border-primary-500 focus-visible:ring-[3px] focus-visible:ring-primary-500/20'

  const list = isOpen && (
    <ul
      ref={listboxRef}
      id={listboxId}
      role="listbox"
      aria-label={accessibleName ?? placeholder}
      aria-labelledby={accessibleName ? undefined : ariaLabelledBy}
      style={
        position
          ? {
              position: 'fixed',
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              top: position.top,
              bottom: position.bottom,
            }
          : { position: 'fixed', visibility: 'hidden' }
      }
      className={`z-popover overflow-y-auto overflow-x-hidden overscroll-contain bg-white rounded-xl border border-gray-200 shadow-popover p-1 ${
        position?.openUp ? 'origin-bottom' : 'origin-top'
      } animate-pop-in`}
    >
      {options.length === 0 && (
        <li className="px-3 py-2.5 text-sm text-gray-500" role="presentation">
          No options
        </li>
      )}
      {options.map((option, index) => {
        const isSelected = value === option.value
        const isHighlighted = highlightedIndex === index
        const OptionIcon = option.icon

        return (
          <li
            key={option.value}
            id={getOptionId(index)}
            role="option"
            aria-selected={isSelected}
            data-index={index}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => selectOption(option.value)}
            onMouseEnter={() => setHighlightedIndex(index)}
            className={`flex items-center justify-between gap-3 rounded-lg px-3 ${
              isSmall ? 'min-h-[2.25rem] py-1.5' : 'min-h-[2.5rem] py-2'
            } cursor-pointer select-none text-[0.9375rem] transition-colors duration-100 ${
              isHighlighted ? 'bg-gray-100' : ''
            } ${isSelected ? 'text-primary-800 font-medium' : 'text-gray-800'}`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {OptionIcon && (
                <OptionIcon
                  className={`w-[1.125rem] h-[1.125rem] flex-shrink-0 ${isSelected ? 'text-primary-700' : 'text-gray-500'}`}
                />
              )}
              <div className="min-w-0">
                <span className="truncate block">{option.label}</span>
                {option.description && (
                  <p className="text-xs font-normal text-gray-600 mt-0.5">{option.description}</p>
                )}
              </div>
            </div>
            {isSelected && <Check className="w-4 h-4 text-primary-700 flex-shrink-0" strokeWidth={2.5} />}
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <button
        ref={triggerRef}
        id={id}
        name={name}
        type="button"
        role="combobox"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-activedescendant={isOpen && highlightedIndex >= 0 ? getOptionId(highlightedIndex) : undefined}
        aria-label={accessibleName}
        aria-labelledby={accessibleName ? undefined : ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => {
          if (disabled) return
          isOpen ? closeDropdown() : openDropdown()
        }}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2.5 bg-white border rounded-control shadow-xs text-left outline-none transition-[border-color,box-shadow] duration-150 ${
          isSmall ? 'min-h-[2.25rem] px-3 py-1.5 text-sm' : 'min-h-[2.75rem] px-3.5 py-2.5 text-base sm:text-[0.9375rem]'
        } ${triggerState}`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          {Icon && <Icon className="w-[1.125rem] h-[1.125rem] text-gray-500 flex-shrink-0" />}
          {selectedOption?.icon && (() => {
            const OptionIcon = selectedOption.icon
            return <OptionIcon className="w-[1.125rem] h-[1.125rem] text-primary-700 flex-shrink-0" />
          })()}
          <span className={`truncate ${selectedOption ? 'text-gray-900' : 'text-gray-500'}`}>
            {selectedOption?.label || placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-gray-500 flex-shrink-0 transition-transform duration-200 ease-out-quart ${isOpen ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {list && createPortal(list, document.body)}
    </div>
  )
}

export { Select }
export default Select
