import type { HealthResponse, ModelsResponse, PredictionResponse, ReadinessResponse } from './api-types'

const baseUrl = (import.meta.env.VITE_API_BASE_URL?.trim() || 'http://127.0.0.1:8000').replace(/\/+$/, '')

const PREDICTION_TIMEOUT_MS = 60_000

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function errorDetail(payload: unknown) {
  if (!payload || typeof payload !== 'object' || !('detail' in payload)) return ''
  if (typeof payload.detail === 'string') return payload.detail
  if (!Array.isArray(payload.detail)) return ''

  return payload.detail
    .flatMap((issue: unknown) =>
      issue && typeof issue === 'object' && 'msg' in issue && typeof issue.msg === 'string'
        ? [issue.msg]
        : [],
    )
    .join(' ')
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(baseUrl + path, {
      ...init,
      headers: { Accept: 'application/json' },
    })
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new ApiError('Could not reach the RoadVision API. Check your connection and try again.', 0)
  }

  const payload: unknown = await response.json().catch(() => undefined)

  // Readiness returns a meaningful state even when the models are unavailable.
  if (path === '/ready' && response.status === 503 && payload && typeof payload === 'object'
    && 'status' in payload && payload.status === 'not_ready'
    && 'models_loaded' in payload && payload.models_loaded === false) {
    return payload as T
  }
  if (!response.ok) {
    const status = response.status
    const detail = errorDetail(payload)
    if (status === 429) {
      const header = response.headers.get('Retry-After') ?? ''
      const seconds = /^\d+$/.test(header) ? Number(header) : undefined
      const retryAfter = seconds && Number.isSafeInteger(seconds) ? seconds : undefined
      const retry = retryAfter ? ` Try again in ${retryAfter} ${retryAfter === 1 ? 'second' : 'seconds'}.` : ' Try again shortly.'
      throw new ApiError((detail || 'Prediction is temporarily limited.') + retry, status, retryAfter)
    }
    if (status === 504) {
      throw new ApiError('The server did not respond in time. Analysis may still be running. Try again later.', status)
    }
    throw new ApiError(detail || `Request failed (HTTP ${status}).`, status)
  }
  if (payload === undefined) {
    throw new ApiError('The RoadVision API returned an invalid JSON response.', response.status)
  }
  return payload as T
}

export const api = {
  health: (signal?: AbortSignal) => request<HealthResponse>('/health', { signal }),
  ready: (signal?: AbortSignal) => request<ReadinessResponse>('/ready', { signal }),
  models: (signal?: AbortSignal) => request<ModelsResponse>('/models', { signal }),
  async predict(file: File, detectionThreshold?: number, signal?: AbortSignal) {
    const body = new FormData()
    body.set('file', file)
    if (detectionThreshold !== undefined) body.set('detection_threshold', String(detectionThreshold))
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(), PREDICTION_TIMEOUT_MS)
    try {
      return await request<PredictionResponse>('/predict', {
        method: 'POST',
        body,
        signal: signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal,
      })
    } catch (error) {
      if (deadline.signal.aborted && !signal?.aborted) {
        throw new ApiError('The prediction request timed out. Analysis may still be running. Try again later.', 408)
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
  },
}
