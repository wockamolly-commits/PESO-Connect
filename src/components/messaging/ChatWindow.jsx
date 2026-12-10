import { useState, useEffect, useRef } from 'react'
import { ArrowLeft, Briefcase } from 'lucide-react'
import { subscribeToMessages, sendMessage, markConversationAsRead } from '../../services/messagingService'
import MessageBubble from './MessageBubble'
import MessageInput from './MessageInput'

const ChatWindow = ({ conversation, currentUserId, onBack }) => {
    const [messages, setMessages] = useState([])
    const messagesEndRef = useRef(null)

    const otherUserId = conversation.participants.find(p => p !== currentUserId)
    const otherUser = conversation.participant_info?.[otherUserId]

    useEffect(() => {
        if (!conversation.id) return

        // Mark as read when opening
        markConversationAsRead(conversation.id, currentUserId)

        const unsubscribe = subscribeToMessages(conversation.id, (msgs) => {
            setMessages(msgs)
            // Mark as read on new messages
            markConversationAsRead(conversation.id, currentUserId)
        })

        return () => unsubscribe()
    }, [conversation.id, currentUserId])

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }, [messages])

    const handleSend = async (text) => {
        await sendMessage(
            conversation.id,
            currentUserId,
            conversation.participant_info?.[currentUserId]?.name || 'You',
            text,
            otherUserId
        )
    }

    return (
        <div className="flex flex-col h-full min-h-0">
            {/* Header */}
            <div className="border-b border-gray-200 bg-white px-3 sm:px-4 py-3 flex items-center gap-3 flex-shrink-0">
                {onBack && (
                    <button
                        type="button"
                        onClick={onBack}
                        aria-label="Back to conversations"
                        className="btn-icon md:hidden -ml-2"
                    >
                        <ArrowLeft className="w-5 h-5" aria-hidden="true" />
                    </button>
                )}
                <div className="w-10 h-10 bg-primary-700 rounded-full flex items-center justify-center text-white font-semibold flex-shrink-0" aria-hidden="true">
                    {otherUser?.name?.charAt(0).toUpperCase() || '?'}
                </div>
                <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-gray-900 truncate">{otherUser?.name || 'User'}</h3>
                    <p className="text-xs text-gray-600 capitalize">{otherUser?.role || ''}</p>
                </div>
                {conversation.job_title && (
                    <div className="badge badge-neutral hidden sm:inline-flex min-w-0">
                        <Briefcase className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
                        <span className="truncate max-w-[150px]">{conversation.job_title}</span>
                    </div>
                )}
            </div>

            {/* Messages area */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 bg-gray-50 space-y-1" role="log" aria-live="polite" aria-label="Messages">
                {messages.length === 0 && (
                    <div className="flex items-center justify-center h-full">
                        <p className="text-gray-600 text-sm">No messages yet. Say hello!</p>
                    </div>
                )}
                {messages.map((msg) => (
                    <MessageBubble
                        key={msg.id}
                        message={msg}
                        isOwn={msg.sender_id === currentUserId}
                    />
                ))}
                <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <MessageInput onSend={handleSend} />
        </div>
    )
}

export default ChatWindow
