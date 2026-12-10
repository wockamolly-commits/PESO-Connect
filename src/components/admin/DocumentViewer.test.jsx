import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DocumentViewer from './DocumentViewer'

const doc = { src: 'https://example.test/storage/v1/object/sign/kyc-documents/u/s/id_front.jpg?token=t', title: 'ID front' }

// jsdom has no layout: give the stage a 1032x632 box (1000x600 after padding)
// and the image a 2000x1000 natural size.
let widthSpy
let heightSpy
beforeEach(() => {
    widthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1064)
    heightSpy = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(664)
})
afterEach(() => {
    widthSpy.mockRestore()
    heightSpy.mockRestore()
})

const loadImage = (w = 2000, h = 1000) => {
    const img = screen.getByAltText('ID front')
    Object.defineProperty(img, 'naturalWidth', { value: w, configurable: true })
    Object.defineProperty(img, 'naturalHeight', { value: h, configurable: true })
    fireEvent.load(img)
    return img
}

describe('DocumentViewer', () => {
    it('renders into document.body, above any admin layout', () => {
        const { container } = render(<div style={{ transform: 'scale(1)' }}><DocumentViewer documentViewer={doc} onClose={vi.fn()} /></div>)
        const dialog = screen.getByRole('dialog', { name: 'ID front' })
        expect(container.contains(dialog)).toBe(false)
        expect(dialog.parentElement).toBe(document.body)
    })

    it('opens the image fitted to the screen, not at natural size', () => {
        render(<DocumentViewer documentViewer={doc} onClose={vi.fn()} />)
        const img = loadImage()
        // fit = min(1, 1000/2000, 600/1000) = 0.5
        expect(img.style.width).toBe('1000px')
        expect(img.style.height).toBe('500px')
        expect(screen.getByText('50%')).toBeInTheDocument()
    })

    it('zooms by changing the real size, and 0 returns to fit', () => {
        render(<DocumentViewer documentViewer={doc} onClose={vi.fn()} />)
        const img = loadImage()
        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
        expect(img.style.width).toBe('1250px')
        fireEvent.click(screen.getByRole('button', { name: 'Actual size' }))
        expect(img.style.width).toBe('2000px')
        fireEvent.keyDown(window, { key: '0' })
        expect(img.style.width).toBe('1000px')
    })

    it('never enlarges a small image past its actual size when fitting', () => {
        render(<DocumentViewer documentViewer={doc} onClose={vi.fn()} />)
        const img = loadImage(400, 300)
        expect(img.style.width).toBe('400px')
    })

    it('closes with Esc, the close button and a click on the background, not on the image', () => {
        const onClose = vi.fn()
        render(<DocumentViewer documentViewer={doc} onClose={onClose} />)
        const img = loadImage()
        fireEvent.click(img)
        expect(onClose).not.toHaveBeenCalled()
        fireEvent.keyDown(window, { key: 'Escape' })
        fireEvent.click(screen.getByRole('button', { name: 'Close' }))
        fireEvent.click(img.parentElement)
        expect(onClose).toHaveBeenCalledTimes(3)
    })

    it('locks page scrolling while open and restores it on close', () => {
        document.body.style.overflow = ''
        const { unmount } = render(<DocumentViewer documentViewer={doc} onClose={vi.fn()} />)
        expect(document.body.style.overflow).toBe('hidden')
        unmount()
        expect(document.body.style.overflow).toBe('')
    })

    it('shows a retry when the image fails to load', () => {
        render(<DocumentViewer documentViewer={doc} onClose={vi.fn()} />)
        fireEvent.error(screen.getByAltText('ID front'))
        fireEvent.click(screen.getByRole('button', { name: /retry/i }))
        expect(screen.getByAltText('ID front')).toBeInTheDocument()
    })

    it('renders nothing without a document', () => {
        render(<DocumentViewer documentViewer={null} onClose={vi.fn()} />)
        expect(screen.queryByRole('dialog')).toBeNull()
    })
})
