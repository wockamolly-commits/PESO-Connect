import { useState, useRef, useEffect, useId } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Check, ChevronDown, Search, X } from 'lucide-react'

function SearchableSelect({ label, name, value, onChange, options, grouped = false, required, error, icon: Icon, placeholder: _placeholder = 'Select...' }) {
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [dropdownStyle, setDropdownStyle] = useState(null)
  const containerRef = useRef(null)
  const inputRef = useRef(null)
  const triggerRef = useRef(null)
  const dropdownRef = useRef(null)
  const listRef = useRef(null)

  const uid = useId()
  const labelId = `${uid}-label`
  const listId = `${uid}-list`
  const errorId = `${uid}-error`
  const searchId = `${uid}-search`
  const getOptionId = (index) => `${uid}-option-${index}`

  const filteredOptions = grouped
    ? options.map(group => ({
        ...group,
        courses: group.courses.filter(c => c.toLowerCase().includes(search.toLowerCase()))
      })).filter(group => group.courses.length > 0)
    : options.filter(opt => {
        const label = typeof opt === 'string' ? opt : opt.label
        return label.toLowerCase().includes(search.toLowerCase())
      })

  // One flat list in display order, for keyboard navigation.
  const flatOptions = grouped
    ? filteredOptions.flatMap(group => group.courses.map(course => ({ label: course, value: course })))
    : filteredOptions.map(opt => (typeof opt === 'string' ? { label: opt, value: opt } : { label: opt.label, value: opt.value }))

  useEffect(() => {
    function handleClickOutside(e) {
      const clickedTrigger = containerRef.current?.contains(e.target)
      const clickedDropdown = dropdownRef.current?.contains(e.target)
      if (!clickedTrigger && !clickedDropdown) {
        setIsOpen(false)
        setSearch('')
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    if (!isOpen) {
      setDropdownStyle(null)
      return
    }

    const updateDropdownPosition = () => {
      const triggerRect = triggerRef.current?.getBoundingClientRect()
      const dropdownHeight = dropdownRef.current?.offsetHeight || 260
      if (!triggerRect) return

      const spaceBelow = window.innerHeight - triggerRect.bottom
      const spaceAbove = triggerRect.top
      const shouldOpenUpward = spaceBelow < dropdownHeight && spaceAbove > spaceBelow
      const top = shouldOpenUpward
        ? Math.max(8, triggerRect.top - dropdownHeight - 6)
        : Math.min(window.innerHeight - dropdownHeight - 8, triggerRect.bottom + 6)

      setDropdownStyle({
        top,
        left: triggerRect.left,
        width: triggerRect.width
      })
    }

    updateDropdownPosition()
    window.addEventListener('resize', updateDropdownPosition)
    window.addEventListener('scroll', updateDropdownPosition, true)

    return () => {
      window.removeEventListener('resize', updateDropdownPosition)
      window.removeEventListener('scroll', updateDropdownPosition, true)
    }
  }, [isOpen, filteredOptions?.length])

  // Keep the highlighted option visible while moving with the keyboard.
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listRef.current) return
    const option = listRef.current.querySelector(`[data-index="${highlightedIndex}"]`)
    if (option && typeof option.scrollIntoView === 'function') {
      option.scrollIntoView({ block: 'nearest' })
    }
  }, [isOpen, highlightedIndex, dropdownStyle])

  const openDropdown = () => {
    const selectedIndex = flatOptions.findIndex(opt => opt.value === value)
    setIsOpen(true)
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0)
    setTimeout(() => inputRef.current?.focus(), 50)
  }

  const closeDropdown = (refocusTrigger = false) => {
    setIsOpen(false)
    setSearch('')
    setHighlightedIndex(-1)
    if (refocusTrigger) triggerRef.current?.focus()
  }

  const handleSelect = (val) => {
    onChange({ target: { name, value: val } })
    setIsOpen(false)
    setSearch('')
    setHighlightedIndex(-1)
  }

  const handleTriggerKeyDown = (e) => {
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      if (!isOpen) openDropdown()
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault()
      closeDropdown(true)
    }
  }

  const handleSearchKeyDown = (e) => {
    const last = flatOptions.length - 1
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        if (last >= 0) setHighlightedIndex(prev => Math.min(prev + 1, last))
        break
      case 'ArrowUp':
        e.preventDefault()
        if (last >= 0) setHighlightedIndex(prev => Math.max(prev - 1, 0))
        break
      case 'Enter':
        e.preventDefault()
        if (highlightedIndex >= 0 && highlightedIndex <= last) {
          handleSelect(flatOptions[highlightedIndex].value)
          triggerRef.current?.focus()
        }
        break
      case 'Escape':
        // Handled here so an enclosing dialog does not close too.
        e.preventDefault()
        e.stopPropagation()
        closeDropdown(true)
        break
      case 'Tab':
        closeDropdown()
        break
      default:
    }
  }

  const displayValue = value || ''
  const hasValue = displayValue.length > 0
  const isActive = isOpen || hasValue

  const triggerState = error
    ? `border-danger-500 ${isOpen ? 'ring-[3px] ring-danger-500/20' : 'focus-visible:ring-[3px] focus-visible:ring-danger-500/20'}`
    : isOpen
      ? 'border-primary-500 ring-[3px] ring-primary-500/20'
      : 'border-gray-300 hover:border-gray-400 focus-visible:border-primary-500 focus-visible:ring-[3px] focus-visible:ring-primary-500/20'

  const labelColor = error ? 'text-danger-700' : isOpen ? 'text-primary-700' : 'text-gray-600'

  const renderOption = (optLabel, optValue, index) => {
    const isSelected = value === optValue
    const isHighlighted = highlightedIndex === index
    return (
      <li
        key={`${index}-${optValue}`}
        id={getOptionId(index)}
        role="option"
        aria-selected={isSelected}
        data-index={index}
        onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={() => setHighlightedIndex(index)}
        onClick={() => handleSelect(optValue)}
        className={`flex items-center justify-between gap-3 min-h-[2.5rem] px-3 py-2 rounded-lg cursor-pointer select-none text-[0.9375rem] transition-colors duration-100 ${
          isHighlighted ? 'bg-gray-100' : ''
        } ${isSelected ? 'text-primary-800 font-medium' : 'text-gray-800'}`}
      >
        <span className="min-w-0 break-words">{optLabel}</span>
        {isSelected && <Check className="w-4 h-4 text-primary-700 shrink-0" strokeWidth={2.5} aria-hidden="true" />}
      </li>
    )
  }

  let optionIndex = -1

  return (
    <div ref={containerRef}>
      <div className="relative">
        {Icon && (
          <Icon aria-hidden="true" className="pointer-events-none absolute left-3.5 top-[13px] w-[1.125rem] h-[1.125rem] text-gray-500 z-10" />
        )}
        <div
          ref={triggerRef}
          role="combobox"
          tabIndex={0}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listId : undefined}
          aria-labelledby={labelId}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? errorId : undefined}
          aria-required={required || undefined}
          onClick={() => { isOpen ? closeDropdown() : openDropdown() }}
          onKeyDown={handleTriggerKeyDown}
          className={`
            w-full ${Icon ? 'pl-10' : 'pl-3.5'} ${value ? 'pr-[4.5rem]' : 'pr-10'} py-2.5 min-h-[2.75rem] flex items-center
            rounded-control border bg-white shadow-xs text-base sm:text-[0.9375rem] leading-6 cursor-pointer outline-none
            transition-[border-color,box-shadow] duration-150
            ${triggerState}
          `}
        >
          {/* Only show text when there's a value — the label serves as placeholder when empty */}
          <span className={`min-w-0 truncate ${hasValue ? 'text-gray-900' : 'text-transparent select-none'}`}>
            {hasValue ? displayValue : ' '}
          </span>
        </div>
        <label
          id={labelId}
          className={`
            absolute pointer-events-none truncate max-w-[calc(100%-4.5rem)] transition-[top,left,font-size,color] duration-150 ease-out-quart
            ${isActive
              ? `-top-2.5 left-2.5 px-1 text-xs font-medium bg-white ${labelColor}`
              : `top-3 ${Icon ? 'left-10' : 'left-3.5'} text-sm text-gray-500`
            }
          `}
        >
          {label}{required && ' *'}
        </label>
        {value && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); handleSelect('') }}
            aria-label={`Clear ${label}`}
            className="btn-icon-sm absolute right-9 top-1/2 -translate-y-1/2"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        <ChevronDown
          aria-hidden="true"
          className={`pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 transition-transform duration-200 ease-out-quart ${isOpen ? 'rotate-180' : ''}`}
        />
      </div>

      {error && (
        <p id={errorId} className="field-error">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      {isOpen && dropdownStyle && createPortal(
        <div
          ref={dropdownRef}
          className="fixed z-popover flex flex-col max-h-64 bg-white rounded-xl border border-gray-200 shadow-popover overflow-hidden animate-pop-in"
          style={dropdownStyle}
        >
          <div className="p-1.5 border-b border-gray-100 bg-white">
            <div className="input-group">
              <Search className="input-icon w-4 h-4" aria-hidden="true" />
              <input
                id={searchId}
                ref={inputRef}
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setHighlightedIndex(0) }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Type to search..."
                aria-label={`Search ${label}`}
                aria-controls={listId}
                aria-activedescendant={highlightedIndex >= 0 && highlightedIndex < flatOptions.length ? getOptionId(highlightedIndex) : undefined}
                aria-autocomplete="list"
                autoComplete="off"
                className="input-field pl-10 min-h-[2.5rem] py-2 shadow-none"
              />
            </div>
          </div>
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-labelledby={labelId}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-1"
          >
            {grouped ? (
              filteredOptions.map((group, gi) => (
                <li key={gi} role="presentation">
                  <div className="px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-600">
                    {group.category}
                  </div>
                  <ul role="group" aria-label={group.category}>
                    {group.courses.map((course) => {
                      optionIndex += 1
                      return renderOption(course, course, optionIndex)
                    })}
                  </ul>
                </li>
              ))
            ) : (
              filteredOptions.map((opt) => {
                const optLabel = typeof opt === 'string' ? opt : opt.label
                const optValue = typeof opt === 'string' ? opt : opt.value
                optionIndex += 1
                return renderOption(optLabel, optValue, optionIndex)
              })
            )}
            {filteredOptions.length === 0 && (
              <li role="presentation" className="px-3 py-2.5 text-sm text-gray-600 text-center">No results found</li>
            )}
          </ul>
        </div>,
        document.body
      )}
    </div>
  )
}

export { SearchableSelect }
