import { describe, it, expect, vi } from 'vitest'
import { purgeKycImages } from '../../supabase/functions/_shared/kycPurge'

const makeOps = (overrides = {}) => ({
    list: vi.fn(async () => ['id_front.jpg', 'selfie.jpg']),
    remove: vi.fn(async () => {}),
    markPurged: vi.fn(async () => {}),
    markFailed: vi.fn(async () => {}),
    ...overrides,
})

describe('kyc-purge-images loop', () => {
    it('removes only the submission folder and stamps each row', async () => {
        const ops = makeOps()
        const result = await purgeKycImages([{ id: 's1', user_id: 'u1' }], ops)
        expect(result).toEqual({ purged: 1, failed: 0 })
        expect(ops.list).toHaveBeenCalledWith('u1/s1')
        expect(ops.remove).toHaveBeenCalledWith(['u1/s1/id_front.jpg', 'u1/s1/selfie.jpg'])
        expect(ops.markPurged).toHaveBeenCalledWith('s1')
        expect(ops.markFailed).not.toHaveBeenCalled()
    })

    it('stamps an empty folder without calling remove', async () => {
        const ops = makeOps({ list: vi.fn(async () => []) })
        const result = await purgeKycImages([{ id: 's1', user_id: 'u1' }], ops)
        expect(result).toEqual({ purged: 1, failed: 0 })
        expect(ops.remove).not.toHaveBeenCalled()
        expect(ops.markPurged).toHaveBeenCalledWith('s1')
    })

    it('records a failure and keeps going, so one broken row never blocks the rest', async () => {
        const ops = makeOps({
            remove: vi.fn(async (paths) => {
                if (paths[0].startsWith('u1/bad/')) throw new Error('storage down')
            }),
        })
        const bad = { id: 'bad', user_id: 'u1', purge_attempts: 2 }
        const result = await purgeKycImages([bad, { id: 'good', user_id: 'u2' }], ops)
        expect(result).toEqual({ purged: 1, failed: 1 })
        expect(ops.markFailed).toHaveBeenCalledWith(bad)
        expect(ops.markPurged).toHaveBeenCalledTimes(1)
        expect(ops.markPurged).toHaveBeenCalledWith('good')
    })

    it('counts a failed stamp as a failure and survives a failing markFailed', async () => {
        const ops = makeOps({
            markPurged: vi.fn(async () => { throw new Error('db down') }),
            markFailed: vi.fn(async () => { throw new Error('db down') }),
        })
        const result = await purgeKycImages([{ id: 's1', user_id: 'u1' }, { id: 's2', user_id: 'u1' }], ops)
        expect(result).toEqual({ purged: 0, failed: 2 })
        expect(ops.markFailed).toHaveBeenCalledTimes(2)
    })
})
