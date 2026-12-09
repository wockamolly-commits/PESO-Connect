import { describe, it, expect, vi, beforeEach } from 'vitest'

const insertNotification = vi.fn()
vi.mock('./notificationService', () => ({ insertNotification: (...args) => insertNotification(...args) }))

const invoke = vi.fn()
vi.mock('../config/supabase', () => ({ supabase: { functions: { invoke: (...args) => invoke(...args) } } }))

import { sendRegistrationReceivedEmail, retryPendingRegistrationEmail } from './emailService'

describe('emailService', () => {
    beforeEach(() => {
        insertNotification.mockReset()
        invoke.mockReset()
        localStorage.clear()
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

    describe('retry after email confirmation', () => {
        const KEY = 'peso-reg-email-pending-user-1'
        const httpError = (status, body) => Object.assign(new Error('http'), {
            context: { status, clone() { return this }, json: async () => body },
        })

        it('remembers a retryable 409 per user', async () => {
            insertNotification.mockRejectedValue(httpError(409, { retryable: true }))
            await expect(sendRegistrationReceivedEmail('user-1')).resolves.toBe(false)
            expect(localStorage.getItem(KEY)).toBe('1')
        })

        it('does not set a marker for other failures', async () => {
            insertNotification.mockRejectedValue(httpError(403, { error: 'Forbidden' }))
            await sendRegistrationReceivedEmail('user-1')
            insertNotification.mockRejectedValue(new Error('network'))
            await sendRegistrationReceivedEmail('user-1')
            expect(localStorage.getItem(KEY)).toBeNull()
        })

        it('does nothing without a marker', async () => {
            await expect(retryPendingRegistrationEmail('user-1')).resolves.toBe(false)
            expect(insertNotification).not.toHaveBeenCalled()
        })

        it('retries once with a marker and clears it on success (also for duplicate/skipped)', async () => {
            localStorage.setItem(KEY, '1')
            insertNotification.mockResolvedValue(undefined)
            await expect(retryPendingRegistrationEmail('user-1')).resolves.toBe(true)
            expect(insertNotification).toHaveBeenCalledTimes(1)
            expect(localStorage.getItem(KEY)).toBeNull()
            await retryPendingRegistrationEmail('user-1')
            expect(insertNotification).toHaveBeenCalledTimes(1)
        })

        it('keeps the marker on a network error or another retryable 409', async () => {
            localStorage.setItem(KEY, '1')
            insertNotification.mockRejectedValue(new Error('network'))
            await retryPendingRegistrationEmail('user-1')
            expect(localStorage.getItem(KEY)).toBe('1')
            insertNotification.mockRejectedValue(httpError(409, { retryable: true }))
            await retryPendingRegistrationEmail('user-1')
            expect(localStorage.getItem(KEY)).toBe('1')
        })

        it('drops the marker on a non-retryable error', async () => {
            localStorage.setItem(KEY, '1')
            insertNotification.mockRejectedValue(httpError(403, { error: 'Forbidden' }))
            await retryPendingRegistrationEmail('user-1')
            expect(localStorage.getItem(KEY)).toBeNull()
        })
    })
})
