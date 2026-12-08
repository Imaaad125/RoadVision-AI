export type DamageCode = 'D00' | 'D10' | 'D20' | 'D40'
export type ClassificationCode = DamageCode | 'NO_DAMAGE'

export interface HealthResponse {
  status: 'ok'
  service: string
  version: string
}

export type ReadinessResponse =
  | { status: 'ready'; models_loaded: true; device: string }
  | { status: 'not_ready'; models_loaded: false }

export interface ModelsResponse {
  models_loaded: boolean
  classification: {
    name: string
    architecture: string
    task: string
    classes: ClassificationCode[]
    model_count: number
    fusion_weights: number[]
    damage_thresholds: number[]
  }
  detection: {
    name: string
    architecture: string
    backbone: string
    task: string
    classes: DamageCode[]
    default_display_threshold: number
  }
  limitations: {
    academic_prototype: boolean
    scores_calibrated: boolean
    road_safety_certification: boolean
  }
}

interface DamageScore {
  class_code: DamageCode
  class_name: string
  score: number
}

export interface PredictionResponse {
  schema_version: '1.0'
  project: 'RoadVision AI'
  image: { width: number; height: number; mode: 'RGB' }
  classification: {
    model: string
    predicted_classes: ClassificationCode[]
    damage_predicted: boolean
    no_damage_predicted: boolean
    class_scores: (DamageScore & { threshold: number; predicted: boolean })[]
    scores_calibrated: false
  }
  detection: {
    model: string
    display_threshold: number
    bbox_format: 'xyxy'
    coordinate_space: 'EXIF-oriented RGB input pixels'
    detection_count: number
    detected_classes: DamageCode[]
    class_counts: Record<DamageCode, number>
    detections: (DamageScore & {
      class_id: number
      bbox: [x1: number, y1: number, x2: number, y2: number]
    })[]
  }
  agreement: {
    damage_presence_agreement: boolean
    class_set_agreement: boolean
    classification_only_classes: DamageCode[]
    detection_only_classes: DamageCode[]
  }
  summary: {
    status: 'damage_indicated' | 'no_damage_indicated'
    requires_review: boolean
    safety_verified: false
    disclaimer: string
  }
  performance: {
    device: string
    classification_seconds: number
    detection_seconds: number
    total_seconds: number
  }
}
