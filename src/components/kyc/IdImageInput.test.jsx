import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ resize: vi.fn() }))
vi.mock('../../utils/fileUtils', () => ({ resizeImageToJpeg: (...a) => m.resize(...a) }))

import IdImageInput from './IdImageInput'

const setMediaDevices = (value) =>
    Object.defineProperty(navigator, 'mediaDevices', { value, configurable: true })

const makeStream = () => {
    const stop = vi.fn()
    const track = { stop, getSettings: () => ({ facingMode: 'environment' }) }
    return { stop, stream: { getTracks: () => [track], getVideoTracks: () => [track] } }
}

beforeEach(() => {
    m.resize.mockImplementation(async () => new Blob(['r'], { type: 'image/jpeg' }))
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
    setMediaDevices(undefined)
    vi.restoreAllMocks()
})

describe('IdImageInput', () => {
    it('upload still works: the resized JPEG is handed over', async () => {
        const onChange = vi.fn()
        render(<IdImageInput label="ID front" onChange={onChange} />)
        const file = new File(['abc'], 'front.png', { type: 'image/png' })
        await userEvent.upload(screen.getByLabelText('ID front'), file)
        await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.any(Blob)))
        expect(m.resize).toHaveBeenCalledWith(file, { maxDim: 1600, quality: 0.85 })
        expect(screen.getByRole('img', { name: /ID front preview/ })).toBeInTheDocument()
    })

    it('offers Take photo; a used photo becomes the value and the camera is released', async () => {
        const { stream, stop } = makeStream()
        setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
        const blob = new Blob(['c'], { type: 'image/jpeg' })
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() })
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(blob))
        const onChange = vi.fn()
        render(<IdImageInput label="ID front" onChange={onChange} />)

        await userEvent.click(screen.getByRole('button', { name: /take photo/i }))
        await userEvent.click(await screen.findByRole('button', { name: /^take photo$/i }))
        await userEvent.click(await screen.findByRole('button', { name: /use photo/i }))
        expect(onChange).toHaveBeenCalledWith(blob)
        expect(stop).toHaveBeenCalled()
        // back to the upload view, showing the photo
        expect(screen.getByRole('img', { name: /ID front preview/ })).toBeInTheDocument()
        expect(screen.getByLabelText('ID front')).toBeInTheDocument()
    })

    it('switching to upload stops the camera', async () => {
        const { stream, stop } = makeStream()
        setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
        render(<IdImageInput label="ID front" onChange={vi.fn()} />)
        await userEvent.click(screen.getByRole('button', { name: /take photo/i }))
        await screen.findByRole('button', { name: /^take photo$/i })
        await userEvent.click(screen.getByRole('button', { name: /upload a file instead/i }))
        expect(stop).toHaveBeenCalled()
        expect(screen.getByLabelText('ID front')).toBeInTheDocument()
    })

    it('camera denied: shows a short message and keeps upload working', async () => {
        setMediaDevices({ getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' })) })
        const onChange = vi.fn()
        render(<IdImageInput label="ID front" onChange={onChange} />)
        await userEvent.click(screen.getByRole('button', { name: /take photo/i }))
        expect(await screen.findByText(/camera is not available/i)).toBeInTheDocument()
        await userEvent.upload(screen.getByLabelText('ID front'), new File(['a'], 'f.jpg', { type: 'image/jpeg' }))
        await waitFor(() => expect(onChange).toHaveBeenCalled())
    })

    it('shows a kept photo as a replaceable preview', () => {
        render(<IdImageInput label="ID front" onChange={vi.fn()} value={new Blob(['k'], { type: 'image/jpeg' })} />)
        expect(screen.getByRole('img', { name: /ID front preview/ })).toBeInTheDocument()
        expect(screen.getByLabelText('ID front')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /take photo/i })).toBeInTheDocument()
    })
})
