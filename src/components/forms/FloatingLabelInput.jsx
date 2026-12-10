import { useState, useRef, useId } from 'react'
import { AlertCircle, Check } from 'lucide-react'

function FloatingLabelInput({ label, name, value, onChange, type = 'text', icon: Icon, required, error, helpTooltip, onBlur: parentOnBlur, ...props }) {
  const [focused, setFocused] = useState(false)
  const isActive = focused || (value && String(value).length > 0) || type === 'date'
  const inputRef = useRef(null)
  const generatedId = useId()
  const inputId = props.id || `${generatedId}-input`
  const errorId = `${inputId}-error`
  // Date fields keep the native picker button (styled globally), so no extra leading icon.
  const LeadingIcon = type === 'date' ? null : Icon
  const showValidMark = !error && type !== 'date' && value && String(value).length > 0 && !focused

  const labelColor = error
    ? 'text-danger-700'
    : focused
      ? 'text-primary-700'
      : 'text-gray-600'

  return (
    <div>
      <div className="relative">
        {LeadingIcon && (
          <LeadingIcon
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-[13px] w-[1.125rem] h-[1.125rem] text-gray-500 z-10"
          />
        )}
        <input
          ref={inputRef}
          type={type}
          name={name}
          value={value}
          onChange={onChange}
          onFocus={() => setFocused(true)}
          onBlur={(e) => { setFocused(false); parentOnBlur?.(e) }}
          placeholder=" "
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? errorId : undefined}
          aria-required={required || undefined}
          className={`input-field peer ${LeadingIcon ? 'pl-10' : ''} ${showValidMark ? 'pr-10' : ''} placeholder:text-transparent focus:placeholder:text-gray-500`}
          {...props}
          id={inputId}
        />
        <label
          htmlFor={inputId}
          className={`
            absolute pointer-events-none truncate max-w-[calc(100%-1.5rem)] transition-[top,left,font-size,color] duration-150 ease-out-quart
            ${isActive
              ? `-top-2.5 left-2.5 px-1 text-xs font-medium bg-white ${labelColor}`
              : `top-3 ${LeadingIcon ? 'left-10' : 'left-3.5'} text-sm text-gray-500`
            }
          `}
        >
          {label}{required && ' *'}
        </label>
        {showValidMark && (
          <Check
            aria-hidden="true"
            strokeWidth={2.5}
            className="pointer-events-none absolute right-3.5 top-[13px] w-[1.125rem] h-[1.125rem] text-emerald-600"
          />
        )}
      </div>
      {error && (
        <p id={errorId} className="field-error">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  )
}

export { FloatingLabelInput }
