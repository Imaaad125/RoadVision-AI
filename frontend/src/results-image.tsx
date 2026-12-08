import { Image, ScanLine } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { PredictionResponse } from './api-types'
import { ErrorNotice, Loading, Panel } from './ui'
import './results-image.css'

type ImageMode = 'original' | 'boxes'
type ImageDimensions = Pick<PredictionResponse['image'], 'width' | 'height'>
type Detections = PredictionResponse['detection']['detections']

interface ResultsImageProps {
  processed?: boolean
  file: File | null
  image: ImageDimensions
  detections: Detections
}

interface PreviewSource {
  file: File
  url: string | null
}

export function ResultsImage({ processed, file, image, detections }: ResultsImageProps) {
  const [mode, setMode] = useState<ImageMode>('boxes')
  const [source, setSource] = useState<PreviewSource>()
  const preview = source?.file === file ? source : undefined

  useEffect(() => {
    if (!file) return

    let url: string
    try {
      url = URL.createObjectURL(file)
    } catch {
      setSource({ file, url: null })
      return
    }
    setSource({ file, url })
    return () => URL.revokeObjectURL(url)
  }, [file])

  return <Panel className="results-image-panel">
    <header className="results-image-heading">
      <h2>Road image</h2>
      {file && <div className="results-image-modes" role="group" aria-label="Image display mode">
        <button className="button button-secondary button-small" type="button"
          aria-pressed={mode === 'original'} onClick={() => setMode('original')}>
          <Image size={15} aria-hidden="true" /> {processed ? 'Analyzed image' : 'Original'}
        </button>
        <button className="button button-secondary button-small" type="button"
          aria-pressed={mode === 'boxes'} onClick={() => setMode('boxes')}>
          <ScanLine size={15} aria-hidden="true" /> Bounding Boxes
        </button>
      </div>}
    </header>
    {!file && <div className="results-image-fallback">
      <Image size={24} aria-hidden="true" />
      <p>The original image is unavailable.</p>
    </div>}
    {file && !preview && <Loading>Loading road image…</Loading>}
    {preview && !preview.url && <ErrorNotice message="The original image could not be opened." />}
    {file && preview?.url && <ImageCanvas key={preview.url} url={preview.url} name={file.name}
      image={image} detections={detections} mode={mode} />}
  </Panel>
}

function ImageCanvas({ url, name, image, detections, mode }: {
  url: string
  name: string
  image: ImageDimensions
  detections: Detections
  mode: ImageMode
}) {
  const [decoded, setDecoded] = useState<ImageDimensions>()
  const [failed, setFailed] = useState(false)
  if (failed) return <ErrorNotice message="The original image could not be opened." />

  const displaySize = decoded ?? image
  const ratio = displaySize.width / displaySize.height
  const viewStyle = { '--results-image-ratio': Number.isFinite(ratio) && ratio > 0 ? ratio : 1 } as CSSProperties
  const aligned = decoded && image.width > 0 && image.height > 0
    && decoded.width * image.height === decoded.height * image.width
  const showBoxes = mode === 'boxes'

  return <>
    <div className="results-image-frame" aria-busy={!decoded}>
      {!decoded && <div className="results-image-loading"><Loading>Loading road image…</Loading></div>}
      <div className="results-image-canvas" style={viewStyle}>
        <img src={url} alt={`Uploaded road image, ${name}`} width={image.width} height={image.height}
          onLoad={({ currentTarget }) => {
            const { naturalWidth: width, naturalHeight: height } = currentTarget
            if (width && height) setDecoded({ width, height })
            else setFailed(true)
          }}
          onError={() => setFailed(true)} />
        {showBoxes && aligned && detections.length > 0 && <ImageOverlay image={image} detections={detections} />}
      </div>
    </div>
    {showBoxes && decoded && !aligned && <ErrorNotice message="The preview dimensions do not match the analyzed image. Bounding boxes are unavailable." />}
    {showBoxes && aligned && detections.length === 0 && <p className="results-image-note">No bounding boxes at the applied threshold.</p>}
  </>
}

function ImageOverlay({ image, detections }: { image: ImageDimensions; detections: Detections }) {
  const labels = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const layer = labels.current
    if (!layer) return

    const elements = layer.querySelectorAll('span')
    function placeLabels() {
      const visible: DOMRect[] = []
      for (const label of elements) {
        const bounds = label.getBoundingClientRect()
        const overlaps = visible.some((other) => bounds.left < other.right && bounds.right > other.left
          && bounds.top < other.bottom && bounds.bottom > other.top)
        label.style.visibility = overlaps ? 'hidden' : ''
        if (!overlaps) visible.push(bounds)
      }
    }

    placeLabels()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(placeLabels)
    observer.observe(layer)
    return () => observer.disconnect()
  }, [detections, image.width, image.height])

  return <>
    <svg className="results-image-overlay" viewBox={`0 0 ${image.width} ${image.height}`}
      preserveAspectRatio="none" role="img" aria-label="Damage bounding boxes">
      {detections.map(({ bbox, class_code }, index) => {
        const [x1, y1, x2, y2] = bbox
        return <rect key={`${class_code}-${index}`} x={x1} y={y1} width={x2 - x1} height={y2 - y1}
          fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      })}
    </svg>
    <div ref={labels} className="results-image-labels" aria-hidden="true">
      {[...detections].sort((first, second) => second.score - first.score).map(({ bbox, class_code, score }, index) => {
        const style = {
          '--results-box-left': `${bbox[0] / image.width * 100}%`,
          '--results-box-top': `${bbox[1] / image.height * 100}%`,
        } as CSSProperties
        return <span key={`${class_code}-${index}`} style={style}>{class_code} · {(score * 100).toFixed(1)}%</span>
      })}
    </div>
  </>
}
