import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, ClipboardList, Download, ScanLine, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from './api'
import type { DamageCode, PredictionResponse } from './api-types'
import type { CompletedAnalysis } from './analyzer'
import { ResultsImage } from './results-image'
import { ErrorNotice, Loading, PageHeading, Panel } from './ui'
import './results.css'

type ResultsAnalysis = Pick<CompletedAnalysis, 'result'> & { image: CompletedAnalysis['image'] | null }

const DAMAGE_CODES: DamageCode[] = ['D00', 'D10', 'D20', 'D40']
const MIN_THRESHOLD = 0.05
const MAX_THRESHOLD = 1

const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 2 })
const seconds = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 4 })

function downloadAnalysis(result: PredictionResponse) {
  const blob = new Blob([JSON.stringify(result, null, 2) + '\n'], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'roadvision-analysis.json'
  document.body.append(link)
  link.click()
  link.remove()
  // Give the browser time to open the URL for the download.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function DetectionReport({ detection }: { detection: PredictionResponse['detection'] }) {
  return <Panel className="results-panel">
    <div className="results-panel-heading">
      <h2>Detections</h2>
      <span className="results-count">{detection.detection_count} total</span>
    </div>
    <dl className="results-counts" aria-label="Detection counts by class">
      {DAMAGE_CODES.map((code) => <div key={code} data-detected={detection.class_counts[code] > 0}>
        <dt>{code}</dt><dd>{detection.class_counts[code]}</dd>
      </div>)}
    </dl>
    {detection.detections.length ? <table className="results-table" aria-label="Detected damage">
      <thead><tr><th scope="col">Class</th><th scope="col" className="results-numeric">Model score</th></tr></thead>
      <tbody>{detection.detections.map((item, index) => <tr key={index}>
        <th scope="row"><span className="results-code">{item.class_code}</span> {item.class_name}</th>
        <td className="results-numeric">{percent.format(item.score)}</td>
      </tr>)}</tbody>
    </table> : <p className="results-empty-detections">No detections at the applied threshold.</p>}
  </Panel>
}

function Assessment({ result }: { result: PredictionResponse }) {
  const { agreement, summary, detection } = result
  const detected = detection.detected_classes
  const hasDamage = summary.status === 'damage_indicated' || detected.length > 0
  const disagrees = !agreement.damage_presence_agreement || !agreement.class_set_agreement
    || (detected.length > 0 && result.classification.no_damage_predicted)
  const needsReview = summary.requires_review || disagrees
  const title = detected.length > 0
    ? (disagrees ? 'Damage detected — model disagreement' : 'Damage detected')
    : (hasDamage ? 'Damage indicated by classification only' : 'No damage indicated by either model')
  const detectedNames = new Map(detection.detections.map(({ class_code, class_name }) => [class_code, class_name]))
  return <Panel className="results-panel results-primary-assessment">
    <div className="results-panel-heading results-assessment-heading">
      <h2>{title}</h2>
      <span className={`results-badge ${needsReview ? 'results-badge-warning' : ''}`}>
        {needsReview && <ShieldAlert size={15} aria-hidden="true" />}
        {needsReview ? 'Manual review required' : 'No review flagged'}
      </span>
    </div>
    <dl className="results-assessment">
      <div>
        <dt>Detected damage classes</dt>
        <dd className="results-class-list">{detected.length ? detected.map((code) =>
          <span className="results-class-chip" key={code}>{code}{detectedNames.has(code) && ` · ${detectedNames.get(code)}`}</span>)
          : 'None at the applied detection threshold.'}</dd>
      </div>
      <div>
        <dt>Model agreement</dt>
        <dd>{agreement.damage_presence_agreement ? 'Damage presence agrees' : 'Damage presence differs'}</dd>
        <dd>{agreement.class_set_agreement ? 'Class sets agree' : 'Class sets differ'}</dd>
      </div>
      {!!agreement.classification_only_classes.length && <div>
        <dt>Classification only</dt><dd>{agreement.classification_only_classes.join(', ')}</dd>
      </div>}
      {!!agreement.detection_only_classes.length && <div>
        <dt>Detection only</dt><dd>{agreement.detection_only_classes.join(', ')}</dd>
      </div>}
    </dl>
    <p className="results-note">Road safety requires independent assessment.</p>
  </Panel>
}

function ClassificationReport({ classification, damageDetected }: {
  classification: PredictionResponse['classification']
  damageDetected: boolean
}) {
  return <Panel className="results-panel">
    <div className="results-panel-heading"><h2>Detailed model results</h2></div>
    <dl className="results-assessment">
      <div>
        <dt>Original classification prediction</dt>
        {classification.no_damage_predicted ? (
          damageDetected ? <>
            <dd><span className="results-badge results-badge-warning">
              <ShieldAlert size={15} aria-hidden="true" />
              Classifier did not identify damage
            </span></dd>
            <dd>The detector identified damage that the classifier missed.</dd>
          </> : <dd>No damage predicted</dd>
        ) : (
          <dd className="results-class-list">{classification.predicted_classes.map((code) =>
            <span className="results-class-chip" key={code}>{code}</span>)}</dd>
        )}
      </div>
    </dl>
    <table className="results-table" aria-label="Classification scores">
      <thead><tr>
        <th scope="col">Class</th>
        <th scope="col" className="results-numeric">Score</th>
        <th scope="col" className="results-numeric">Decision threshold</th>
      </tr></thead>
      <tbody>{classification.class_scores.map((item) => <tr key={item.class_code} data-predicted={item.predicted}>
        <th scope="row">
          <span className="results-code">{item.class_code}</span>
          <span className="results-class-name">{item.class_name}</span>
        </th>
        <td className="results-numeric results-model-score">{percent.format(item.score)}</td>
        <td className="results-numeric">{percent.format(item.threshold)}</td>
      </tr>)}</tbody>
    </table>
    <p className="results-note">Model scores are uncalibrated.</p>
  </Panel>
}

function InferenceTiming({ performance }: { performance: PredictionResponse['performance'] }) {
  return <Panel className="results-panel">
    <div className="results-panel-heading"><h2>Inference timing</h2><span className="results-count">{performance.device}</span></div>
    <dl className="results-timing">
      <div><dt>Classification</dt><dd>{seconds.format(performance.classification_seconds)} s</dd></div>
      <div><dt>Detection</dt><dd>{seconds.format(performance.detection_seconds)} s</dd></div>
      <div><dt>Total</dt><dd>{seconds.format(performance.total_seconds)} s</dd></div>
    </dl>
  </Panel>
}

function AnalyzerLink({ empty = false }: { empty?: boolean }) {
  return <Link to="/analyzer" className="button">
    <ScanLine size={17} aria-hidden="true" /> {empty ? 'Analyze an image' : 'Analyze another image'} <ArrowRight size={16} aria-hidden="true" />
  </Link>
}

function ResultsWorkspace({ analysis, onResult }: { analysis: ResultsAnalysis; onResult: (analysis: CompletedAnalysis) => void }) {
  const { result, image } = analysis
  const file = image?.file ?? null
  const applied = result.detection.display_threshold
  const [threshold, setThreshold] = useState(applied)
  const [updating, setUpdating] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  async function applyThreshold(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!image || !image.file || threshold === applied || request.current) return
    const controller = new AbortController()
    request.current = controller
    setUpdating(true)
    setError('')
    try {
      const next = await api.predict(image.file, threshold, controller.signal)
      if (!controller.signal.aborted) {
        setThreshold(next.detection.display_threshold)
        onResult({ result: next, image })
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'Could not update detections. Please try again.')
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setUpdating(false)
    }
  }

  const imageDimensions = `${result.image.width.toLocaleString()} × ${result.image.height.toLocaleString()} px`

  return <>
    <div className="results-heading">
      <PageHeading title="Analysis Results">{file ? `${file.name} · ${imageDimensions}` : imageDimensions}</PageHeading>
      <div className="results-actions">
        <button type="button" className="button button-secondary" onClick={() => downloadAnalysis(result)}>
          <Download size={17} aria-hidden="true" /> Download JSON
        </button>
        <AnalyzerLink />
      </div>
    </div>
    <Assessment result={result} />
    <div className="results-workspace">
      <div className="results-stack">
        <ResultsImage processed={image?.originalSize !== undefined} file={file} image={result.image} detections={result.detection.detections} />
        <Panel className="results-panel">
          <form className="results-threshold" onSubmit={applyThreshold}>
            <div className="results-panel-heading">
              <label htmlFor="results-threshold">Detection threshold</label>
              <output htmlFor="results-threshold">{percent.format(threshold)}</output>
            </div>
            <input id="results-threshold" type="range" min={MIN_THRESHOLD} max={MAX_THRESHOLD} step={0.01}
              value={threshold} aria-valuetext={percent.format(threshold)} aria-describedby="results-threshold-help" disabled={!file || updating}
              onChange={(event) => setThreshold(event.currentTarget.valueAsNumber)} />
            <div className="results-threshold-footer">
              <p id="results-threshold-help">
                {file ? <>Applied threshold {percent.format(applied)}. Applying a change reruns analysis on this image.</>
                  : 'The original image is unavailable. Upload it again to change the threshold.'}
              </p>
              <button type="submit" className="button button-small" disabled={!file || updating || threshold === applied}>Apply threshold</button>
            </div>
            {updating && <Loading>Updating detections…</Loading>}
            {error && <ErrorNotice message={error} />}
          </form>
        </Panel>
        <DetectionReport detection={result.detection} />
      </div>
      <aside className="results-stack" aria-label="Model findings">
        <ClassificationReport classification={result.classification} damageDetected={result.detection.detected_classes.length > 0} />
        <InferenceTiming performance={result.performance} />
      </aside>
    </div>
    <p className="results-disclaimer">{result.summary.disclaimer}</p>
  </>
}

export function Results({ analysis, onResult }: { analysis: ResultsAnalysis | null; onResult: (analysis: CompletedAnalysis) => void }) {
  if (analysis) return <ResultsWorkspace analysis={analysis} onResult={onResult} />
  return <>
    <PageHeading title="Analysis Results">Review the latest analysis from this session.</PageHeading>
    <Panel className="results-empty">
      <span className="results-empty-icon"><ClipboardList size={27} strokeWidth={1.65} aria-hidden="true" /></span>
      <h2>No analysis yet</h2>
      <p>Analyze a road image to review detections, classification scores, and model agreement. Results stay in this tab until you refresh or close it.</p>
      <AnalyzerLink empty />
    </Panel>
  </>
}
