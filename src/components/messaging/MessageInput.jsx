import { useState } from 'react'
import { Send } from 'lucide-react'

const MessageInput = ({ onSend, disabled }) => {
    const [text, setText] = useState('')
    const [sending, setSending] = useState(false)

    const handleSend = async () => {
        const trimmed = text.trim()
        if (!trimmed || sending) return

        setSending(true)
        try {
            await onSend(trimmed)
            setText('')
        } finally {
            setSending(false)
        }
    }

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            handleSend()
        }
    }

    return (
        <div className="border-t border-gray-200 bg-white p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4 flex-shrink-0">
            <div className="flex items-end gap-2 sm:gap-3">
                <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Type a message..."
                    aria-label="Message"
                    rows={1}
                    disabled={disabled || sending}
                    className="input-field flex-1 min-w-0 max-h-32"
                    style={{ minHeight: '44px', resize: 'none' }}
                />
                <button
                    type="button"
                    onClick={handleSend}
                    disabled={!text.trim() || sending || disabled}
                    aria-label="Send message"
                    aria-busy={sending}
                    className="btn-primary flex-shrink-0 w-11 h-11 px-0"
                >
                    <Send className="w-4 h-4" aria-hidden="true" />
                </button>
            </div>
        </div>
    )
}

export default MessageInput
