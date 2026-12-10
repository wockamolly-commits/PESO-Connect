import { useId } from 'react'
import { Plus, X } from 'lucide-react'

const TagInput = ({
    label,
    value,
    onChange,
    tags,
    onAdd,
    onRemove,
    placeholder,
    tagClassName = 'bg-primary-50 text-primary-800 ring-1 ring-inset ring-primary-600/20',
    removeClassName = 'hover:text-primary-900 hover:bg-primary-100',
    icon: TagIcon = null
}) => {
    const inputId = useId()

    const handleAdd = () => {
        if (value.trim()) {
            onAdd(value.trim())
        }
    }

    return (
        <div>
            <label htmlFor={inputId} className="label">{label}</label>
            <div className="flex gap-2 mb-3">
                <input
                    id={inputId}
                    type="text"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAdd())}
                    className="input-field flex-1 min-w-0"
                    placeholder={placeholder}
                />
                <button
                    type="button"
                    onClick={handleAdd}
                    aria-label="Add"
                    className="btn-secondary shrink-0 px-3 sm:px-4"
                >
                    <Plus className="w-5 h-5" aria-hidden="true" />
                    <span className="hidden sm:inline" aria-hidden="true">Add</span>
                </button>
            </div>
            {tags.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                    {tags.map((tag, index) => (
                        <li
                            key={index}
                            className={`inline-flex items-center gap-1 max-w-full min-h-[2rem] pl-3 pr-1 py-0.5 rounded-full text-sm font-medium ${tagClassName}`}
                        >
                            {TagIcon && <TagIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                            <span className="min-w-0 break-words">{tag}</span>
                            <button
                                type="button"
                                onClick={() => onRemove(tag)}
                                aria-label={`Remove ${tag}`}
                                className={`btn-icon-sm w-7 h-7 rounded-full text-current ${removeClassName}`}
                            >
                                <X className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}

export { TagInput }
export default TagInput
