// Server-side QR decoding for KYC uploads.
//
// zxing-wasm (ZXing-C++ compiled to WebAssembly) decodes the JPEG/PNG itself, so
// no pure-JS image decoder runs inside the Edge Function's CPU budget. The .wasm
// binary is fetched from jsDelivr on first use (the library default).
//
// decodeQrPayloads never throws: PDFs, unsupported types, decode failures,
// a WASM load failure and the time limit all give [].
// Payloads may contain ID numbers: callers must never log them.

import { readBarcodes, type ReaderOptions } from 'npm:zxing-wasm@3.1.8/reader'

const QR_TIMEOUT_MS = 8_000
const MAX_SYMBOLS = 4
const MAX_PAYLOAD_CHARS = 2_048

const READER_OPTIONS: ReaderOptions = {
  formats: ['QRCode'],
  tryHarder: true,
  maxNumberOfSymbols: MAX_SYMBOLS,
}

export async function decodeQrPayloads(bytes: Uint8Array, mime: string): Promise<string[]> {
  if (mime !== 'image/jpeg' && mime !== 'image/png') return []
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return []
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), QR_TIMEOUT_MS)
    })
    const results = await Promise.race([readBarcodes(bytes, READER_OPTIONS), timeout])
    if (!Array.isArray(results)) return []
    const payloads: string[] = []
    for (const r of results) {
      if (!r || r.isValid === false) continue
      const text = typeof r.text === 'string' ? r.text.trim() : ''
      if (!text || text.length > MAX_PAYLOAD_CHARS || payloads.includes(text)) continue
      payloads.push(text)
    }
    return payloads.slice(0, MAX_SYMBOLS)
  } catch {
    return []
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
