// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import type { ComponentProps } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompletedAnalysis } from './analyzer'
import type { PredictionResponse } from './api-types'
import { Results } from './results'

const fixture: PredictionResponse = {
  schema_version: '1.0',
  project: 'RoadVision AI',
  image: { width: 640, height: 480, mode: 'RGB' },
  classification: {
    model: 'Test classification model',
    predicted_classes: ['D00'],
    damage_predicted: true,
    no_damage_predicted: false,
    class_scores: [
      { class_code: 'D00', class_name: 'Longitudinal crack', score: 0.83, threshold: 0.33, predicted: true },
      { class_code: 'D10', class_name: 'Transverse crack', score: 0.18, threshold: 0.42, predicted: false },
      { class_code: 'D20', class_name: 'Alligator crack', score: 0.12, threshold: 0.27, predicted: false },
      { class_code: 'D40', class_name: 'Pothole', score: 0.31, threshold: 0.49, predicted: false },
    ],
    scores_calibrated: false,
  },
  detection: {
    model: 'Test detection model',
    display_threshold: 0.55,
    bbox_format: 'xyxy',
    coordinate_space: 'EXIF-oriented RGB input pixels',
    detection_count: 1,
    detected_classes: ['D40'],
    class_counts: { D00: 0, D10: 0, D20: 0, D40: 1 },
    detections: [
      { class_id: 4, class_code: 'D40', class_name: 'Pothole', score: 0.76, bbox: [32, 48, 288, 218] },
    ],
  },
  agreement: {
    damage_presence_agreement: true,
    class_set_agreement: false,
    classification_only_classes: ['D00'],
    detection_only_classes: ['D40'],
  },
  summary: {
    status: 'damage_indicated',
    requires_review: true,
    safety_verified: false,
    disclaimer: 'Test fixture disclaimer.',
  },
  performance: {
    device: 'cpu',
    classification_seconds: 0.213,
    detection_seconds: 0.694,
    total_seconds: 0.916,
  },
}

const classifierMissedDamage: PredictionResponse = {
  ...fixture,
  classification: {
    ...fixture.classification,
    predicted_classes: ['NO_DAMAGE'],
    damage_predicted: false,
    no_damage_predicted: true,
    class_scores: [
      { ...fixture.classification.class_scores[0], score: 0.23, predicted: false },
      ...fixture.classification.class_scores.slice(1),
    ],
  },
  agreement: {
    ...fixture.agreement,
    damage_presence_agreement: false,
    classification_only_classes: [],
  },
}

function completed(result = fixture) {
  return {
    result,
    image: {
      file: new File(['image fixture'], 'test-road.png', { type: 'image/png' }),
      width: 640,
      height: 480,
      format: 'PNG',
    },
  } satisfies CompletedAnalysis
}

const fetchMock = vi.fn<typeof fetch>()
const createObjectURL = vi.fn((blob: Blob) => blob.type.startsWith('application/json') ? 'blob:test-json' : 'blob:test-image')
const revokeObjectURL = vi.fn()

function renderResults(initial: ComponentProps<typeof Results>['analysis']) {
  const onResult = vi.fn<(updated: CompletedAnalysis) => void>()
  function TestRoute() {
    const [analysis, setAnalysis] = useState(initial)
    return <Results analysis={analysis} onResult={(updated) => {
      onResult(updated)
      setAnalysis(updated)
    }} />
  }

  const view = render(<MemoryRouter initialEntries={['/results']}>
    <Routes>
      <Route path="/results" element={<TestRoute />} />
      <Route path="/analyzer" element={<h1>Analyzer destination</h1>} />
    </Routes>
  </MemoryRouter>)
  return { ...view, onResult }
}

function slider() {
  return screen.getByRole('slider', { name: /detection threshold/i }) as HTMLInputElement
}

function readBlob(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(String(reader.result)), { once: true })
    reader.addEventListener('error', () => reject(reader.error), { once: true })
    reader.readAsText(blob)
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL
    static revokeObjectURL = revokeObjectURL
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('Results', () => {
  it('shows a direct-entry empty state with a working link to the Analyzer', async () => {
    renderResults(null)

    expect(screen.getByRole('heading', { name: /no analysis yet/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /download json/i })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('link', { name: 'Analyze an image' }))
    await screen.findByRole('heading', { name: 'Analyzer destination' })
  })

  it('presents all class scores and thresholds with disagreement and manual review', () => {
    renderResults(completed())

    const table = within(screen.getByRole('table', { name: 'Classification scores' }))
    expect(table.getByRole('columnheader', { name: 'Decision threshold' })).toBeTruthy()
    for (const score of fixture.classification.class_scores) {
      const row = within(table.getByRole('row', { name: new RegExp(score.class_name) }))
      expect(row.getByText(score.class_code)).toBeTruthy()
      expect(row.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
        `${Math.round(score.score * 100)}%`,
        `${Math.round(score.threshold * 100)}%`,
      ])
    }
    expect(screen.getByText('Manual review required')).toBeTruthy()
    expect(screen.getByText('Class sets differ')).toBeTruthy()
    expect(screen.getByText('Damage presence agrees')).toBeTruthy()
    expect(screen.getByText('Classification only').nextElementSibling?.textContent).toBe('D00')
    expect(screen.getByText('Detection only').nextElementSibling?.textContent).toBe('D40')
    expect(screen.getByText('0.916 s')).toBeTruthy()
    expect(screen.getByText('cpu')).toBeTruthy()
    expect(screen.getByText(fixture.summary.disclaimer)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Analyze another image' }).getAttribute('href')).toBe('/analyzer')
  })

  it.each([
    [false, true, false, 'Damage detected — model disagreement'],
    [true, false, false, 'Damage indicated by classification only'],
    [false, false, true, 'No damage indicated by either model'],
    [true, true, true, 'Damage detected'],
    [true, true, false, 'Damage detected — model disagreement'],
  ])('presents the combined result for classifier=%s detector=%s agreement=%s', (
    classified, detected, agrees, title,
  ) => {
    const result = structuredClone(fixture)
    result.classification.predicted_classes = [classified ? 'D40' : 'NO_DAMAGE']
    result.classification.damage_predicted = classified
    result.classification.no_damage_predicted = !classified
    result.agreement.damage_presence_agreement = classified === detected
    result.agreement.class_set_agreement = agrees
    result.summary.status = classified || detected ? 'damage_indicated' : 'no_damage_indicated'
    result.summary.requires_review = !agrees
    if (!detected) {
      result.detection.detected_classes = []
      result.detection.detections = []
      result.detection.class_counts.D40 = 0
      result.detection.detection_count = 0
    }

    renderResults(completed(result))
    const primary = screen.getByRole('heading', { name: title }).closest('section')!
    expect(within(primary).queryByText('NO_DAMAGE')).toBeNull()
    expect(within(primary).getByText('Road safety requires independent assessment.')).toBeTruthy()
    if (detected) expect(within(primary).getByText('D40 · Pothole')).toBeTruthy()
    if (classified) {
      const details = screen.getByRole('heading', { name: 'Detailed model results' }).closest('section')!
      expect(within(details).getByText('D40', { selector: '.results-class-chip' })).toBeTruthy()
    }
  })

  it('shows an amber classifier warning and keeps class scores and thresholds visible when detection finds damage', () => {
    renderResults(completed(classifierMissedDamage))

    const details = within(screen.getByRole('heading', { name: 'Detailed model results' }).closest('section')!)
    expect(details.getByText('Classifier did not identify damage').classList.contains('results-badge-warning')).toBe(true)
    expect(details.getByText('The detector identified damage that the classifier missed.')).toBeTruthy()
    expect(details.queryByText('NO_DAMAGE')).toBeNull()
    const table = within(details.getByRole('table', { name: 'Classification scores' }))
    expect(table.getByRole('columnheader', { name: 'Decision threshold' })).toBeTruthy()
    const crack = within(table.getByRole('row', { name: /longitudinal crack/i }))
    expect(crack.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['23%', '33%'])
  })

  it('uses neutral text when neither model identifies damage', () => {
    renderResults(completed({
      ...classifierMissedDamage,
      detection: {
        ...fixture.detection,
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
      summary: { ...fixture.summary, status: 'no_damage_indicated', requires_review: false },
    }))

    const details = screen.getByRole('heading', { name: 'Detailed model results' }).closest('section')!
    expect(within(details).getByText('No damage predicted')).toBeTruthy()
    expect(details.querySelector('.results-badge, .results-class-chip')).toBeNull()
    expect(within(details).queryByText('NO_DAMAGE')).toBeNull()
  })

  it('renders an explicit empty detection state with the returned classification still available', () => {
    renderResults(completed({
      ...fixture,
      detection: {
        ...fixture.detection,
        detection_count: 0,
        detected_classes: [],
        class_counts: { D00: 0, D10: 0, D20: 0, D40: 0 },
        detections: [],
      },
    }))

    expect(screen.getByText('No detections at the applied threshold.')).toBeTruthy()
    expect(screen.getAllByText('Longitudinal crack').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /download json/i })).toBeTruthy()
  })

  it('re-predicts at a lower threshold using the original image and preserves results through retry', async () => {
    const analysis = completed()
    const updated: PredictionResponse = {
      ...fixture,
      detection: {
        ...fixture.detection,
        display_threshold: 0.20,
        detection_count: 2,
        class_counts: { D00: 0, D10: 0, D20: 0, D40: 2 },
        detections: [
          ...fixture.detection.detections,
          { class_id: 4, class_code: 'D40', class_name: 'Pothole', score: 0.24, bbox: [130, 110, 200, 175] },
        ],
      },
    }
    let failFirstRequest!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => {
      failFirstRequest = resolve
    })).mockResolvedValueOnce(Response.json(updated))
    const { onResult } = renderResults(analysis)

    expect(slider().valueAsNumber).toBe(0.55)
    expect(Number(slider().min)).toBe(0.05)
    expect(Number(slider().max)).toBe(1)
    fireEvent.change(slider(), { target: { value: '0.20' } })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByText('24%')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /apply threshold/i }))
    expect(screen.getByText('Updating detections…')).toBeTruthy()
    expect(slider().disabled).toBe(true)
    expect(screen.getByText(/applied threshold 55%/i)).toBeTruthy()
    expect(screen.getByText('1 total')).toBeTruthy()
    failFirstRequest(Response.json({ detail: 'Inference models are not ready.' }, { status: 503 }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Inference models are not ready.'))
    expect(onResult).not.toHaveBeenCalled()
    expect(slider().valueAsNumber).toBe(0.20)
    expect(screen.queryByText('24%')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /apply threshold/i }))
    await waitFor(() => expect(onResult).toHaveBeenCalledOnce())
    expect(onResult).toHaveBeenCalledWith({ image: analysis.image, result: updated })
    expect(screen.getByText('24%')).toBeTruthy()
    expect(screen.getByText('2 total')).toBeTruthy()
    expect(screen.getByText(/applied threshold 20%/i)).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    for (const [url, options] of fetchMock.mock.calls) {
      expect(url).toMatch(/\/predict$/)
      expect(options?.method).toBe('POST')
      const body = options?.body as FormData
      expect(body.get('file')).toBe(analysis.image.file)
      expect(body.get('detection_threshold')).toBe('0.2')
    }
  })

  it('keeps the response available for review and export when the original file is missing', () => {
    renderResults({ result: fixture, image: null })

    expect(screen.getByText(fixture.summary.disclaimer)).toBeTruthy()
    expect(screen.getByRole('button', { name: /download json/i })).toBeTruthy()
    expect(screen.getByText('The original image is unavailable.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /apply threshold/i })).toHaveProperty('disabled', true)
    expect(slider().disabled).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('downloads the full API response as JSON, including the raw NO_DAMAGE prediction', async () => {
    let downloaded: { href: string; name: string } | undefined
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloaded = { href: this.href, name: this.download }
    })
    renderResults(completed(classifierMissedDamage))
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    fireEvent.click(screen.getByRole('button', { name: /download json/i }))
    vi.runOnlyPendingTimers()
    vi.useRealTimers()

    expect(downloaded?.name).toBe('roadvision-analysis.json')
    expect(downloaded?.href).toBe('blob:test-json')
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test-json')
    const payload = createObjectURL.mock.calls.find(([blob]) => blob.type.startsWith('application/json'))?.[0]
    if (!payload) throw new Error('No JSON export blob was created')
    expect(JSON.parse(await readBlob(payload))).toEqual(classifierMissedDamage)
  })
})
