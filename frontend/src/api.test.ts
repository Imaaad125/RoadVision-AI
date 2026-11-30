import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './api'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('RoadVision API client', () => {
  it('returns the model-unavailable readiness response on HTTP 503', async () => {
    const readiness = { status: 'not_ready', models_loaded: false }
    const fetchMock = vi.fn().mockResolvedValue(Response.json(readiness, { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(api.ready()).resolves.toEqual(readiness)
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/ready$/), expect.anything())
  })

  it('sends the selected image and optional threshold as multipart fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ detail: 'Inference models are not ready.' }, { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)
    const image = new File(['sample'], 'road.jpg', { type: 'image/jpeg' })
    const controller = new AbortController()
    const { signal } = controller

    await expect(api.predict(image, 0.3, signal)).rejects.toMatchObject({
      status: 503,
      message: 'Inference models are not ready.',
    })

    const [[url, request]] = fetchMock.mock.calls
    expect(url).toMatch(/\/predict$/)
    expect(request.method).toBe('POST')
    expect(request.signal.aborted).toBe(false)
    controller.abort()
    expect(request.signal.aborted).toBe(true)
    expect(request.headers).toEqual({ Accept: 'application/json' })
    expect(request.body.get('file')).toBe(image)
    expect(request.body.get('detection_threshold')).toBe('0.3')
  })

  it('surfaces FastAPI validation errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      detail: [{ loc: ['body', 'file'], msg: 'Field required', type: 'missing' }],
    }, { status: 422 })))

    await expect(api.predict(new File([], 'road.jpg'))).rejects.toMatchObject({
      status: 422,
      message: 'Field required',
    })
  })

  it('surfaces connectivity failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(api.health()).rejects.toMatchObject({ status: 0, name: 'ApiError' })
  })

  it.each([
    ['The analyzer is busy.', '2'],
    ['Prediction rate limit reached.', '47'],
  ])('shows the `%s` response with its retry delay', async (detail, retryAfter) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail }, {
      status: 429,
      headers: { 'Retry-After': retryAfter },
    })))
    await expect(api.predict(new File([], 'road.jpg'))).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: Number(retryAfter),
      message: `${detail} Try again in ${retryAfter} seconds.`,
    })
  })

  it('stops waiting for a prediction after 60 seconds and discloses continuing server work', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
    })))
    const response = expect(api.predict(new File([], 'road.jpg'))).rejects.toMatchObject({
      status: 408,
      message: expect.stringContaining('Analysis may still be running'),
    })
    await vi.advanceTimersByTimeAsync(60_000)
    await response
  })
})
