import { describe, it, expect, vi, beforeEach } from 'vitest'

const insertNotification = vi.fn()
vi.mock('./notificationService', () => ({ insertNotification: (...args) => insertNotification(...args) }))

const invoke = vi.fn()
vi.mock('../config/supabase', () => ({ supabase: { functions: { invoke: (...args) => invoke(...args) } } }))

import { sendRegistrationReceivedEmail } from './emailService'

describe('emailService', () => {
    beforeEach(() => {
        insertNotification.mockReset()
        invoke.mockReset()
    })

    it('requests the registration email through a registration_received notification', async () => {
        insertNotification.mockResolvedValue(undefined)
        await expect(sendRegistrationReceivedEmail('user-1')).resolves.toBe(true)
        expect(insertNotification).toHaveBeenCalledWith(
            'user-1',
            'registration_received',
            expect.any(String),
            expect.any(String),
            {},
        )
    })

    it('never sends an email address or calls send-notification-email from the browser', async () => {
        insertNotification.mockResolvedValue(undefined)
        await sendRegistrationReceivedEmail('user-1')
        expect(invoke).not.toHaveBeenCalled()
        const [, , , , data] = insertNotification.mock.calls[0]
        expect(data).not.toHaveProperty('email')
    })

    it('returns false without a user id or when the notification fails', async () => {
        await expect(sendRegistrationReceivedEmail(undefined)).resolves.toBe(false)
        expect(insertNotification).not.toHaveBeenCalled()
        insertNotification.mockRejectedValue(new Error('nope'))
        await expect(sendRegistrationReceivedEmail('user-1')).resolves.toBe(false)
    })
})
