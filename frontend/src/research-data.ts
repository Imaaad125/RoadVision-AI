type MetricSource = 'Selected test metrics CSV' | 'Verified research export'

interface ClassificationResult {
  model: string
  shortName: string
  macroF1: number
  deployed: boolean
  source: MetricSource
}

interface DetectionResult {
  model: string
  shortName: string
  meanAP: number
  map50: number
  map75: number
  deployed: boolean
  source: Record<'meanAP' | 'map50' | 'map75', MetricSource>
}

const csv = 'Selected test metrics CSV'
const supplied = 'Verified research export'

const deployedClassifier = {
  model: 'Three-model ResNet18 fusion',
  shortName: '3-model fusion',
  macroF1: 0.5562065573337518,
  deployed: true,
  source: csv,
} satisfies ClassificationResult

export const classificationResults: readonly ClassificationResult[] = [
  {
    model: 'Four-model ResNet18 fusion',
    shortName: '4-model fusion',
    macroF1: 0.5722277828160182,
    deployed: false,
    source: supplied,
  },
  deployedClassifier,
  {
    model: 'Fine-tuned ResNet18 linear probe',
    shortName: 'ResNet18 probe',
    macroF1: 0.5510036752422318,
    deployed: false,
    source: supplied,
  },
  {
    model: 'Optimized controlled HOG SVM',
    shortName: 'HOG SVM',
    macroF1: 0.48074954328922725,
    deployed: false,
    source: supplied,
  },
  {
    model: 'Optimized OOF stacking',
    shortName: 'OOF stacking',
    macroF1: 0.46772443339949066,
    deployed: false,
    source: supplied,
  },
  {
    model: 'Optimized LBP gradient boosting',
    shortName: 'LBP boosting',
    macroF1: 0.4274694079040035,
    deployed: false,
    source: supplied,
  },
  {
    model: 'Optimized OOB random forest',
    shortName: 'OOB forest',
    macroF1: 0.3608448424353151,
    deployed: false,
    source: supplied,
  },
  {
    model: 'Historical SVM baseline',
    shortName: 'SVM baseline',
    macroF1: 0.24507737160798387,
    deployed: false,
    source: supplied,
  },
]

const detectionBaseline = {
  model: 'Fine-tuned Faster R-CNN baseline',
  shortName: 'Fine-tuned baseline',
  meanAP: 0.1156345,
  map50: 0.3496168,
  map75: 0.0478175,
  deployed: false,
  source: { meanAP: supplied, map50: supplied, map75: supplied },
} satisfies DetectionResult

const deployedDetector = {
  model: 'Faster R-CNN V2',
  shortName: 'Faster R-CNN V2',
  meanAP: 0.13301898539066315,
  map50: 0.3509977459907532,
  map75: 0.07821524143218994,
  deployed: true,
  source: { meanAP: csv, map50: csv, map75: supplied },
} satisfies DetectionResult

export const detectionResults = [detectionBaseline, deployedDetector] as const

interface HeadlineMetric {
  label: string
  value: number
  model: string
  source: MetricSource
}

export const headlineMetrics: readonly HeadlineMetric[] = [
  { label: 'Macro F1', value: deployedClassifier.macroF1, model: deployedClassifier.model, source: csv },
  { label: 'Micro F1', value: 0.6494312306101344, model: deployedClassifier.model, source: csv },
  { label: 'mAP50', value: deployedDetector.map50, model: deployedDetector.model, source: csv },
  { label: 'mAP50–95', value: deployedDetector.meanAP, model: deployedDetector.model, source: csv },
]

export const datasetSplit = {
  name: 'RDD2020 Czech',
  original: 2829,
  train: 1970,
  validation: 428,
  test: 431,
  expandedTrain: 3413,
} as const

export function formatResearchPercent(value: number, digits = 2) {
  return `${(value * 100).toFixed(digits)}%`
}

// Verified against the supplied fusion, detector and master evaluation exports.
export const selectedModelDetails = {
  classification: [
    { label: "Macro F1", value: 0.5562065573337518 },
    { label: "Micro F1", value: 0.6494312306101344 },
    { label: "Exact match accuracy", value: 0.5939675174013921 },
    { label: "Damage recall", value: 0.6826347305389222 },
  ],
  detection: [
    { label: "mAP@50", value: 0.3509977459907532 },
    { label: "mAP@50:95", value: 0.13301898539066315 },
    { label: "mAP@75", value: 0.07821524143218994 },
  ],
  contradictions: 0,
  sceneFilteredTestImages: 413,
} as const
