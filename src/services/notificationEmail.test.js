import { describe, it, expect, vi } from 'vitest'
import {
    authorizeCaller,
    handleNotificationEmail,
    MIN_WEBHOOK_SECRET_LENGTH,
    timingSafeEqual,
} from '../../supabase/functions/_shared/notificationEmail'

const SECRET = 'w'.repeat(MIN_WEBHOOK_SECRET_LENGTH + 8)
const SERVICE_KEY = 'service-role-key-for-tests'
// shape of a user access token (never the service key)
const USER_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.sig'
const ANON_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.sig'

const NOTIF_ID = '11111111-1111-4111-8111-111111111111'
const USER_ID = '22222222-2222-4222-8222-222222222222'
const ATTACKER = 'attacker@evil.test'

const envOf = (values) => (k) => values[k]
const defaultEnv = envOf({
    NOTIFICATION_WEBHOOK_SECRET: SECRET,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    APP_URL: 'https://app.test',
})
const headersOf = (h) => (name) => {
    const key = Object.keys(h).find((k) => k.toLowerCase() === name.toLowerCase())
    return key === undefined ? null : h[key]
}

const makeDeps = (overrides = {}) => ({
    env: defaultEnv,
    getNotification: vi.fn(async () => ({
        id: NOTIF_ID,
        user_id: USER_ID,
        type: 'application_status_change',
        title: 'Client title',
        message: 'Client message',
        data: { job_title: 'Welder', status: 'shortlisted', employer_name: 'ACME' },
    })),
    getRecipient: vi.fn(async () => ({
        email: 'owner@test.local',
        email_confirmed: true,
        name: 'Juan Dela Cruz',
        role: 'user',
        subtype: 'jobseeker',
        notification_preferences: {},
    })),
    sendEmail: vi.fn(async () => ({ ok: true, status: 200, id: 'email-1' })),
    ...overrides,
})

const webhookBody = (record = {}) => ({
    type: 'INSERT',
    table: 'notifications',
    record: { id: NOTIF_ID, user_id: USER_ID, type: 'application_status_change', ...record },
})

describe('send-notification-email caller authorization', () => {
    it('rejects the webhook when NOTIFICATION_WEBHOOK_SECRET is not set (fail closed)', () => {
        const r = authorizeCaller(headersOf({ 'x-webhook-secret': SECRET }), envOf({ SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY }))
        expect(r).toEqual({ ok: false, status: 401, error: 'Webhook not configured' })
    })

    it('rejects the webhook when the configured secret is too short', () => {
        const short = 'x'.repeat(MIN_WEBHOOK_SECRET_LENGTH - 1)
        const r = authorizeCaller(headersOf({ 'x-webhook-secret': short }), envOf({ NOTIFICATION_WEBHOOK_SECRET: short }))
        expect(r.ok).toBe(false)
        expect(r.status).toBe(401)
    })

    it('rejects a wrong or empty webhook secret', () => {
        expect(authorizeCaller(headersOf({ 'x-webhook-secret': SECRET + 'x' }), defaultEnv)).toMatchObject({ ok: false, status: 401 })
        expect(authorizeCaller(headersOf({ 'x-webhook-secret': '' }), defaultEnv)).toMatchObject({ ok: false, status: 401 })
    })

    it('accepts the right webhook secret', () => {
        expect(authorizeCaller(headersOf({ 'x-webhook-secret': SECRET }), defaultEnv)).toEqual({ ok: true, caller: 'webhook' })
    })

    it('does not fall back to the bearer token when a wrong webhook secret is sent', () => {
        const r = authorizeCaller(headersOf({ 'x-webhook-secret': 'nope', Authorization: `Bearer ${SERVICE_KEY}` }), defaultEnv)
        expect(r).toMatchObject({ ok: false, status: 401 })
    })

    it('accepts the service role key as bearer token', () => {
        expect(authorizeCaller(headersOf({ Authorization: `Bearer ${SERVICE_KEY}` }), defaultEnv)).toEqual({ ok: true, caller: 'service' })
    })

    it('rejects end-user JWTs and the anon key', () => {
        expect(authorizeCaller(headersOf({ Authorization: `Bearer ${USER_JWT}` }), defaultEnv)).toMatchObject({ ok: false, status: 403 })
        expect(authorizeCaller(headersOf({ Authorization: `Bearer ${ANON_JWT}` }), defaultEnv)).toMatchObject({ ok: false, status: 403 })
    })

    it('rejects calls without credentials, and bearer calls when the service key env is missing', () => {
        expect(authorizeCaller(headersOf({}), defaultEnv)).toMatchObject({ ok: false, status: 401 })
        expect(authorizeCaller(headersOf({ Authorization: 'Bearer ' }), defaultEnv)).toMatchObject({ ok: false, status: 401 })
        expect(authorizeCaller(headersOf({ Authorization: `Bearer ${SERVICE_KEY}` }), envOf({}))).toMatchObject({ ok: false, status: 403 })
    })

    it('compares strings of different lengths safely', () => {
        expect(timingSafeEqual('abc', 'abc')).toBe(true)
        expect(timingSafeEqual('abc', 'abcd')).toBe(false)
        expect(timingSafeEqual('', '')).toBe(true)
        expect(timingSafeEqual('abc', 'abd')).toBe(false)
    })
})

describe('send-notification-email webhook path', () => {
    const webhook = headersOf({ 'x-webhook-secret': SECRET })

    it('sends nothing and reads nothing for an unauthorized call', async () => {
        const deps = makeDeps()
        const res = await handleNotificationEmail(headersOf({ Authorization: `Bearer ${USER_JWT}` }), webhookBody(), deps)
        expect(res.status).toBe(403)
        expect(deps.getNotification).not.toHaveBeenCalled()
        expect(deps.getRecipient).not.toHaveBeenCalled()
        expect(deps.sendEmail).not.toHaveBeenCalled()
    })

    it('emails the stored row to its owner and never to an address or user from the body', async () => {
        const deps = makeDeps()
        const body = webhookBody({
            user_id: '33333333-3333-4333-8333-333333333333',
            email: ATTACKER,
            title: '<b>forged</b>',
            message: 'forged',
        })
        body.email = ATTACKER
        body.to = ATTACKER
        body.data = { email: ATTACKER }
        const res = await handleNotificationEmail(webhook, body, deps)
        expect(res.status).toBe(200)
        expect(deps.getNotification).toHaveBeenCalledWith(NOTIF_ID)
        // the recipient is the stored row's user, not the payload's user_id
        expect(deps.getRecipient).toHaveBeenCalledWith(USER_ID)
        expect(deps.sendEmail).toHaveBeenCalledTimes(1)
        const [to, subject, html] = deps.sendEmail.mock.calls[0]
        expect(to).toBe('owner@test.local')
        expect(subject).toBe("You've been shortlisted - Welder")
        expect(html).toContain('ACME')
        expect(html).not.toContain('forged')
        // the row's title/message are client text: never in the email
        expect(html).not.toContain('Client title')
        expect(html).not.toContain('Client message')
        expect(html).not.toContain(ATTACKER)
    })

    it('rejects a payload without a valid row id', async () => {
        const deps = makeDeps()
        const res = await handleNotificationEmail(webhook, { record: { id: 'not-a-uuid' } }, deps)
        expect(res.status).toBe(400)
        expect(deps.sendEmail).not.toHaveBeenCalled()
    })

    it('ignores a service-style template request sent with the webhook secret', async () => {
        const deps = makeDeps()
        const res = await handleNotificationEmail(webhook, { type: 'template', templateType: 'KYC_APPROVED', data: { email: ATTACKER } }, deps)
        expect(res.status).toBe(400)
        expect(deps.sendEmail).not.toHaveBeenCalled()
    })

    it('skips a row that does not exist', async () => {
        const deps = makeDeps({ getNotification: vi.fn(async () => null) })
        const res = await handleNotificationEmail(webhook, webhookBody(), deps)
        expect(res.body).toMatchObject({ skipped: true, reason: 'not_found' })
        expect(deps.sendEmail).not.toHaveBeenCalled()
    })

    it('honours email and application-update preferences', async () => {
        const off = makeDeps({ getRecipient: vi.fn(async () => ({ email: 'a@test.local', email_confirmed: true, notification_preferences: { email_notifications: false } })) })
        expect((await handleNotificationEmail(webhook, webhookBody(), off)).body).toMatchObject({ skipped: true, reason: 'notifications_disabled' })
        const appOff = makeDeps({ getRecipient: vi.fn(async () => ({ email: 'a@test.local', email_confirmed: true, notification_preferences: { application_updates: false } })) })
        expect((await handleNotificationEmail(webhook, webhookBody(), appOff)).body).toMatchObject({ skipped: true })
        expect(off.sendEmail).not.toHaveBeenCalled()
        expect(appOff.sendEmail).not.toHaveBeenCalled()
    })

    it('emails application_submitted and new_application rows with the stored job title', async () => {
        const submitted = makeDeps({
            getNotification: vi.fn(async () => ({ id: NOTIF_ID, user_id: USER_ID, type: 'application_submitted', title: 't', message: 'm', data: { job_title: 'Cook' } })),
        })
        await handleNotificationEmail(webhook, webhookBody(), submitted)
        expect(submitted.sendEmail.mock.calls[0][1]).toBe('Application Submitted - Cook')
        expect(submitted.sendEmail.mock.calls[0][2]).toContain('Juan Dela Cruz')

        const employer = makeDeps({
            getNotification: vi.fn(async () => ({ id: NOTIF_ID, user_id: USER_ID, type: 'new_application', title: 't', message: 'm', data: { job_title: 'Cook', applicant_name: '<script>x</script>' } })),
            getRecipient: vi.fn(async () => ({ email: 'emp@test.local', email_confirmed: true, name: 'Emp', role: 'employer', representative_name: 'Maria', company_name: 'ACME' })),
        })
        await handleNotificationEmail(webhook, webhookBody(), employer)
        const [to, subject, html] = employer.sendEmail.mock.calls[0]
        expect(to).toBe('emp@test.local')
        expect(subject).toBe('New Application - Cook')
        expect(html).toContain('Dear Maria')
        expect(html).not.toContain('<script>')
    })

    it('emails registration_received with the role template', async () => {
        const js = makeDeps({ getNotification: vi.fn(async () => ({ id: NOTIF_ID, user_id: USER_ID, type: 'registration_received', title: 't', message: 'm', data: {} })) })
        await handleNotificationEmail(webhook, webhookBody(), js)
        expect(js.sendEmail.mock.calls[0][1]).toBe('Welcome to PESO Connect - Registration Received')

        const emp = makeDeps({
            getNotification: js.getNotification,
            getRecipient: vi.fn(async () => ({ email: 'emp@test.local', email_confirmed: true, role: 'employer', representative_name: 'Maria', company_name: 'ACME' })),
        })
        await handleNotificationEmail(webhook, webhookBody(), emp)
        expect(emp.sendEmail.mock.calls[0][1]).toBe('PESO Connect - Employer Registration Received')
        expect(emp.sendEmail.mock.calls[0][2]).toContain('ACME')

        const home = makeDeps({
            getNotification: js.getNotification,
            getRecipient: vi.fn(async () => ({ email: 'h@test.local', email_confirmed: true, role: 'user', subtype: 'homeowner' })),
        })
        expect((await handleNotificationEmail(webhook, webhookBody(), home)).body).toMatchObject({ skipped: true, reason: 'no_template' })
    })

    it('emails admin KYC decisions only (stored row decides)', async () => {
        const admin = makeDeps({
            getNotification: vi.fn(async () => ({ id: NOTIF_ID, user_id: USER_ID, type: 'kyc_status', title: 't', message: 'Blurry photo', data: { source: 'admin', outcome: 'rejected' } })),
        })
        await handleNotificationEmail(webhook, webhookBody({ type: 'kyc_status' }), admin)
        expect(admin.sendEmail.mock.calls[0][1]).toBe('PESO Connect Identity Verification Update')
        expect(admin.sendEmail.mock.calls[0][2]).toContain('Blurry photo')

        const auto = makeDeps({
            getNotification: vi.fn(async () => ({ id: NOTIF_ID, user_id: USER_ID, type: 'kyc_status', title: 't', message: 'm', data: { source: 'auto', outcome: 'approved' } })),
        })
        expect((await handleNotificationEmail(webhook, webhookBody({ type: 'kyc_status' }), auto)).body).toMatchObject({ skipped: true })
        expect(auto.sendEmail).not.toHaveBeenCalled()
    })
})

describe('send-notification-email recipient safety', () => {
    const webhook = headersOf({ 'x-webhook-secret': SECRET })
    const service = headersOf({ Authorization: `Bearer ${SERVICE_KEY}` })

    it('sends nothing to an address that is not confirmed in auth.users', async () => {
        const unconfirmed = () => vi.fn(async () => ({ email: 'victim@test.local', email_confirmed: false, role: 'user', subtype: 'jobseeker' }))
        const w = makeDeps({ getRecipient: unconfirmed() })
        expect((await handleNotificationEmail(webhook, webhookBody(), w)).body).toMatchObject({ skipped: true, reason: 'email_unconfirmed' })
        const sv = makeDeps({ getRecipient: unconfirmed() })
        expect((await handleNotificationEmail(service, { type: 'template', templateType: 'KYC_APPROVED', userId: USER_ID }, sv)).body)
            .toMatchObject({ skipped: true, reason: 'email_unconfirmed' })
        const missingFlag = makeDeps({ getRecipient: vi.fn(async () => ({ email: 'x@test.local' })) })
        expect((await handleNotificationEmail(webhook, webhookBody(), missingFlag)).body).toMatchObject({ reason: 'email_unconfirmed' })
        expect(w.sendEmail).not.toHaveBeenCalled()
        expect(sv.sendEmail).not.toHaveBeenCalled()
        expect(missingFlag.sendEmail).not.toHaveBeenCalled()
    })

    it('skips a status row whose status has no email (pending)', async () => {
        const deps = makeDeps({
            getNotification: vi.fn(async () => ({ id: NOTIF_ID, user_id: USER_ID, type: 'application_status_change', title: 't', message: 'm', data: { status: 'pending', job_title: 'X' } })),
        })
        expect((await handleNotificationEmail(webhook, webhookBody(), deps)).body).toMatchObject({ skipped: true, reason: 'no_template' })
    })

    it('accepts platform secret keys alongside the legacy JWT until SERVICE_KEY is set', async () => {
        const before = envOf({
            NOTIFICATION_WEBHOOK_SECRET: SECRET,
            SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
            SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_new' }),
        })
        expect(authorizeCaller(headersOf({ Authorization: 'Bearer sb_secret_new' }), before)).toEqual({ ok: true, caller: 'service' })
        expect(authorizeCaller(headersOf({ Authorization: `Bearer ${SERVICE_KEY}` }), before)).toEqual({ ok: true, caller: 'service' })
        const after = envOf({
            NOTIFICATION_WEBHOOK_SECRET: SECRET,
            SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
            SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_new' }),
            SERVICE_KEY: 'sb_secret_new',
        })
        expect(authorizeCaller(headersOf({ Authorization: 'Bearer sb_secret_new' }), after)).toEqual({ ok: true, caller: 'service' })
        expect(authorizeCaller(headersOf({ Authorization: `Bearer ${SERVICE_KEY}` }), after)).toMatchObject({ ok: false, status: 403 })
    })
})

describe('send-notification-email service-role path', () => {
    const service = headersOf({ Authorization: `Bearer ${SERVICE_KEY}` })

    it('sends a named template to users.email of userId, ignoring any address in the body', async () => {
        const deps = makeDeps()
        const res = await handleNotificationEmail(service, {
            type: 'template',
            templateType: 'KYC_APPROVED',
            userId: USER_ID,
            email: ATTACKER,
            data: { email: ATTACKER, to: ATTACKER, full_name: 'Juan' },
        }, deps)
        expect(res.status).toBe(200)
        expect(deps.getRecipient).toHaveBeenCalledWith(USER_ID)
        const [to, subject, html] = deps.sendEmail.mock.calls[0]
        expect(to).toBe('owner@test.local')
        expect(subject).toBe('Your PESO Connect Identity is Verified')
        expect(html).toContain('https://app.test/')
        expect(html).not.toContain(ATTACKER)
    })

    it('refuses a template request without a valid userId or with an unknown template', async () => {
        const deps = makeDeps()
        expect((await handleNotificationEmail(service, { type: 'template', templateType: 'KYC_APPROVED', data: { email: ATTACKER } }, deps)).status).toBe(400)
        expect((await handleNotificationEmail(service, { type: 'template', templateType: 'NOPE', userId: USER_ID }, deps)).status).toBe(400)
        expect((await handleNotificationEmail(service, { type: 'direct', to: ATTACKER, subject: 's', html: 'h' }, deps)).status).toBe(400)
        expect(deps.sendEmail).not.toHaveBeenCalled()
    })

    it('honours the email preference and falls back to the stored name', async () => {
        const off = makeDeps({ getRecipient: vi.fn(async () => ({ email: 'a@test.local', email_confirmed: true, notification_preferences: { email_notifications: false } })) })
        expect((await handleNotificationEmail(service, { type: 'template', templateType: 'KYC_UNDER_REVIEW', userId: USER_ID }, off)).body)
            .toMatchObject({ skipped: true, reason: 'notifications_disabled' })
        const named = makeDeps()
        await handleNotificationEmail(service, { type: 'template', templateType: 'KYC_UNDER_REVIEW', userId: USER_ID, data: {} }, named)
        expect(named.sendEmail.mock.calls[0][2]).toContain('Dear Juan Dela Cruz')
    })

    it('reports a provider failure without leaking details', async () => {
        const deps = makeDeps({ sendEmail: vi.fn(async () => ({ ok: false, status: 422, error: { secret: 'x' } })) })
        const res = await handleNotificationEmail(service, { type: 'template', templateType: 'KYC_APPROVED', userId: USER_ID }, deps)
        expect(res).toEqual({ status: 422, body: { error: 'Email provider error' } })
    })
})
