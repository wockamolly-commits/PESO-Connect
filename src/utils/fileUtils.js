/**
 * Compress images (resize + JPEG encode) or read non-image files as Base64 data URLs.
 * Used for certificate files that are still stored as Base64.
 */
export const compressAndEncode = (file) => {
    return new Promise((resolve, reject) => {
        if (!file) return resolve('')

        if (!file.type.startsWith('image/')) {
            if (file.size > 5 * 1024 * 1024) {
                return reject(new Error('PDF must be under 5MB.'))
            }
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result)
            reader.onerror = (err) => reject(err)
            reader.readAsDataURL(file)
            return
        }

        const img = new Image()
        const url = URL.createObjectURL(file)

        img.onload = () => {
            URL.revokeObjectURL(url)
            const MAX_DIM = 800
            let { width, height } = img

            if (width > MAX_DIM || height > MAX_DIM) {
                if (width > height) {
                    height = Math.round(height * (MAX_DIM / width))
                    width = MAX_DIM
                } else {
                    width = Math.round(width * (MAX_DIM / height))
                    height = MAX_DIM
                }
            }

            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const ctx = canvas.getContext('2d')
            ctx.drawImage(img, 0, 0, width, height)
            const dataUrl = canvas.toDataURL('image/jpeg', 0.6)
            resolve(dataUrl)
        }

        img.onerror = () => {
            URL.revokeObjectURL(url)
            reject(new Error('Failed to load image for compression.'))
        }

        img.src = url
    })
}

/**
 * Downscale an image (File or Blob) so its long side is at most maxDim and
 * re-encode it as JPEG. Drawing to a canvas drops EXIF/GPS metadata.
 * Resolves with a JPEG Blob.
 */
export const resizeImageToJpeg = (source, { maxDim = 1600, quality = 0.85 } = {}) => {
    return new Promise((resolve, reject) => {
        const img = new Image()
        const url = URL.createObjectURL(source)

        img.onload = () => {
            URL.revokeObjectURL(url)
            let { width, height } = img
            const scale = Math.min(1, maxDim / Math.max(width, height))
            width = Math.max(1, Math.round(width * scale))
            height = Math.max(1, Math.round(height * scale))

            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const ctx = canvas.getContext('2d')
            if (!ctx) return reject(new Error('Image processing is not available in this browser.'))
            ctx.drawImage(img, 0, 0, width, height)
            canvas.toBlob(
                (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode image.'))),
                'image/jpeg',
                quality,
            )
        }

        img.onerror = () => {
            URL.revokeObjectURL(url)
            reject(new Error('Could not read that image. Please choose a JPEG or PNG file.'))
        }

        img.src = url
    })
}
