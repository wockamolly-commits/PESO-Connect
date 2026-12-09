import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import IdCameraCapture from './IdCameraCapture'

const setMediaDevices = (value) =>
    Object.defineProperty(navigator, 'mediaDevices', { value, configurable: true })

const makeStream = (facingMode = 'environment') => {
    const stop = vi.fn()
    const track = { stop, getSettings: () => ({ facingMode }) }
    return { stop, stream: { getTracks: () => [track], getVideoTracks: () => [track] } }
}

const mockCanvas = (blob) => {
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage })
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(blob))
    return { drawImage }
}

afterEach(() => {
    setMediaDevices(undefined)
    vi.restoreAllMocks()
})

describe('IdCameraCapture', () => {
    it('asks for the rear camera at a high resolution', async () => {
        const { stream } = makeStream()
        const getUserMedia = vi.fn().mockResolvedValue(stream)
        setMediaDevices({ getUserMedia })
        render(<IdCameraCapture label="ID front" onUse={vi.fn()} onUnavailable={vi.fn()} />)
        await screen.findByRole('button', { name: /take photo/i })
        expect(getUserMedia).toHaveBeenCalledTimes(1)
        expect(getUserMedia).toHaveBeenCalledWith({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        })
    })

    it('falls back to any camera when the rear-camera request fails', async () => {
        const { stream } = makeStream('user')
        const getUserMedia = vi.fn()
            .mockRejectedValueOnce(Object.assign(new Error('no rear camera'), { name: 'OverconstrainedError' }))
            .mockResolvedValueOnce(stream)
        setMediaDevices({ getUserMedia })
        const { container } = render(<IdCameraCapture label="ID front" onUse={vi.fn()} onUnavailable={vi.fn()} />)
        await screen.findByRole('button', { name: /take photo/i })
        expect(getUserMedia).toHaveBeenNthCalledWith(2, { video: true })
        // a user-facing webcam gets a mirrored preview
        expect(container.querySelector('video').className).toContain('-scale-x-100')
    })

    it('does not mirror the rear-camera preview', async () => {
        const { stream } = makeStream('environment')
        setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
        const { container } = render(<IdCameraCapture label="ID front" onUse={vi.fn()} onUnavailable={vi.fn()} />)
        await screen.findByRole('button', { name: /take photo/i })
        expect(container.querySelector('video').className).not.toContain('-scale-x-100')
        expect(screen.getByTestId('id-frame-guide')).toBeInTheDocument()
    })

    it('does not retry with other constraints after the user denies access', async () => {
        const getUserMedia = vi.fn().mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
        setMediaDevices({ getUserMedia })
        const onUnavailable = vi.fn()
        render(<IdCameraCapture label="ID front" onUse={vi.fn()} onUnavailable={onUnavailable} />)
        await waitFor(() => expect(onUnavailable).toHaveBeenCalled())
        expect(getUserMedia).toHaveBeenCalledTimes(1)
    })

    it('reports unavailable when getUserMedia is missing', async () => {
        setMediaDevices(undefined)
        const onUnavailable = vi.fn()
        render(<IdCameraCapture label="ID front" onUse={vi.fn()} onUnavailable={onUnavailable} />)
        await waitFor(() => expect(onUnavailable).toHaveBeenCalled())
    })

    it('captures a JPEG, offers Retake and Use photo, and hands over the photo', async () => {
        const first = makeStream()
        const second = makeStream()
        const getUserMedia = vi.fn().mockResolvedValueOnce(first.stream).mockResolvedValueOnce(second.stream)
        setMediaDevices({ getUserMedia })
        const blob = new Blob(['x'], { type: 'image/jpeg' })
        const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(blob))
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() })
        const onUse = vi.fn()
        render(<IdCameraCapture label="ID front" onUse={onUse} onUnavailable={vi.fn()} />)

        await userEvent.click(await screen.findByRole('button', { name: /take photo/i }))
        expect(await screen.findByRole('img', { name: /ID front photo/ })).toBeInTheDocument()
        expect(first.stop).toHaveBeenCalled()
        expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85)
        expect(onUse).not.toHaveBeenCalled()

        await userEvent.click(screen.getByRole('button', { name: /retake/i }))
        await screen.findByRole('button', { name: /take photo/i })
        expect(getUserMedia).toHaveBeenCalledTimes(2)

        await userEvent.click(screen.getByRole('button', { name: /take photo/i }))
        await userEvent.click(await screen.findByRole('button', { name: /use photo/i }))
        expect(onUse).toHaveBeenCalledWith(blob)
        expect(second.stop).toHaveBeenCalled()
    })

    it('keeps the long side at 1600 px for a 1920x1080 camera', async () => {
        const { stream } = makeStream()
        setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
        const { drawImage } = mockCanvas(new Blob(['x'], { type: 'image/jpeg' }))
        const { container } = render(<IdCameraCapture label="ID front" onUse={vi.fn()} onUnavailable={vi.fn()} />)
        await screen.findByRole('button', { name: /take photo/i })
        const video = container.querySelector('video')
        Object.defineProperty(video, 'videoWidth', { value: 1920 })
        Object.defineProperty(video, 'videoHeight', { value: 1080 })
        await userEvent.click(screen.getByRole('button', { name: /take photo/i }))
        await screen.findByRole('button', { name: /use photo/i })
        expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 1600, 900)
    })

    it('stops the stream when it is left', async () => {
        const { stream, stop } = makeStream()
        setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
        const { unmount } = render(<IdCameraCapture label="ID front" onUse={vi.fn()} onUnavailable={vi.fn()} />)
        await screen.findByRole('button', { name: /take photo/i })
        unmount()
        expect(stop).toHaveBeenCalled()
    })

    it('under StrictMode a superseded start stops only its own stream', async () => {
        const a = makeStream()
        const b = makeStream()
        let releaseA
        let releaseB
        const getUserMedia = vi.fn()
            .mockImplementationOnce(() => new Promise((r) => { releaseA = () => r(a.stream) }))
            .mockImplementationOnce(() => new Promise((r) => { releaseB = () => r(b.stream) }))
        setMediaDevices({ getUserMedia })
        const { container } = render(
            <StrictMode><IdCameraCapture label="ID front" onUse={vi.fn()} onUnavailable={vi.fn()} /></StrictMode>,
        )
        await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2))
        await act(async () => { releaseA() })
        await act(async () => { releaseB() })
        await screen.findByRole('button', { name: /take photo/i })
        expect(a.stop).toHaveBeenCalled()
        expect(b.stop).not.toHaveBeenCalled()
        expect(container.querySelector('video').srcObject).toBe(b.stream)
    })
})
