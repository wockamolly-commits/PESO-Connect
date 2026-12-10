import { Check } from 'lucide-react'

const STEP_LABELS = [
  'Account',
  'Personal',
  'Contact',
  'Education',
  'Skills',
  'Preferences',
  'Review'
]

function StepIndicator({ currentStep, totalSteps = 7 }) {
  const progress = totalSteps > 1 ? ((currentStep - 1) / (totalSteps - 1)) * 100 : 100

  return (
    <div className="mb-6 sm:mb-8">
      {/* Step markers with labels */}
      <ol aria-label="Registration progress" className="flex justify-between items-start gap-1 mb-3">
        {Array.from({ length: totalSteps }, (_, i) => {
          const step = i + 1
          const isCompleted = step < currentStep
          const isCurrent = step === currentStep

          return (
            <li
              key={step}
              aria-current={isCurrent ? 'step' : undefined}
              className="flex flex-col items-center flex-1 min-w-0"
            >
              <div
                aria-hidden="true"
                className={`
                  w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-xs sm:text-sm font-semibold tabular
                  border-2 transition-colors duration-200 ease-out-quart
                  ${isCompleted ? 'bg-primary-700 border-primary-700 text-white' : ''}
                  ${isCurrent ? 'bg-white border-primary-700 text-primary-700' : ''}
                  ${!isCompleted && !isCurrent ? 'bg-white border-gray-300 text-gray-500' : ''}
                `}
              >
                {isCompleted ? <Check className="w-4 h-4" strokeWidth={2.5} /> : step}
              </div>
              <span className={`
                mt-1.5 text-xs text-center sr-only sm:not-sr-only sm:block
                ${isCurrent ? 'text-primary-800 font-semibold' : isCompleted ? 'text-gray-700' : 'text-gray-600'}
              `}>
                {STEP_LABELS[i]}
                {isCompleted && <span className="sr-only"> (completed)</span>}
              </span>
            </li>
          )
        })}
      </ol>

      {/* Progress bar */}
      <div className="relative h-1.5 bg-gray-200 rounded-full overflow-hidden" aria-hidden="true">
        <div
          className="absolute top-0 left-0 h-full bg-primary-700 rounded-full transition-[width] duration-300 ease-out-quart"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Mobile step label */}
      <p className="mt-2 text-sm text-center text-gray-600 sm:hidden">
        Step {currentStep} of {totalSteps}: <span className="font-semibold text-primary-800">{STEP_LABELS[currentStep - 1]}</span>
      </p>
    </div>
  )
}

export { StepIndicator }
