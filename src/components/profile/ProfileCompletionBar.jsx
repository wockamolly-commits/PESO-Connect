import { Link } from 'react-router-dom'
import { CheckCircle, AlertCircle } from 'lucide-react'

const ProfileCompletionBar = ({ percentage, missing, editPath }) => {
    const colorClass = percentage >= 67
        ? 'bg-green-500'
        : percentage >= 34
            ? 'bg-amber-500'
            : 'bg-danger-500'

    const bgColorClass = percentage >= 67
        ? 'bg-green-50 border-green-200'
        : percentage >= 34
            ? 'bg-amber-50 border-amber-200'
            : 'bg-danger-50 border-danger-200'

    return (
        <div className={`rounded-xl border p-4 ${bgColorClass}`}>
            <div className="flex items-center justify-between gap-3 mb-2">
                <span className="text-sm font-semibold text-gray-700">Profile Completion</span>
                <span className="text-sm font-bold text-gray-900">{percentage}%</span>
            </div>
            <div
                className="w-full h-2.5 bg-gray-200 rounded-full overflow-hidden"
                role="progressbar"
                aria-label="Profile completion"
                aria-valuenow={percentage}
                aria-valuemin={0}
                aria-valuemax={100}
            >
                <div
                    data-testid="completion-fill"
                    className={`h-full rounded-full transition-[width] duration-500 ease-out-quart ${colorClass}`}
                    style={{ width: `${percentage}%` }}
                />
            </div>
            {missing.length > 0 ? (
                <div className="mt-3 space-y-0.5 sm:space-y-1.5">
                    {missing.map((item) => (
                        <Link
                            key={item.key}
                            to={editPath}
                            className="flex items-center gap-2 py-1.5 sm:py-0 text-sm sm:text-xs text-gray-700 hover:text-primary-700 hover:underline underline-offset-2 transition-colors rounded-sm"
                        >
                            <AlertCircle className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" aria-hidden="true" />
                            {item.label}
                        </Link>
                    ))}
                </div>
            ) : (
                <div className="mt-2 flex items-center gap-1.5 text-xs text-green-700 font-medium">
                    <CheckCircle className="w-3.5 h-3.5" />
                    Profile complete!
                </div>
            )}
        </div>
    )
}

export default ProfileCompletionBar
