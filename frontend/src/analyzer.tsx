import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, FormEvent } from 'react'
import { motion } from 'framer-motion'
import { BrainCircuit, ImageIcon, LoaderCircle, RefreshCw, ScanLine, Trash2, UploadCloud } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { api, ApiError } from './api'
import type { PredictionResponse } from './api-types'
import { formatImageSize, inspectImage } from './analyzer-image'
import type { AnalyzerImage } from './analyzer-image'
import { ErrorNotice, Loading, PageHeading, Panel } from './ui'
import './analyzer.css'

export interface CompletedAnalysis {
  result: PredictionResponse
  image: Omit<AnalyzerImage, 'url'>
}

type Readiness =
  | { status: 'checking' | 'unavailable' }
  | { status: 'ready'; device: string }
  | { status: 'error'; message: string }

type Selection =
  | { status: 'empty' | 'checking' | 'compressing' }
  | { status: 'valid'; image: AnalyzerImage }
  | { status: 'invalid'; message: string }

const MIN_THRESHOLD = 0.05
const MAX_THRESHOLD = 1
const DEFAULT_THRESHOLD = 0.30
const READINESS_TIMEOUT_MS = 8000

function readinessMessage(readiness: Readiness) {
  switch (readiness.status) {
    case 'checking': return 'Checking model readiness…'
    case 'ready': return `Models ready · ${readiness.device}`
    case 'unavailable': return 'Inference models unavailable'
    case 'error': return readiness.message
  }
}

export function Analyzer({ onResult }: { onResult: (analysis: CompletedAnalysis) => void }) {
  const navigate = useNavigate()
  const [selection, setSelection] = useState<Selection>({ status: 'empty' })
  const [readiness, setReadiness] = useState<Readiness>({ status: 'checking' })
  const [connectionAttempt, setConnectionAttempt] = useState(0)
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD)
  const [dragging, setDragging] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [predictionError, setPredictionError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const validation = useRef<AbortController | null>(null)
  const prediction = useRef<AbortController | null>(null)
  const previewUrl = useRef<string | null>(null)
  const dragDepth = useRef(0)
  const image = selection.status === 'valid' ? selection.image : null
  const canAnalyze = image !== null && readiness.status === 'ready' && !analyzing

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timeout = window.setTimeout(() => {
      controller.abort()
      setReadiness({ status: 'error', message: 'The readiness check timed out.' })
    }, READINESS_TIMEOUT_MS)

    api.ready(signal).then((response) => {
      if (signal.aborted) return
      setReadiness(response.models_loaded
        ? { status: 'ready', device: response.device }
        : { status: 'unavailable' })
    }).catch(() => {
      if (!signal.aborted) {
        setReadiness({ status: 'error', message: 'Could not check model readiness.' })
      }
    }).finally(() => window.clearTimeout(timeout))

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [connectionAttempt])

  useEffect(() => () => {
    validation.current?.abort()
    prediction.current?.abort()
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
  }, [])

  function discardImage() {
    validation.current?.abort()
    validation.current = null
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = null
    setPredictionError('')
    setSelection({ status: 'empty' })
  }

  async function selectImage(files: FileList | readonly File[]) {
    if (!files.length || prediction.current) return
    discardImage()
    if (files.length > 1) {
      setSelection({ status: 'invalid', message: 'Choose one road image at a time.' })
      return
    }

    const controller = new AbortController()
    validation.current = controller
    setSelection({ status: 'checking' })
    try {
      const next = await inspectImage(files[0], controller.signal, () => {
        if (!controller.signal.aborted) setSelection({ status: 'compressing' })
      })
      if (controller.signal.aborted) {
        URL.revokeObjectURL(next.url)
        return
      }

      previewUrl.current = next.url
      setSelection({ status: 'valid', image: next })
    } catch (failure) {
      if (!controller.signal.aborted) {
        const message = failure instanceof Error ? failure.message : 'Could not read this image. Choose another file.'
        setSelection({ status: 'invalid', message })
      }
    } finally {
      if (validation.current === controller) validation.current = null
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    // Reset the native control so selecting the same file triggers change again.
    event.currentTarget.value = ''
    void selectImage(files)
  }

  function enterDropZone(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (!prediction.current && event.dataTransfer.types.includes('Files')) {
      dragDepth.current += 1
      setDragging(true)
    }
  }

  function leaveDropZone(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }

  function dropImage(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    void selectImage(event.dataTransfer.files)
  }

  function retryConnection() {
    setReadiness({ status: 'checking' })
    setConnectionAttempt((attempt) => attempt + 1)
  }

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canAnalyze || !image || prediction.current) return
    const controller = new AbortController()
    prediction.current = controller
    setPredictionError('')
    setAnalyzing(true)
    try {
      const result = await api.predict(image.file, threshold, controller.signal)
      if (controller.signal.aborted) return

      // Keep the analyzed file in session state. The Analyzer owns its preview URL.
      const { file, width, height, format, originalSize } = image
      onResult({ result, image: { file, width, height, format, originalSize } })
      navigate('/results')
    } catch (failure) {
      if (controller.signal.aborted) return
      if (failure instanceof ApiError && failure.status === 503) {
        setReadiness({ status: 'unavailable' })
      } else if (failure instanceof ApiError && failure.status === 0) {
        setReadiness({ status: 'error', message: 'Connection to the RoadVision API was lost.' })
      }
      setPredictionError(failure instanceof Error ? failure.message : 'Analysis failed. Please try again.')
    } finally {
      prediction.current = null
      if (!controller.signal.aborted) setAnalyzing(false)
    }
  }

  return <>
    <div className="analyzer-heading">
      <PageHeading title="Analyze a road image.">Identify and locate visible road surface damage.</PageHeading>
      <div className="analyzer-connection">
        <div className="analyzer-connection-status" data-status={readiness.status} role="status">
          {readiness.status === 'checking'
            ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
            : <span className="analyzer-status-dot" aria-hidden="true" />}
          {readinessMessage(readiness)}
        </div>
        {readiness.status !== 'ready' && <button type="button" className="button button-secondary button-small connection-retry"
          disabled={readiness.status === 'checking' || analyzing} onClick={retryConnection}>
          <RefreshCw size={15} aria-hidden="true" /> Retry connection
        </button>}
      </div>
    </div>

    <div className="analyzer-workspace">
      <Panel className="analyzer-panel">
        <h2>Image upload</h2>
        <form className="analyzer-form" onSubmit={analyze}>
          <div className="analyzer-dropzone" data-dragging={dragging} data-disabled={analyzing} data-filled={Boolean(image)}
            onDragEnter={enterDropZone} onDragOver={(event) => {
              event.preventDefault()
              event.dataTransfer.dropEffect = analyzing ? 'none' : 'copy'
            }} onDragLeave={leaveDropZone} onDrop={dropImage}>
            <span className="analyzer-upload-icon"><UploadCloud size={27} strokeWidth={1.7} aria-hidden="true" /></span>
            <strong>{image ? 'Drop a replacement image' : 'Drag and drop your image'}</strong>
            <p id="analyzer-upload-rules">Photos up to 64 MiB · Large images are prepared automatically</p>
            <input ref={fileInput} type="file" accept="image/*,.heic,.heif" hidden
              aria-label="Road image file" disabled={analyzing} onChange={chooseFile} />
            <button type="button" className={`button button-small${image ? ' button-secondary' : ''}`} disabled={analyzing}
              aria-describedby="analyzer-upload-rules" onClick={() => fileInput.current?.click()}>
              {image ? 'Replace image' : 'Browse files'}
            </button>
          </div>
          {selection.status === 'checking' && <Loading>Opening image…</Loading>}
          {selection.status === 'compressing' && <Loading>Preparing photo for upload…</Loading>}
          {selection.status === 'invalid' && <ErrorNotice message={selection.message} />}

          <div className="analyzer-threshold">
            <div className="analyzer-threshold-heading">
              <label htmlFor="detection-threshold">Detection threshold</label>
              <output htmlFor="detection-threshold">{Math.round(threshold * 100)}%</output>
            </div>
            <input type="range" id="detection-threshold" min={MIN_THRESHOLD} max={MAX_THRESHOLD} step={0.01}
              value={threshold} aria-valuetext={`${Math.round(threshold * 100)} percent`} disabled={analyzing}
              onChange={(event) => setThreshold(event.currentTarget.valueAsNumber)} />
            <p>Minimum score for showing a detection.</p>
          </div>
          <button type="submit" className="button analyzer-submit" disabled={!canAnalyze} aria-busy={analyzing}>
            {analyzing ? <LoaderCircle size={19} className="animate-spin" aria-hidden="true" /> : <ScanLine size={19} aria-hidden="true" />}
            {analyzing ? 'Analyzing image…' : 'Analyze image'}
          </button>
          {analyzing && <span className="sr-only" role="status">Analyzing road image…</span>}
          {predictionError && <ErrorNotice message={predictionError} />}
        </form>
      </Panel>

      <Panel className="analyzer-panel analyzer-preview-panel">
        <h2>Image preview</h2>
        <div className="analyzer-preview" data-filled={Boolean(image)} aria-busy={analyzing || selection.status === 'checking' || selection.status === 'compressing'}>
          {image
            ? <motion.img key={image.url} src={image.url} alt="Uploaded road image" initial={{ opacity: 0 }}
              animate={{ opacity: 1 }} transition={{ duration: 0.2 }} />
            : <div className="analyzer-preview-empty">
              <span className="analyzer-preview-icon"><ImageIcon size={25} strokeWidth={1.6} aria-hidden="true" /></span>
              <span>{selection.status === 'checking' || selection.status === 'compressing' ? 'Preparing preview…' : 'No image selected'}</span>
            </div>}
          {analyzing && <span className="analyzer-scan" aria-hidden="true" />}
        </div>
        {image && <div className="analyzer-file-details">
          <div>
            <strong>{image.file.name}</strong>
            <p>{image.width.toLocaleString()} × {image.height.toLocaleString()} px · {image.format}</p>
            <p>Original {formatImageSize(image.originalSize ?? image.file.size)} · Upload {formatImageSize(image.file.size)}</p>
          </div>
          <button type="button" className="button button-secondary button-small" disabled={analyzing} onClick={discardImage}>
            <Trash2 size={15} aria-hidden="true" /> Remove image
          </button>
        </div>}

        <div className="analyzer-pipeline">
          <h3>AI model pipeline</h3>
          <ul>
            <li><BrainCircuit size={19} aria-hidden="true" /><div><strong>ResNet18 fusion</strong><span>Classification</span></div></li>
            <li><ScanLine size={19} aria-hidden="true" /><div><strong>Faster R-CNN V2</strong><span>Object detection</span></div></li>
          </ul>
        </div>
      </Panel>
    </div>
    <p className="analyzer-note">Academic prototype · Predictions require human interpretation.</p>
  </>
}
