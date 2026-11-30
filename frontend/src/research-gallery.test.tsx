// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResearchGallery } from './research-gallery'
import { researchFigures, verifyResearchFigure } from './research-figures'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Research gallery', () => {
  it('shows the catalog without requesting or rendering the unpublished figure files', () => {
    render(<ResearchGallery />)
    expect(screen.getByText('0 of 10 figures loaded')).toBeTruthy()
    expect(screen.getAllByText('Original available for local review')).toHaveLength(10)
    expect(screen.queryAllByRole('img')).toHaveLength(0)
  })

  it('filters by research category and flags the unlinked training history source', () => {
    render(<ResearchGallery />)
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Training' } })
    expect(screen.getByRole('heading', { name: 'Faster R-CNN V2 training history' })).toBeTruthy()
    expect(screen.getByText(/no numerical training-history source/i)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Classification model comparison' })).toBeNull()
  })

  it('rejects unrelated material and preserves the selected file locally', async () => {
    render(<ResearchGallery />)
    fireEvent.change(screen.getByLabelText('Original research figures'), {
      target: { files: [new File(['private data'], 'source_metrics.json')] },
    })
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('0 of 10 figures loaded')).toBeTruthy()
    expect(screen.queryAllByRole('img')).toHaveLength(0)
  })
})

describe('Figure integrity', () => {
  it('rejects a file whose name and size match but whose SHA-256 differs', async () => {
    const figure = researchFigures[0]
    const bytes = new Uint8Array(figure.size)
    const file = new File([bytes], figure.filename)
    Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer })
    await expect(verifyResearchFigure(file)).resolves.toBeUndefined()
  })
})
