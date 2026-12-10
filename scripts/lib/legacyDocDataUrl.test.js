import { describe, it, expect } from 'vitest'
import { parseLegacyDataUrl } from './legacyDocDataUrl.js'

const b64 = Buffer.from('hello').toString('base64')

describe('parseLegacyDataUrl', () => {
    it('accepts the types the kyc-documents bucket allows', () => {
        expect(parseLegacyDataUrl(`data:image/png;base64,${b64}`)).toMatchObject({ kind: 'ok', mime: 'image/png', ext: 'png' })
        expect(parseLegacyDataUrl(`data:image/jpeg;base64,${b64}`)).toMatchObject({ kind: 'ok', mime: 'image/jpeg', ext: 'jpg' })
        expect(parseLegacyDataUrl(`data:application/pdf;base64,${b64}`)).toMatchObject({ kind: 'ok', mime: 'application/pdf', ext: 'pdf' })
        // 'image/jpg' is stored as the real MIME type
        expect(parseLegacyDataUrl(`data:image/jpg;base64,${b64}`)).toMatchObject({ kind: 'ok', mime: 'image/jpeg', ext: 'jpg' })
        expect(parseLegacyDataUrl(`data:image/png;base64,${b64}`).bytes.toString()).toBe('hello')
    })

    it('reports webp / gif as unsupported instead of trying to upload them', () => {
        expect(parseLegacyDataUrl(`data:image/webp;base64,${b64}`)).toEqual({ kind: 'unsupported', mime: 'image/webp' })
        expect(parseLegacyDataUrl(`data:image/gif;base64,${b64}`)).toEqual({ kind: 'unsupported', mime: 'image/gif' })
    })

    it('rejects values that are not base64 data URLs', () => {
        expect(parseLegacyDataUrl('https://example.com/a.png')).toEqual({ kind: 'invalid' })
        expect(parseLegacyDataUrl(`data:image/png,${b64}`)).toEqual({ kind: 'invalid' })
        expect(parseLegacyDataUrl('data:image/png;base64,')).toEqual({ kind: 'invalid' })
        expect(parseLegacyDataUrl(`data:;base64,${b64}`)).toEqual({ kind: 'invalid' })
        expect(parseLegacyDataUrl(null)).toEqual({ kind: 'invalid' })
    })
})
