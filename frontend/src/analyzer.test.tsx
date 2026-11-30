// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Analyzer } from './analyzer'
import { inspectImage } from './analyzer-image'
import type { PredictionResponse } from './api-types'
import { App } from './app'

vi.mock('./analyzer-image', { spy: true })

const inspect = vi.mocked(inspectImage)
const testResponse: PredictionResponse = {
  schema_version: '1.0',
  project: 'RoadVision AI',
  image: { width: 640, height: 480, mode: 'RGB' },
  classification: {
    model: 'Test classification model',
    predicted_classes: ['NO_DAMAGE'],
    damage_predicted: false,
    no_damage_predicted: true,
    class_scores: [],
    scores_calibrated: false,
  },
  detection: {
    model: 'Test detection model',
    display_threshold: 0.65,
    bbox_format: 'xyxy',
    coordinate_space: 'EXIF-oriented RGB input pixels',
    detection_count: 0,
    detected_classes: [],
    class_counts: { D00: 0, D10: 0, D20: 0, D40: 0 },
    detections: [],
  },
  agreement: {
    damage_presence_agreement: true,
    class_set_agreement: true,
    classification_only_classes: [],
    detection_only_classes: [],
  },
  summary: {
    status: 'no_damage_indicated',
    requires_review: false,
    safety_verified: false,
    disclaimer: 'Test fixture only',
  },
  performance: { device: 'cpu', classification_seconds: 0, detection_seconds: 0, total_seconds: 0 },
}

const fetchMock = vi.fn<typeof fetch>()
const revokeObjectURL = vi.fn()

function ready() {
  return Response.json({ status: 'ready', models_loaded: true, device: 'cpu' })
}

function unavailable() {
  return Response.json({ status: 'not_ready', models_loaded: false }, { status: 503 })
}

function roadFile(name = 'road.png') {
  return new File(['test image'], name, { type: 'image/png' })
}

function imageInfo(file: File) {
  return { file, url: `blob:${file.name}`, width: 640, height: 480, format: 'PNG' as const }
}

function renderAnalyzer() {
  const onResult = vi.fn()
  render(<MemoryRouter initialEntries={['/analyzer']}>
    <Routes>
      <Route path="/analyzer" element={<Analyzer onResult={onResult} />} />
      <Route path="/results" element={<h1>Results destination</h1>} />
    </Routes>
  </MemoryRouter>)
  return onResult
}

function fileInput() {
  return screen.getByLabelText('Road image file') as HTMLInputElement
}

function selectFile(file: File) {
  fireEvent.change(fileInput(), { target: { files: [file] } })
}

function analyzeButton() {
  return screen.getByRole('button', { name: /analyze image|analyzing image/i }) as HTMLButtonElement
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => { resolve = settle })
  return { promise, resolve }
}

beforeEach(() => {
  inspect.mockReset()
  inspect.mockImplementation(async (file) => imageInfo(file))
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revokeObjectURL })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('Analyzer', () => {
  it('gates submission on readiness, retries the connection, and sends the chosen threshold and original file', async () => {
    fetchMock.mockResolvedValueOnce(unavailable())
      .mockResolvedValueOnce(ready())
      .mockResolvedValueOnce(Response.json(testResponse))
    const onResult = renderAnalyzer()
    await screen.findByText(/models unavailable/i)

    const file = roadFile()
    const browse = screen.getByRole('button', { name: 'Browse files' })
    const openFilePicker = vi.spyOn(fileInput(), 'click')
    fireEvent.click(browse)
    expect(openFilePicker).toHaveBeenCalledOnce()
    selectFile(file)
    await screen.findByText(file.name)
    expect(screen.getByText(/640 × 480 px · 10 bytes · PNG/)).toBeTruthy()
    expect(analyzeButton().disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /retry connection/i }))
    await waitFor(() => expect(analyzeButton().disabled).toBe(false))
    const threshold = screen.getByRole('slider', { name: /detection threshold/i }) as HTMLInputElement
    expect(threshold.valueAsNumber).toBe(0.30)
    expect(Number(threshold.min)).toBe(0.05)
    expect(Number(threshold.max)).toBe(1.0)
    fireEvent.change(threshold, { target: { value: '0.65' } })
    expect(screen.getByText('65%')).toBeTruthy()

    fireEvent.click(analyzeButton())
    await screen.findByRole('heading', { name: 'Results destination' })
    expect(onResult).toHaveBeenCalledOnce()
    expect(onResult).toHaveBeenCalledWith({
      result: testResponse,
      image: { file, width: 640, height: 480, format: 'PNG' },
    })
    const [url, options] = fetchMock.mock.calls[2]
    expect(url).toMatch(/\/predict$/)
    expect(options?.method).toBe('POST')
    const body = options?.body as FormData
    expect(body.get('file')).toBe(file)
    expect(body.get('detection_threshold')).toBe('0.65')
  })

  it('handles drag-and-drop, rejects a replacement error, and clears the selection on removal', async () => {
    fetchMock.mockResolvedValue(ready())
    renderAnalyzer()
    const file = roadFile('dropped-road.png')
    fireEvent.drop(screen.getByText(/drag and drop your image/i), {
      dataTransfer: { files: [file], types: ['Files'] },
    })
    await screen.findByText(file.name)
    await waitFor(() => expect(analyzeButton().disabled).toBe(false))

    const badFile = roadFile('bad-road.png')
    inspect.mockRejectedValueOnce(new Error('The selected image is invalid.'))
    const replace = screen.getByRole('button', { name: 'Replace image' })
    const openFilePicker = vi.spyOn(fileInput(), 'click')
    fireEvent.click(replace)
    expect(openFilePicker).toHaveBeenCalledOnce()
    selectFile(badFile)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('The selected image is invalid.'))
    expect(analyzeButton().disabled).toBe(true)
    expect(screen.queryByText(file.name)).toBeNull()

    selectFile(file)
    await screen.findByText(file.name)
    fireEvent.click(screen.getByRole('button', { name: 'Remove image' }))
    expect(screen.queryByText(file.name)).toBeNull()
    expect(analyzeButton().disabled).toBe(true)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:dropped-road.png')
  })

  it('keeps the chosen file and threshold after a prediction failure so the user can retry', async () => {
    const prediction = deferred<Response>()
    fetchMock.mockResolvedValueOnce(ready())
      .mockReturnValueOnce(prediction.promise)
      .mockResolvedValueOnce(Response.json(testResponse))
    const onResult = renderAnalyzer()
    const file = roadFile()
    selectFile(file)
    await waitFor(() => expect(analyzeButton().disabled).toBe(false))

    fireEvent.click(analyzeButton())
    await waitFor(() => expect(screen.queryAllByText(/analyzing/i).length).toBeGreaterThan(0))
    expect(screen.getByRole('slider', { name: /detection threshold/i })).toHaveProperty('disabled', true)
    prediction.resolve(Response.json({ detail: 'Image analysis failed. Please try again.' }, { status: 500 }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Image analysis failed.'))
    expect(screen.getByText(file.name)).toBeTruthy()
    expect(onResult).not.toHaveBeenCalled()

    fireEvent.click(analyzeButton())
    await screen.findByRole('heading', { name: 'Results destination' })
    expect(onResult).toHaveBeenCalledOnce()
    for (const [, options] of fetchMock.mock.calls.slice(1)) {
      const body = options?.body as FormData
      expect(body.get('file')).toBe(file)
      expect(body.get('detection_threshold')).toBe('0.3')
    }
  })

  it('requires a new readiness check when the models become unavailable during submission', async () => {
    fetchMock.mockResolvedValueOnce(ready())
      .mockResolvedValueOnce(Response.json({ detail: 'Inference models are not ready.' }, { status: 503 }))
      .mockResolvedValueOnce(ready())
    const onResult = renderAnalyzer()
    const file = roadFile()
    selectFile(file)
    await waitFor(() => expect(analyzeButton().disabled).toBe(false))

    fireEvent.click(analyzeButton())
    await screen.findByText('Inference models are not ready.')
    expect(screen.getByText('Inference models unavailable')).toBeTruthy()
    expect(analyzeButton().disabled).toBe(true)
    expect(onResult).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /retry connection/i }))
    await waitFor(() => expect(analyzeButton().disabled).toBe(false))
    expect(screen.getByText(file.name)).toBeTruthy()
    expect(fetchMock.mock.calls[2][0]).toMatch(/\/ready$/)
  })

  it('discards a stale validation result when a second file is selected', async () => {
    fetchMock.mockResolvedValue(ready())
    const stale = deferred<ReturnType<typeof imageInfo>>()
    inspect.mockReturnValueOnce(stale.promise)
    renderAnalyzer()
    const first = roadFile('first.png')
    const second = roadFile('second.png')
    selectFile(first)
    selectFile(second)
    await screen.findByText(second.name)
    await act(async () => stale.resolve(imageInfo(first)))
    expect(screen.getByText(second.name)).toBeTruthy()
    expect(screen.queryByText(first.name)).toBeNull()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:first.png')
  })
})

describe('Analyzer navigation', () => {
  it('carries the selected image filename to Results with the prediction response', async () => {
    fetchMock.mockResolvedValueOnce(ready()).mockResolvedValueOnce(Response.json(testResponse))
    render(<MemoryRouter initialEntries={['/analyzer']}><App /></MemoryRouter>)
    selectFile(roadFile('front-lane.png'))
    await waitFor(() => expect(analyzeButton().disabled).toBe(false))
    fireEvent.click(analyzeButton())

    await screen.findByRole('heading', { name: 'Analysis Results' })
    expect(screen.getByText('front-lane.png · 640 × 480 px')).toBeTruthy()
    expect(screen.getByText('Test fixture only')).toBeTruthy()
  })

  it('hides the redundant header action and restores focus when Escape closes the mobile disclosure', async () => {
    fetchMock.mockResolvedValue(ready())
    render(<MemoryRouter initialEntries={['/analyzer']}><App /></MemoryRouter>)
    await screen.findByText(/models ready/i)
    expect(screen.queryByRole('link', { name: 'Open Analyzer' })).toBeNull()
    const toggle = screen.getByRole('button', { name: 'Open navigation' })
    fireEvent.click(toggle)
    const overview = screen.getByRole('link', { name: 'Overview' })
    overview.focus()
    fireEvent.keyDown(overview, { key: 'Escape' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(toggle)
  })
})
