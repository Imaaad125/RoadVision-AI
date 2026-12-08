import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowUpRight, Database, FlaskConical, RefreshCw } from 'lucide-react'
import { api } from './api'
import type { ModelsResponse, ReadinessResponse } from './api-types'
import { ClassificationChart, DetectionChart } from './research-charts'
import { datasetSplit, formatResearchPercent, headlineMetrics, selectedModelDetails } from './research-data'
import { ResearchGallery } from './research-gallery'
import { ErrorNotice, Loading, PageHeading, Panel } from './ui'
import './model-lab.css'

const repository = 'https://github.com/Imaaad125/RoadVision-AI/blob/main'

const methods = [
  ['Handcrafted features', 'Histogram of oriented gradients (HOG) captures edge direction. Local binary patterns (LBP) capture texture. The experiments used these descriptors with classical classifiers such as support vector machines and gradient boosting.'],
  ['Learned representations', 'The experiments extracted ResNet18 embeddings and evaluated linear probes, including a probe on a fine-tuned backbone.'],
  ['Principal component analysis', 'PCA was fitted to training embeddings before transforming validation and test embeddings. This reduces dimensionality without fitting the transform to evaluation data.'],
  ['Advanced ensembles', 'Weighted soft voting combines model scores. Out-of-fold stacking trains a separate model on predictions from held-out training folds.'],
  ['Object detection', 'Faster R-CNN V2 uses a ResNet-50 feature pyramid backbone. Checkpoint selection used validation mAP averaged over IoU thresholds from 0.50 to 0.95.'],
] as const

const limitations = [
  ['Near-duplicate scenes', 'A separate 413-image scene-filtered test was evaluated. Full scene independence was not established.'],
  ['Class imbalance', 'Damage labels occur at different frequencies. Pooled scores can mask weaker performance on less common classes.'],
  ['Repeated test access', 'The original test set was revisited during the research. Comparisons are exploratory and would benefit from an untouched external holdout.'],
  ['Uncalibrated scores', 'Classification and detection scores are not calibrated probabilities.'],
  ['Limited detection performance', 'On the original test split, V2 mAP at stricter overlap thresholds remains low. Expect missed or incorrect localizations.'],
  ['External evaluation pending', 'Evaluation on Algerian roads remains pending. This academic prototype cannot establish road safety.'],
] as const

const damageClasses = [
  ['D00', 'Longitudinal crack', 'A crack roughly parallel to the road’s direction.'],
  ['D10', 'Transverse crack', 'A crack running across the road’s direction.'],
  ['D20', 'Alligator crack', 'A network of interconnected cracks.'],
  ['D40', 'Pothole', 'A cavity where road surface material is missing.'],
  ['NO_DAMAGE', 'No damage predicted', 'A classification output when no damage label passes its decision threshold.'],
] as const

type LiveState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'success'; models: ModelsResponse; readiness: ReadinessResponse }

function LabSection({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return <section className="lab-section" aria-labelledby={id}>
    <header className="lab-section-heading">
      <h2 id={id}>{title}</h2>
      {description && <p>{description}</p>}
    </header>
    {children}
  </section>
}

function LiveModels() {
  const [state, setState] = useState<LiveState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timeout = window.setTimeout(() => {
      controller.abort()
      setState({ status: 'error', message: 'The backend status check timed out.' })
    }, 8000)

    Promise.all([api.health(signal), api.ready(signal), api.models(signal)])
      .then(([, readiness, models]) => {
        if (!signal.aborted) setState({ status: 'success', readiness, models })
      })
      .catch((failure: unknown) => {
        if (!signal.aborted) {
          setState({ status: 'error', message: failure instanceof Error ? failure.message : 'Could not load model information.' })
        }
      })
      .finally(() => window.clearTimeout(timeout))

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [attempt])

  return <LabSection id="live-models" title="Live deployment" description="Current readiness and model configuration from the inference API.">
    <Panel className="lab-live">
      {state.status === 'loading' && <Loading>Loading model information…</Loading>}
      {state.status === 'error' && <div className="lab-live-status">
        <ErrorNotice message={state.message} />
        <button type="button" className="button button-secondary button-small" onClick={() => {
          setState({ status: 'loading' })
          setAttempt((current) => current + 1)
        }}><RefreshCw size={15} aria-hidden="true" /> Retry connection</button>
      </div>}
      {state.status === 'success' && <>
        <p role="status" className="lab-readiness" data-ready={state.readiness.models_loaded}>
          <span aria-hidden="true" />
          {state.readiness.models_loaded ? `Models ready · ${state.readiness.device}` : 'API online · Inference models unavailable'}
        </p>
        <div className="lab-live-models">
          <div>
            <h3>{state.models.classification.name}</h3>
            <p>{state.models.classification.task} · {state.models.classification.architecture} · {state.models.classification.model_count} models</p>
            <p>{state.models.classification.classes.join(' · ')}</p>
          </div>
          <div>
            <h3>{state.models.detection.name}</h3>
            <p>{state.models.detection.task} · {state.models.detection.architecture} · {state.models.detection.backbone}</p>
            <p>{state.models.detection.classes.join(' · ')}</p>
          </div>
        </div>
      </>}
    </Panel>
  </LabSection>
}

function DatasetOverview() {
  const split = [
    { name: 'Training', count: datasetSplit.train },
    { name: 'Validation', count: datasetSplit.validation },
    { name: 'Test', count: datasetSplit.test },
  ]
  return <LabSection id="dataset-overview" title="Dataset overview">
    <Panel className="lab-dataset">
      <div className="lab-dataset-summary">
        <div>
          <Database size={20} aria-hidden="true" />
          <h3>{datasetSplit.name}</h3>
          <p><strong>{datasetSplit.original.toLocaleString('en')}</strong> original images</p>
        </div>
        <div>
          <h3>Expanded training</h3>
          <p><strong>{datasetSplit.expandedTrain.toLocaleString('en')}</strong> images</p>
        </div>
      </div>
      <div className="lab-split-track" aria-hidden="true">
        {split.map(({ name, count }) => <span key={name} style={{ flexGrow: count }} />)}
      </div>
      <dl className="lab-split-labels">
        {split.map(({ name, count }) => <div key={name}>
          <dt>{name}</dt><dd>{count.toLocaleString('en')} images</dd>
        </div>)}
      </dl>
      <p className="lab-note">The notebook identifies the original split as RDD2020 Czech. The repository’s data overview also describes RDD2022 imagery.</p>
    </Panel>
  </LabSection>
}

function ResearchMethod() {
  return <LabSection id="research-methodology" title="Methodology and limitations">
    <div className="lab-method-grid">
      <Panel className="lab-research-list">
        <h3><FlaskConical size={19} aria-hidden="true" /> Research methods</h3>
        <dl>{methods.map(([title, detail]) => <div key={title}><dt>{title}</dt><dd>{detail}</dd></div>)}</dl>
      </Panel>
      <Panel className="lab-research-list lab-limitations">
        <h3>Interpreting these results</h3>
        <dl>{limitations.map(([title, detail]) => <div key={title}><dt>{title}</dt><dd>{detail}</dd></div>)}</dl>
      </Panel>
    </div>
  </LabSection>
}

function Provenance() {
  return <LabSection id="research-artifacts" title="Research artifacts">
    <Panel className="lab-artifacts">
      <div>
        <h3>Sources</h3>
        <p>The repository CSV records rounded headline scores. Model Lab also uses the verified fusion, detector, and comparison exports for the original test split. These are offline research results. Live deployment status and upload predictions come from the API.</p>
        <ul className="lab-source-links">
          <li><a href={`${repository}/results/selected-test-metrics.csv`}>Selected test metrics CSV <ArrowUpRight size={14} aria-hidden="true" /></a></li>
          <li><a href={`${repository}/docs/README.md`}>Evaluation notes <ArrowUpRight size={14} aria-hidden="true" /></a></li>
          <li><a href={`${repository}/notebooks/RoadVision_AI_research.ipynb`}>Research notebook <ArrowUpRight size={14} aria-hidden="true" /></a></li>
        </ul>
      </div>
      <div className="lab-attribution">
        <h3>Dataset attribution</h3>
        <p>Road Damage Dataset 2020 (RDD2020), Czech Republic subset, from the Global Road Damage Detection Challenge 2020. Dataset and figure redistribution rights remain under review.</p>
        <ul className="lab-source-links"><li><a href="https://www.sciencedirect.com/science/article/pii/S2352340921004170">Arya et al., RDD2020 dataset paper <ArrowUpRight size={14} aria-hidden="true" /></a></li></ul>
      </div>
    </Panel>
  </LabSection>
}

export function ModelLab() {
  return <div className="model-lab">
    <div className="lab-hero">
      <PageHeading title="Model Lab">
        Road damage classification and localization research. Original test results use {datasetSplit.test} images. The separate scene-filtered sensitivity analysis uses {selectedModelDetails.sceneFilteredTestImages}.
      </PageHeading>
    </div>
    <LabSection id="selected-test-scores" title="Selected test scores">
      <div className="lab-metrics">
        {headlineMetrics.map(metric => (
          <Panel key={metric.label} className="lab-metric">
            <dl>
              <dt>{metric.label}</dt>
              <dd>{formatResearchPercent(metric.value)}</dd>
            </dl>
            <p>{metric.model}</p>
          </Panel>
        ))}
      </div>
      <Panel className="lab-selected-detail">
        <details>
          <summary>Exact metrics for the selected deployment models</summary>
          <div className="lab-selected-grid">
            <div><h3>Three-model ResNet18 fusion</h3><dl>
              {selectedModelDetails.classification.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{formatResearchPercent(value, 4)}</dd></div>)}
              <div><dt>Contradictory predictions</dt><dd>{selectedModelDetails.contradictions}</dd></div>
            </dl></div>
            <div><h3>Faster R-CNN V2</h3><dl>
              {selectedModelDetails.detection.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{formatResearchPercent(value, 4)}</dd></div>)}
            </dl></div>
          </div>
          <p>Original test split, 431 images. Exact match requires every label to match. Damage recall measures the share of damaged images flagged by the classifier. Zero contradictions means the classifier never reported both damage and NO_DAMAGE for the same image in this evaluation. Model predictions cannot establish road safety.</p>
        </details>
      </Panel>
    </LabSection>

    <LabSection id="test-model-comparisons" title="Model comparisons">
      <div className="lab-comparison-grid">
        <Panel className="lab-chart-panel">
          <div className="lab-chart-heading">
            <h3>Classification comparison</h3>
            <p>Macro F1 averages F1 across labels. Micro F1 pools label decisions.</p>
          </div>
          <ClassificationChart />
          <p className="lab-selection-note">
            The three-model fusion was selected before final testing based on validation performance and deployment complexity.
            The four-model fusion scored higher on the original test set.
          </p>
        </Panel>
        <Panel className="lab-chart-panel">
          <div className="lab-chart-heading">
            <h3>Detection comparison</h3>
            <p>mAP50 and mAP75 use IoU of 0.50 and 0.75. mAP50–95 averages across IoU thresholds from 0.50 to 0.95.</p>
          </div>
          <DetectionChart />
        </Panel>
      </div>
    </LabSection>

    <LabSection id="research-gallery" title="Research figure gallery" description="Original experimental exports organized by research topic.">
      <ResearchGallery />
    </LabSection>

    <div className="lab-context-grid">
      <DatasetOverview />
      <LabSection id="damage-classes" title="Damage classes">
        <Panel className="lab-classes">
          <dl>{damageClasses.map(([code, name, description]) => <div key={code}>
            <dt><code>{code}</code> {name}</dt><dd>{description}</dd>
          </div>)}</dl>
        </Panel>
      </LabSection>
    </div>

    <ResearchMethod />
    <LiveModels />
    <Provenance />
  </div>
}
