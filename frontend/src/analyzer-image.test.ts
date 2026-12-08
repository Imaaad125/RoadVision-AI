import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatImageSize, inspectImage, MAX_IMAGE_BYTES, MAX_SOURCE_BYTES, TARGET_IMAGE_BYTES } from './analyzer-image'

const jpeg = new Uint8Array([0xff, 0xd8, 0xff])
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const text = new TextEncoder()

function uint32(value: number, littleEndian = false) {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value, littleEndian)
  return bytes
}

function pngChunk(type: string, data: Uint8Array<ArrayBuffer> = new Uint8Array(0)) {
  // A browser would validate CRCs. The decoder is stubbed in these header tests.
  return [uint32(data.length), text.encode(type), data, new Uint8Array(4)]
}

function webp(...chunks: Uint8Array<ArrayBuffer>[]) {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 4)
  return [text.encode('RIFF'), uint32(length, true), text.encode('WEBP'), ...chunks]
}

function jpegSegment(marker: number, data: Uint8Array<ArrayBuffer>) {
  const header = new Uint8Array([0xff, marker, 0, 0])
  new DataView(header.buffer).setUint16(2, data.length + 2)
  return [header, data]
}

const decode = vi.fn<() => Promise<void>>()
let width: number
let height: number

class BrowserImage {
  src = ''
  naturalWidth = width
  naturalHeight = height
  decode = decode
  removeAttribute = vi.fn()
}

beforeEach(() => {
  width = 500
  height = 400
  decode.mockReset().mockResolvedValue(undefined)
  vi.stubGlobal('Image', BrowserImage)
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:road-image')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('inspectImage', () => {
  it.each([
    [new File([jpeg], 'road.jpg', { type: 'image/jpeg' }), 'JPEG'],
    [new File([png], 'road.png', { type: 'image/png' }), 'PNG'],
    [new File(webp(), 'road.webp', { type: 'image/webp' }), 'WebP'],
  ])('provides the file, dimensions, format and owned preview URL for %s', async (file, format) => {
    await expect(inspectImage(file)).resolves.toEqual({
      file, format, width: 500, height: 400, url: 'blob:road-image',
    })
    expect(URL.createObjectURL).toHaveBeenCalledWith(file)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  })

  it.each(['', 'application/octet-stream', 'image/png', 'image/heic'])(
    'uses the same correctly typed preview and upload file when the picker reports %j',
    async (type) => {
      const file = new File([jpeg], 'road.heic', { type })
      const result = await inspectImage(file)
      expect(result.format).toBe('JPEG')
      expect(result.file).toMatchObject({ name: 'road.jpg', type: 'image/jpeg' })
      expect(await result.file.arrayBuffer()).toEqual(await file.arrayBuffer())
      expect(URL.createObjectURL).toHaveBeenCalledExactlyOnceWith(result.file)
    },
  )

  it('rejects empty and oversized files before decoding', async () => {
    await expect(inspectImage(new File([], 'road.jpg'))).rejects.toThrow('empty')
    const large = new File([new Uint8Array(MAX_SOURCE_BYTES + 1)], 'large.jpg')
    await expect(inspectImage(large)).rejects.toThrow('64 MiB')
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(decode).not.toHaveBeenCalled()
  })

  it('rejects unsupported bytes even when the file claims to be a PNG', async () => {
    const gif = new File(['GIF89a'], 'fake.png', { type: 'image/png' })
    await expect(inspectImage(gif)).rejects.toThrow('Choose a JPEG, PNG or WebP')
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('rejects animated PNG and WebP before browser decoding', async () => {
    const frames = new Uint8Array(8)
    new DataView(frames.buffer).setUint32(0, 2)
    const apng = new File([
      png, ...pngChunk('acTL', frames), ...pngChunk('IDAT'),
    ], 'animated.png', { type: 'image/apng' })
    const frame = [text.encode('ANMF'), uint32(0, true)]
    const animatedWebp = new File(webp(...frame, ...frame), 'animated.webp', { type: 'image/webp' })
    await expect(inspectImage(apng)).rejects.toThrow('Animated images')
    await expect(inspectImage(animatedWebp)).rejects.toThrow('Animated images')
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('rejects an APNG with one animation frame and a separate default image', async () => {
    const frames = new Uint8Array(8)
    new DataView(frames.buffer).setUint32(0, 1)
    const apng = new File([
      png, ...pngChunk('acTL', frames), ...pngChunk('IDAT'),
      ...pngChunk('fcTL', new Uint8Array(26)),
    ], 'animated.png', { type: 'image/png' })
    await expect(inspectImage(apng)).rejects.toThrow('Animated images')
  })

  it('keeps a compatible image at the size and pixel limits unchanged', async () => {
    width = 5000
    height = 5000
    const file = new File([jpeg, new Uint8Array(TARGET_IMAGE_BYTES - jpeg.length)], 'road.jpg')
    await expect(inspectImage(file)).resolves.toMatchObject({ file, width, height })
  })

  function mockCanvas(sizes: number[]) {
    const drawImage = vi.fn()
    const canvas = {
      width: 0, height: 0,
      getContext: () => ({ drawImage, fillRect: vi.fn() }),
      toBlob: vi.fn((callback: (blob: Blob) => void, _type: string, _quality: number) => {
        callback(new Blob([new Uint8Array(sizes.shift() ?? 1)], { type: 'image/jpeg' }))
      }),
    }
    vi.stubGlobal('document', { createElement: () => canvas })
    return { drawImage, encode: canvas.toBlob }
  }

  it('re-encodes a small JPEG with an MPF segment beyond the first 256 bytes', async () => {
    const { drawImage } = mockCanvas([100])
    const source = new File([
      jpeg.slice(0, 2),
      ...jpegSegment(0xe1, new Uint8Array(400)),
      ...jpegSegment(0xe2, text.encode('MPF\0')),
      ...jpegSegment(0xda, new Uint8Array(0)),
    ], 'IMG_1234.JPG', { type: 'image/jpeg' })

    const result = await inspectImage(source)
    expect(result.file).toMatchObject({ name: 'IMG_1234.jpg', type: 'image/jpeg', size: 100 })
    expect(result.originalSize).toBe(source.size)
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(expect.any(BrowserImage), 0, 0, 500, 400)
    expect(URL.createObjectURL).toHaveBeenLastCalledWith(result.file)
    expect(URL.revokeObjectURL).toHaveBeenCalledOnce()
  })

  it('preserves a JPEG with an ICC profile and incidental MPF text in EXIF', async () => {
    const source = new File([
      jpeg.slice(0, 2),
      ...jpegSegment(0xe1, text.encode('Exif\0\0MPF\0')),
      ...jpegSegment(0xe2, text.encode('ICC_PROFILE\0')),
      ...jpegSegment(0xda, new Uint8Array(0)),
    ], 'road.jpg', { type: 'image/jpeg' })

    await expect(inspectImage(source)).resolves.toMatchObject({ file: source })
    expect(URL.createObjectURL).toHaveBeenCalledExactlyOnceWith(source)
  })

  it('compresses a 30 MiB photo before reducing resolution and leaves the source intact', async () => {
    const { drawImage, encode } = mockCanvas([TARGET_IMAGE_BYTES + 1, TARGET_IMAGE_BYTES - 1])
    const file = new File([jpeg, new Uint8Array(30 * 1024 ** 2)], 'road.jpg', { type: 'image/jpeg' })
    const onCompress = vi.fn()
    const result = await inspectImage(file, undefined, onCompress)

    expect(onCompress).toHaveBeenCalledOnce()
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(expect.any(BrowserImage), 0, 0, 500, 400)
    expect(encode.mock.calls.map(([, , quality]) => quality)).toEqual([0.92, 0.84])
    expect(result.file.size).toBeLessThan(TARGET_IMAGE_BYTES)
    expect(result.file).not.toBe(file)
    expect(result.originalSize).toBe(file.size)
  })

  it('uses oriented portrait dimensions to fit a high-resolution image within 25 megapixels', async () => {
    width = 6000
    height = 8000
    const { drawImage } = mockCanvas([100])
    const result = await inspectImage(new File([jpeg], 'portrait.jpg'))
    expect(result.width * result.height).toBeLessThanOrEqual(25_000_000)
    expect(result.width / result.height).toBeCloseTo(0.75, 3)
    expect(drawImage).toHaveBeenCalledWith(expect.any(BrowserImage), 0, 0, result.width, result.height)
  })

  it('converts a browser-decodable AVIF to JPEG', async () => {
    mockCanvas([100])
    const source = new File([uint32(16), 'ftypavif', uint32(0)], 'road.avif', { type: 'image/avif' })
    const result = await inspectImage(source)
    expect(result.file).toMatchObject({ name: 'road.jpg', type: 'image/jpeg', size: 100 })
  })

  it.each([
    ['mif1', 'heic', 'image/heic'],
    ['mif1', 'mif1', 'image/heif'],
  ])('decodes %s/%s with the detected MIME and returns a JPEG upload', async (major, compatible, mime) => {
    mockCanvas([100])
    const source = new File([uint32(20), 'ftyp', major, uint32(0), compatible], 'road.jpg', { type: 'image/jpeg' })

    const result = await inspectImage(source)
    expect(URL.createObjectURL).toHaveBeenNthCalledWith(1, expect.objectContaining({ type: mime }))
    expect(result.file).toMatchObject({ name: 'road.jpg', type: 'image/jpeg', size: 100 })
    expect(URL.createObjectURL).toHaveBeenLastCalledWith(result.file)
  })

  it('gives JPEG export instructions when the browser cannot decode HEIC', async () => {
    decode.mockRejectedValue(new Error('No HEIC decoder'))
    const source = new File([uint32(16), 'ftypheic', uint32(0)], 'road.heic')
    await expect(inspectImage(source)).rejects.toThrow('Export it as JPEG')
  })

  it('gives JPEG export instructions when the browser decodes HEIC but cannot encode it', async () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
    const source = new File([uint32(16), 'ftypheic', uint32(0)], 'road.heic')
    await expect(inspectImage(source)).rejects.toThrow('Export it as JPEG')
    expect(URL.revokeObjectURL).toHaveBeenCalledOnce()
  })

  it('releases the preview URL if the browser rejects the image', async () => {
    decode.mockRejectedValue(new DOMException('Decode failed', 'EncodingError'))
    await expect(inspectImage(new File([jpeg], 'corrupt.jpg'))).rejects.toThrow('could not be opened')
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:road-image')
  })

  it('releases the preview URL promptly when an in-flight decode is cancelled', async () => {
    let markStarted!: () => void
    const started = new Promise<void>((resolve) => { markStarted = resolve })
    decode.mockImplementation(() => {
      markStarted()
      return new Promise(() => {})
    })
    const controller = new AbortController()
    const pending = inspectImage(new File([jpeg], 'road.jpg'), controller.signal)
    await started
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:road-image')
  })

  it('stops before reading or creating a URL when selection has already been cancelled', async () => {
    const file = new File([jpeg], 'road.jpg')
    const read = vi.spyOn(file, 'arrayBuffer')
    await expect(inspectImage(file, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
    expect(read).not.toHaveBeenCalled()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })
})

describe('formatImageSize', () => {
  it.each([[1, '1 byte'], [64, '64 bytes'], [1536, '1.5 KiB'], [MAX_IMAGE_BYTES, '10.00 MiB']])(
    'formats %i bytes for the preview', (bytes, label) => {
      expect(formatImageSize(bytes)).toBe(label)
    },
  )
})
