// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelsResponse } from './api-types'
import { ModelLab } from './model-lab'

const modelFixture: ModelsResponse = {
  models_loaded: false,
  classification: {
    name: 'Live classifier fixture',
    architecture: 'ResNet18',
    task: 'Multi-label classification',
    classes: ['D00', 'D10', 'D20', 'D40', 'NO_DAMAGE'],
    model_count: 3,
    fusion_weights: [0.5, 0.3, 0.2],
    damage_thresholds: [0.5, 0.5, 0.5, 0.5],
  },
  detection: {
    name: 'Live detector fixture',
    architecture: 'Faster R-CNN',
    backbone: 'ResNet50-FPN',
    task: 'Object detection',
    classes: ['D00', 'D10', 'D20', 'D40'],
    default_display_threshold: 0.3,
  },
  limitations: {
    academic_prototype: true,
    scores_calibrated: false,
    road_safety_certification: false,
  },
}

const fetchMock = vi.fn<typeof fetch>()
const headlineScores = ['55.62%', '64.94%', '35.10%', '13.30%']

function renderLab() {
  return render(<MemoryRouter initialEntries={['/model-lab']}><ModelLab /></MemoryRouter>)
}

function endpoint(input: RequestInfo | URL) {
  return new URL(String(input), 'http://127.0.0.1:8000').pathname
}

function apiResponse(path: string, modelsLoaded: boolean) {
  switch (path) {
    case '/health':
      return Response.json({ status: 'ok', service: 'RoadVision AI', version: '1.0.0' })
    case '/ready':
      return modelsLoaded
        ? Response.json({ status: 'ready', models_loaded: true, device: 'cpu' })
        : Response.json({ status: 'not_ready', models_loaded: false }, { status: 503 })
    case '/models':
      return Response.json({ ...modelFixture, models_loaded: modelsLoaded })
    default:
      throw new Error(`Unexpected endpoint: ${path}`)
  }
}

function expectResearchVisible() {
  expect(screen.getByRole('heading', { name: 'Model Lab', level: 1 })).toBeTruthy()
  const scores = within(screen.getByRole('region', { name: 'Selected test scores' }))
  for (const value of headlineScores) {
    expect(scores.getByText(value)).toBeTruthy()
  }
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Model Lab', () => {
  it('provides accessible tables with the selected model and comparison values', async () => {
    fetchMock.mockImplementation(async (input) => apiResponse(endpoint(input), false))
    renderLab()
    await screen.findByText('API online · Inference models unavailable')

    const classificationToggle = screen.getByText('View classification data')
    fireEvent.click(classificationToggle)
    expect(classificationToggle.closest('details')?.open).toBe(true)
    const classification = within(screen.getByRole('table', { name: 'Original test classification comparison' }))
    const threeModel = within(classification.getByRole('row', { name: /three-model ResNet18 fusion/i }))
    const fourModel = within(classification.getByRole('row', { name: /four-model ResNet18 fusion/i }))
    expect(threeModel.getByRole('cell', { name: '55.62%' })).toBeTruthy()
    expect(threeModel.getByText('Deployed')).toBeTruthy()
    expect(fourModel.getByRole('cell', { name: '57.22%' })).toBeTruthy()

    const detectionToggle = screen.getByText('View detection data')
    fireEvent.click(detectionToggle)
    expect(detectionToggle.closest('details')?.open).toBe(true)
    const detection = within(screen.getByRole('table', { name: 'Original test detection comparison' }))
    const baseline = within(detection.getByRole('row', { name: /fine-tuned Faster R-CNN baseline/i }))
    const v2 = within(detection.getByRole('row', { name: /Faster R-CNN V2/i }))
    expect(baseline.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['11.56%', '34.96%', '4.78%'])
    expect(v2.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['13.30%', '35.10%', '7.82%'])
    expect(v2.getByText('Deployed')).toBeTruthy()
  })

  it('keeps the research results available while the live API check resolves and reports unavailable models', async () => {
    let resolveReadiness!: (response: Response) => void
    fetchMock.mockImplementation(async (input) => {
      const path = endpoint(input)
      if (path === '/ready') {
        return new Promise<Response>((resolve) => { resolveReadiness = resolve })
      }
      return apiResponse(path, false)
    })

    renderLab()
    expectResearchVisible()
    expect(screen.getByText('Loading model information…')).toBeTruthy()
    expect(screen.queryByText('API online · Inference models unavailable')).toBeNull()
    resolveReadiness(apiResponse('/ready', false))

    await screen.findByText('API online · Inference models unavailable')
    expectResearchVisible()
    expect(screen.getByText('Live classifier fixture')).toBeTruthy()
    expect(screen.getByText('Live detector fixture')).toBeTruthy()
    expect(fetchMock.mock.calls.map(([input]) => endpoint(input)).sort()).toEqual(['/health', '/models', '/ready'])
  })

  it('preserves research results across a live connection failure and allows retry', async () => {
    let online = false
    fetchMock.mockImplementation(async (input) => {
      if (!online) throw new TypeError('Test connection failure')
      return apiResponse(endpoint(input), true)
    })

    renderLab()
    const retry = await screen.findByRole('button', { name: /retry connection/i })
    expect(screen.getByRole('alert').textContent).toMatch(/roadvision api/i)
    expectResearchVisible()
    expect(screen.queryByText('Live classifier fixture')).toBeNull()

    online = true
    fireEvent.click(retry)
    expectResearchVisible()

    await screen.findByText('Live classifier fixture')
    expect(screen.getByText(/models ready.*cpu/i)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /retry connection/i })).toBeNull()
    expectResearchVisible()
    for (const path of ['/health', '/models', '/ready']) {
      expect(fetchMock.mock.calls.filter(([input]) => endpoint(input) === path)).toHaveLength(2)
    }
  })
})
