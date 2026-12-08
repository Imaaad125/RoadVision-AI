// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PredictionResponse } from './api-types'
import { ResultsImage } from './results-image'

const image = { width: 400, height: 800 }
const file = new File(['test fixture'], 'road.jpg', { type: 'image/jpeg' })
const detections: PredictionResponse['detection']['detections'] = [{
  class_id: 1, class_code: 'D00', class_name: 'Longitudinal crack', score: 0.393,
  bbox: [40.5, 150, 350.5, 520],
}]
const createObjectURL = vi.fn((blob: File) => `blob:${blob.name}`)
const revokeObjectURL = vi.fn()

beforeEach(() => {
  createObjectURL.mockClear()
  revokeObjectURL.mockClear()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL
    static revokeObjectURL = revokeObjectURL
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function loadPreview(width: number, height: number, name = file.name) {
  const preview = screen.getByRole('img', { name: `Uploaded road image, ${name}` })
  Object.defineProperty(preview, 'naturalWidth', { value: width, configurable: true })
  Object.defineProperty(preview, 'naturalHeight', { value: height, configurable: true })
  fireEvent.load(preview)
  return preview
}

describe('ResultsImage', () => {
  it('maps unrounded xyxy coordinates in the EXIF-oriented view box', () => {
    render(<ResultsImage file={file} image={image} detections={detections} />)
    expect(screen.queryByRole('img', { name: 'Damage bounding boxes' })).toBeNull()
    loadPreview(400, 800)

    const svg = screen.getByRole('img', { name: 'Damage bounding boxes' })
    const rect = svg.querySelector('rect')
    expect(svg.getAttribute('viewBox')).toBe('0 0 400 800')
    expect(rect?.getAttribute('x')).toBe('40.5')
    expect(rect?.getAttribute('y')).toBe('150')
    expect(rect?.getAttribute('width')).toBe('310')
    expect(rect?.getAttribute('height')).toBe('370')
    expect(screen.getByText('D00 · 39.3%')).toBeTruthy()
  })

  it('keeps both rectangles and suppresses only the lower-scored overlapping label', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({
      x: 10, y: 20, width: 80, height: 18,
    }))
    const overlapping = { ...detections[0], class_id: 4, class_code: 'D40' as const, score: 0.9 }
    render(<ResultsImage file={file} image={image} detections={[...detections, overlapping]} />)
    loadPreview(400, 800)

    const overlay = screen.getByRole('img', { name: 'Damage bounding boxes' })
    expect(overlay.querySelectorAll('rect')).toHaveLength(2)
    expect(screen.getByText('D40 · 90.0%').style.visibility).toBe('')
    expect(screen.getByText('D00 · 39.3%').style.visibility).toBe('hidden')
  })

  it('switches between the same original image and its overlay', () => {
    render(<ResultsImage file={file} image={image} detections={detections} />)
    const preview = loadPreview(400, 800)
    const original = screen.getByRole('button', { name: 'Original' })
    const boxes = screen.getByRole('button', { name: 'Bounding Boxes' })

    fireEvent.click(original)
    expect(original.getAttribute('aria-pressed')).toBe('true')
    expect(boxes.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('img', { name: 'Damage bounding boxes' })).toBeNull()
    expect(screen.getByRole('img', { name: 'Uploaded road image, road.jpg' })).toBe(preview)

    fireEvent.click(boxes)
    expect(boxes.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('img', { name: 'Damage bounding boxes' })).toBeTruthy()
    expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(file)
  })

  it('shows the original and withholds boxes if the browser and API orientations differ', () => {
    render(<ResultsImage file={file} image={image} detections={detections} />)
    const preview = loadPreview(800, 400)
    expect(screen.getByRole('alert').textContent).toContain('Bounding boxes are unavailable')
    expect(screen.queryByRole('img', { name: 'Damage bounding boxes' })).toBeNull()
    expect(preview.getAttribute('src')).toBe('blob:road.jpg')
  })

  it('describes an empty overlay without creating boxes', () => {
    render(<ResultsImage file={file} image={image} detections={[]} />)
    loadPreview(400, 800)
    expect(screen.getByText('No bounding boxes at the applied threshold.')).toBeTruthy()
    expect(screen.queryByRole('img', { name: 'Damage bounding boxes' })).toBeNull()
  })

  it('renders an image-unavailable state when the asset is missing or broken', () => {
    const { rerender } = render(<ResultsImage file={null} image={image} detections={detections} />)
    expect(screen.getByText('The original image is unavailable.')).toBeTruthy()
    expect(createObjectURL).not.toHaveBeenCalled()

    rerender(<ResultsImage file={file} image={image} detections={detections} />)
    fireEvent.error(screen.getByRole('img', { name: 'Uploaded road image, road.jpg' }))
    expect(screen.getByRole('alert').textContent).toContain('The original image could not be opened.')
    expect(screen.queryByRole('img', { name: 'Damage bounding boxes' })).toBeNull()
  })

  it('releases preview URLs on replacement and unmount without showing stale boxes', () => {
    const { rerender, unmount } = render(<ResultsImage file={file} image={image} detections={detections} />)
    loadPreview(400, 800)
    const replacement = new File(['replacement image'], 'new-road.jpg', { type: 'image/jpeg' })
    rerender(<ResultsImage file={replacement} image={image} detections={detections} />)

    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:road.jpg')
    expect(screen.queryByRole('img', { name: 'Uploaded road image, road.jpg' })).toBeNull()
    expect(screen.queryByRole('img', { name: 'Damage bounding boxes' })).toBeNull()
    loadPreview(400, 800, replacement.name)
    expect(screen.getByRole('img', { name: 'Damage bounding boxes' })).toBeTruthy()

    unmount()
    expect(revokeObjectURL.mock.calls).toEqual([['blob:road.jpg'], ['blob:new-road.jpg']])
  })
})
