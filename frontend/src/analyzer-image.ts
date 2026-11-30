const BYTES_PER_KIB = 1024
const BYTES_PER_MIB = BYTES_PER_KIB ** 2

export const MAX_IMAGE_BYTES = 10 * BYTES_PER_MIB
export const MAX_IMAGE_PIXELS = 25_000_000

const types = {
  JPEG: 'image/jpeg',
  PNG: 'image/png',
  WebP: 'image/webp',
} as const

type ImageFormat = keyof typeof types

export interface AnalyzerImage {
  file: File
  width: number
  height: number
  format: ImageFormat
  url: string
}

function matchesAscii(bytes: Uint8Array, offset: number, text: string) {
  for (let index = 0; index < text.length; index++) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false
  }
  return true
}

function identifyFormat(bytes: Uint8Array): ImageFormat | undefined {
  if ([0xff, 0xd8, 0xff].every((byte, index) => bytes[index] === byte)) return 'JPEG'
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    .every((byte, index) => bytes[index] === byte)) return 'PNG'
  if (matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WEBP')) return 'WebP'
}

function hasMultiplePngFrames(bytes: Uint8Array, view: DataView) {
  let frames = 0
  let firstFrameBeforeImageData = false

  // The PNG signature is followed by length, type, data and CRC for each chunk.
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset)
    const next = offset + 12 + length
    if (next > bytes.length) break
    const typeOffset = offset + 4
    if (matchesAscii(bytes, typeOffset, 'acTL') && length === 8) {
      frames = view.getUint32(offset + 8)
    } else if (matchesAscii(bytes, typeOffset, 'fcTL') && length === 26) {
      firstFrameBeforeImageData = true
    } else if (matchesAscii(bytes, typeOffset, 'IDAT')) {
      // Without an fcTL before IDAT, the default image is an additional frame.
      return frames > 1 || (frames === 1 && !firstFrameBeforeImageData)
    }
    offset = next
  }
  return false
}

function hasMultipleWebPFrames(bytes: Uint8Array, view: DataView) {
  let frames = 0
  const end = Math.min(view.getUint32(4, true) + 8, bytes.length)

  // RIFF chunks have little-endian lengths and padding to an even byte boundary.
  for (let offset = 12; offset + 8 <= end;) {
    const length = view.getUint32(offset + 4, true)
    const next = offset + 8 + length + (length % 2)
    if (next > end) break
    if (matchesAscii(bytes, offset, 'ANMF')) {
      frames++
      if (frames > 1) return true
    }
    offset = next
  }
  return false
}

async function decodeDimensions(url: string, signal?: AbortSignal) {
  const image = new Image()
  let onAbort: (() => void) | undefined

  try {
    image.src = url
    if (signal) {
      const cancelled = new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason)
        signal.addEventListener('abort', onAbort, { once: true })
      })
      await Promise.race([image.decode(), cancelled])
    } else {
      await image.decode()
    }
    signal?.throwIfAborted()

    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height) throw new Error('Missing image dimensions.')
    return { width, height }
  } catch {
    signal?.throwIfAborted()
    throw new Error('This image could not be opened. Choose a valid JPEG, PNG or WebP file.')
  } finally {
    if (onAbort) signal?.removeEventListener('abort', onAbort)
    image.removeAttribute('src')
  }
}

/** The caller owns the returned URL and must revoke it when the preview is no longer needed. */
export async function inspectImage(file: File, signal?: AbortSignal): Promise<AnalyzerImage> {
  signal?.throwIfAborted()
  if (file.size === 0) throw new Error('The selected image is empty.')
  if (file.size > MAX_IMAGE_BYTES) throw new Error('Choose an image no larger than 10 MiB.')

  const data = await file.arrayBuffer()
  signal?.throwIfAborted()
  const bytes = new Uint8Array(data)
  const format = identifyFormat(bytes)
  if (!format) throw new Error('Choose a JPEG, PNG or WebP image.')

  const mime = types[format]
  const isUnspecified = file.type === '' || file.type === 'application/octet-stream'
  const isPng = format === 'PNG' && file.type === 'image/apng'
  if (!isUnspecified && file.type !== mime && !isPng) {
    throw new Error('The image content does not match its file type. Choose a JPEG, PNG or WebP image.')
  }

  const view = new DataView(data)
  if ((format === 'PNG' && hasMultiplePngFrames(bytes, view))
    || (format === 'WebP' && hasMultipleWebPFrames(bytes, view))) {
    throw new Error('Animated images are not supported. Choose a still image.')
  }

  const url = URL.createObjectURL(file.type === mime ? file : file.slice(0, file.size, mime))
  try {
    const { width, height } = await decodeDimensions(url, signal)
    signal?.throwIfAborted()
    if (width * height > MAX_IMAGE_PIXELS) {
      throw new Error('Choose an image no larger than 25 megapixels.')
    }
    return { file, width, height, format, url }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

export function formatImageSize(bytes: number) {
  if (bytes >= BYTES_PER_MIB) return `${(bytes / BYTES_PER_MIB).toFixed(2)} MiB`
  if (bytes >= BYTES_PER_KIB) return `${(bytes / BYTES_PER_KIB).toFixed(1)} KiB`
  return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`
}
