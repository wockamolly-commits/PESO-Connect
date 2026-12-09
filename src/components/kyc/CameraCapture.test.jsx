import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CameraCapture from './CameraCapture'

const setMediaDevices = (value) =>
    Object.defineProperty(navigator, 'mediaDevices', { value, configurable: true })

afterEach(() => {
    setMediaDevices(undefined)
    vi.restoreAllMocks()
})

describe('CameraCapture', () => {
    it('shows guidance when getUserMedia fails', async () => {
        setMediaDevices({ getUserMedia: vi.fn().mockRejectedValue(new Error('denied')) })
        const { container } = render(<CameraCapture pose="Raise two fingers." onCapture={vi.fn()} />)
        expect(await screen.findByText(/Allow camera access, or open this page on your phone to continue\./)).toBeInTheDocument()
        expect(container.querySelector('input[type=file]')).toBeNull()
    })

    it('shows guidance when getUserMedia is missing', async () => {
        setMediaDevices(undefined)
        const { container } = render(<CameraCapture pose="Raise two fingers." onCapture={vi.fn()} />)
        expect(await screen.findByText(/Allow camera access, or open this page on your phone to continue\./)).toBeInTheDocument()
        expect(container.querySelector('input[type=file]')).toBeNull()
    })

    it('stops the stream tracks on unmount', async () => {
        const stop = vi.fn()
        const stream = { getTracks: () => [{ stop }] }
        setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue(stream) })
        const { unmount } = render(<CameraCapture pose="Raise two fingers." onCapture={vi.fn()} />)
        await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled())
        await screen.findByRole('button', { name: /take photo/i })
        unmount()
        expect(stop).toHaveBeenCalled()
    })

    it('shows the live stream under StrictMode double mount (cancelled start stops only its own stream)', async () => {
        const stopFirst = vi.fn()
        const stopSecond = vi.fn()
        const first = { id: 'first', getTracks: () => [{ stop: stopFirst }] }
        const second = { id: 'second', getTracks: () => [{ stop: stopSecond }] }
        // The first (cancelled) start resolves before the second, as in Chrome
        // after the permission prompt.
        let releaseFirst
        let releaseSecond
        const getUserMedia = vi.fn()
            .mockImplementationOnce(() => new Promise((r) => { releaseFirst = () => r(first) }))
            .mockImplementationOnce(() => new Promise((r) => { releaseSecond = () => r(second) }))
        setMediaDevices({ getUserMedia })
        const { container } = render(
            <StrictMode><CameraCapture pose="Raise two fingers." onCapture={vi.fn()} /></StrictMode>,
        )
        await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2))
        await act(async () => { releaseFirst() })
        await act(async () => { releaseSecond() })
        await screen.findByRole('button', { name: /take photo/i })
        expect(stopFirst).toHaveBeenCalled()
        expect(stopSecond).not.toHaveBeenCalled()
        expect(container.querySelector('video').srcObject).toBe(second)
    })

    it('stops the stream and calls onCapture with a JPEG blob on capture', async () => {
        const stop = vi.fn()
        setMediaDevices({ getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] }) })
        const blob = new Blob(['x'], { type: 'image/jpeg' })
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() })
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(blob))
        const onCapture = vi.fn()
        render(<CameraCapture pose="Raise two fingers." onCapture={onCapture} />)
        await userEvent.click(await screen.findByRole('button', { name: /take photo/i }))
        await waitFor(() => expect(onCapture).toHaveBeenCalledWith(blob))
        expect(stop).toHaveBeenCalled()
        expect(screen.getByRole('button', { name: /retake/i })).toBeInTheDocument()
    })
})
