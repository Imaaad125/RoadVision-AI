const BYTES_PER_KIB = 1024
const BYTES_PER_MIB = BYTES_PER_KIB ** 2

export const MAX_IMAGE_BYTES = 10 * BYTES_PER_MIB
export const TARGET_IMAGE_BYTES = 5 * BYTES_PER_MIB
export const MAX_SOURCE_BYTES = 64 * BYTES_PER_MIB
const MAX_SOURCE_PIXELS = 70_000_000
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
  originalSize?: number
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

function hasMpfSegment(bytes: Uint8Array, view: DataView) {
  // MPF uses an APP2 segment in the primary JPEG header, before the image scan.
  for (let offset = 2; offset < bytes.length && bytes[offset] === 0xff;) {
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xda || marker === 0xd9) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 2 > bytes.length) break

    const length = view.getUint16(offset)
    if (length < 2 || offset + length > bytes.length) break
    if (marker === 0xe2 && length >= 6 && matchesAscii(bytes, offset + 2, 'MPF\0')) return true
    offset += length
  }
  return false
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

function conversionMime(bytes: Uint8Array) {
  if (matchesAscii(bytes, 0, 'BM')) return 'image/bmp'
  if (matchesAscii(bytes, 4, 'ftyp')) {
    const end = Math.min(bytes.length, new DataView(bytes.buffer).getUint32(0))
    const brands = [8, ...Array.from({ length: Math.max(0, Math.floor((end - 16) / 4)) },
      (_, index) => 16 + index * 4)]
    if (brands.some((offset) => matchesAscii(bytes, offset, 'avif'))) return 'image/avif'
    if (brands.some((offset) => ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs']
      .some((brand) => matchesAscii(bytes, offset, brand)))) return 'image/heic'
    if (brands.some((offset) => ['mif1', 'msf1'].some((brand) => matchesAscii(bytes, offset, brand)))) return 'image/heif'
  }
}

function uploadFile(file: File, format: ImageFormat) {
  const mime = types[format]
  if (file.type === mime) return file
  const extension = { JPEG: 'jpg', PNG: 'png', WebP: 'webp' }[format]
  const matchesExtension = format === 'JPEG' ? /\.jpe?g$/i.test(file.name) : file.name.toLowerCase().endsWith('.' + extension)
  const name = matchesExtension ? file.name : file.name.replace(/\.[^.]+$/, '') + '.' + extension
  return new File([file], name, { type: mime, lastModified: file.lastModified })
}

async function decodeImage(image: HTMLImageElement, signal?: AbortSignal) {
  let onAbort: (() => void) | undefined
  try {
    if (!signal) return await image.decode()
    signal.throwIfAborted()
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => reject(signal.reason)
      signal.addEventListener('abort', onAbort, { once: true })
    })
    await Promise.race([image.decode(), cancelled])
  } finally {
    if (onAbort) signal?.removeEventListener('abort', onAbort)
  }
}

async function compress(image: HTMLImageElement, signal?: AbortSignal) {
  const { naturalWidth, naturalHeight } = image
  let scale = Math.min(1, Math.sqrt(MAX_IMAGE_PIXELS / (naturalWidth * naturalHeight)), 8192 / Math.max(naturalWidth, naturalHeight))
  const canvas = document.createElement('canvas')
  try {
    for (let attempt = 0; attempt < 7; attempt++) {
      signal?.throwIfAborted()
      canvas.width = Math.max(1, Math.floor(naturalWidth * scale))
      canvas.height = Math.max(1, Math.floor(naturalHeight * scale))
      try {
        const context = canvas.getContext('2d', { alpha: false })
        if (!context) throw new Error('Canvas unavailable')
        context.fillStyle = '#fff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.imageSmoothingQuality = 'high'
        // HTMLImageElement decoding and drawImage honor the source image orientation.
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        for (const quality of [0.92, 0.84, 0.76, 0.68]) {
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
          signal?.throwIfAborted()
          if (!blob?.size || blob.type !== 'image/jpeg') break
          if (blob.size < TARGET_IMAGE_BYTES) return { blob, width: canvas.width, height: canvas.height }
        }
      } catch {
        signal?.throwIfAborted()
        // Some mobile browsers impose a smaller canvas limit.
      }
      scale *= 0.8
    }
    throw new Error('Could not prepare this image under 5 MiB. Export a smaller JPEG and try again.')
  } finally {
    canvas.width = canvas.height = 1
  }
}

/** The caller owns the returned URL and must revoke it when the preview is no longer needed. */
export async function inspectImage(file: File, signal?: AbortSignal,
  onCompress?: () => void): Promise<AnalyzerImage> {
  signal?.throwIfAborted()
  if (!file.size) throw new Error('The selected image is empty.')
  if (file.size > MAX_SOURCE_BYTES) throw new Error('Choose a photo no larger than 64 MiB.')

  const header = new Uint8Array(await file.slice(0, 256).arrayBuffer())
  signal?.throwIfAborted()
  const format = identifyFormat(header)
  const mime = format ? types[format] : conversionMime(header)
  const heif = /^image\/hei[cf]$/.test(mime ?? file.type) || (!mime && /\.hei[cf]$/i.test(file.name))
  const heifHelp = 'This browser could not open the HEIC/HEIF photo. Export it as JPEG and upload that copy. On iPhone, save the photo to Files, then touch and hold it and choose Quick Actions → Convert Image → JPEG.'
  if (!mime) throw new Error(heif ? heifHelp : 'Choose a JPEG, PNG or WebP photo, or a supported AVIF, BMP or HEIC/HEIF photo.')

  const fitsUploadTarget = file.size <= TARGET_IMAGE_BYTES
  let hasAuxiliaryImages = false
  if (format === 'PNG' || format === 'WebP' || (format === 'JPEG' && fitsUploadTarget)) {
    const data = await file.arrayBuffer()
    signal?.throwIfAborted()
    const bytes = new Uint8Array(data)
    const view = new DataView(data)
    if (format === 'JPEG') {
      hasAuxiliaryImages = hasMpfSegment(bytes, view)
    } else {
      const animated = format === 'PNG' ? hasMultiplePngFrames(bytes, view) : hasMultipleWebPFrames(bytes, view)
      if (animated) throw new Error('Animated images are not supported. Choose a still image.')
    }
  }

  const image = new Image()
  const source = format ? uploadFile(file, format) : new File([file], file.name, { type: mime })
  const url = URL.createObjectURL(source)
  let keepUrl = false
  try {
    image.src = url
    try {
      await decodeImage(image, signal)
      signal?.throwIfAborted()
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('Missing dimensions')
    } catch {
      signal?.throwIfAborted()
      throw new Error(heif ? heifHelp : 'This image could not be opened. It may be corrupt or unsupported by this browser.')
    }

    const { naturalWidth: width, naturalHeight: height } = image
    if (width * height > MAX_SOURCE_PIXELS) throw new Error('Choose a photo no larger than 70 megapixels.')
    if (format && fitsUploadTarget && !hasAuxiliaryImages && width * height <= MAX_IMAGE_PIXELS) {
      keepUrl = true
      return { file: source, width, height, format, url }
    }

    onCompress?.()
    let processed: Awaited<ReturnType<typeof compress>>
    try {
      processed = await compress(image, signal)
    } catch (error) {
      signal?.throwIfAborted()
      if (heif) throw new Error(heifHelp)
      throw error
    }
    const converted = new File([processed.blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
    return {
      file: converted, width: processed.width, height: processed.height, format: 'JPEG',
      originalSize: file.size, url: URL.createObjectURL(converted),
    }
  } finally {
    image.removeAttribute('src')
    if (!keepUrl) URL.revokeObjectURL(url)
  }
}

export function formatImageSize(bytes: number) {
  if (bytes >= BYTES_PER_MIB) return `${(bytes / BYTES_PER_MIB).toFixed(2)} MiB`
  if (bytes >= BYTES_PER_KIB) return `${(bytes / BYTES_PER_KIB).toFixed(1)} KiB`
  return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`
}
