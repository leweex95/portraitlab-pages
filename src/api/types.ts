/** Versioned Worker API shapes used by the frontend. */

export type JobState =
  | "CREATED"
  | "UPLOADING"
  | "READY"
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "EXPIRED";

export interface ApiErrorResponse {
  error: string;
  correlation_id?: string | null;
}

export interface HealthResponse {
  ok: true;
  service: "portraitlab-api";
}

export interface SessionStatusResponse {
  authenticated: boolean;
  expires_at: string | null;
}

export interface JobStatusResponse {
  job_id: string;
  status: JobState;
  created_at: string;
  expires_at: string;
  processing_started_at: string | null;
  completed_at: string | null;
  error_code: string | null;
}

export interface CreateJobResponse {
  job: JobStatusResponse;
}

export interface StartJobResponse {
  job: JobStatusResponse;
  already_started: boolean;
}

export interface FaceDetection {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export interface ImageQualityResult {
  sharpness_score: number;
  blur_assessment: "sharp" | "possibly_blurry" | "blurry";
  mean_brightness: number;
  contrast_score: number;
  exposure_assessment: "underexposed" | "acceptable" | "overexposed";
  clipped_shadow_percent: number;
  clipped_highlight_percent: number;
  compression_blockiness_score: number | null;
  compression_assessment: "not_assessed" | "no_clear_block_artifacts" | "possible_block_artifacts";
}

export interface ImageQualityResultItem {
  width: number;
  height: number;
  source_width: number;
  source_height: number;
  image_format: "JPEG" | "PNG" | "WEBP" | "AVIF";
  face_count: number;
  detections: readonly FaceDetection[];
  quality: ImageQualityResult;
  quality_warnings: readonly string[];
  detection_warnings: readonly string[];
  preprocessing_warnings: readonly string[];
}

export interface ProcessingResultReport {
  schema_version: "1.0.0";
  job_id: string;
  status: "completed";
  operation: { name: string; version: string };
  processing_time_ms: number;
  result: {
    images: { image_a: ImageQualityResultItem; image_b: ImageQualityResultItem };
    warnings: readonly string[];
  };
  algorithm_versions: Record<string, string>;
  warnings: readonly string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) > 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(item));
}

function isFaceDetection(value: unknown): value is FaceDetection {
  return isRecord(value) &&
    Number.isInteger(value.x) && Number(value.x) >= 0 &&
    Number.isInteger(value.y) && Number(value.y) >= 0 &&
    isPositiveInteger(value.width) &&
    isPositiveInteger(value.height) &&
    isFiniteNumber(value.confidence) && value.confidence >= 0 && value.confidence <= 1;
}

function isImageQualityResult(value: unknown): value is ImageQualityResult {
  return isRecord(value) &&
    isFiniteNumber(value.sharpness_score) && value.sharpness_score >= 0 &&
    (value.blur_assessment === "sharp" || value.blur_assessment === "possibly_blurry" || value.blur_assessment === "blurry") &&
    isFiniteNumber(value.mean_brightness) && value.mean_brightness >= 0 && value.mean_brightness <= 255 &&
    isFiniteNumber(value.contrast_score) && value.contrast_score >= 0 && value.contrast_score <= 255 &&
    (value.exposure_assessment === "underexposed" || value.exposure_assessment === "acceptable" || value.exposure_assessment === "overexposed") &&
    isFiniteNumber(value.clipped_shadow_percent) && value.clipped_shadow_percent >= 0 && value.clipped_shadow_percent <= 100 &&
    isFiniteNumber(value.clipped_highlight_percent) && value.clipped_highlight_percent >= 0 && value.clipped_highlight_percent <= 100 &&
    (value.compression_blockiness_score === null || (isFiniteNumber(value.compression_blockiness_score) && value.compression_blockiness_score >= 0)) &&
    (value.compression_assessment === "not_assessed" || value.compression_assessment === "no_clear_block_artifacts" || value.compression_assessment === "possible_block_artifacts");
}

function isImageQualityResultItem(value: unknown): value is ImageQualityResultItem {
  if (!isRecord(value)) return false;
  return isPositiveInteger(value.width) &&
    isPositiveInteger(value.height) &&
    isPositiveInteger(value.source_width) &&
    isPositiveInteger(value.source_height) &&
    (value.image_format === "JPEG" || value.image_format === "PNG" || value.image_format === "WEBP" || value.image_format === "AVIF") &&
    Number.isInteger(value.face_count) && Number(value.face_count) >= 0 &&
    Array.isArray(value.detections) && value.detections.every(isFaceDetection) &&
    value.face_count === value.detections.length &&
    value.detections.every((detection) => detection.x + detection.width <= Number(value.width) && detection.y + detection.height <= Number(value.height)) &&
    isImageQualityResult(value.quality) &&
    isStringArray(value.quality_warnings) &&
    isStringArray(value.detection_warnings) &&
    isStringArray(value.preprocessing_warnings);
}

export function isProcessingResultReport(value: unknown): value is ProcessingResultReport {
  if (!isRecord(value) || !isRecord(value.operation) || !isRecord(value.result) || !isRecord(value.algorithm_versions)) {
    return false;
  }
  const images = value.result.images;
  return value.schema_version === "1.0.0" &&
    typeof value.job_id === "string" &&
    value.status === "completed" &&
    value.operation.name === "face_quality" &&
    typeof value.operation.version === "string" && /^\d+\.\d+\.\d+$/.test(value.operation.version) &&
    Number.isInteger(value.processing_time_ms) && Number(value.processing_time_ms) >= 0 &&
    isRecord(images) &&
    isImageQualityResultItem(images.image_a) &&
    isImageQualityResultItem(images.image_b) &&
    isStringArray(value.result.warnings) &&
    Object.values(value.algorithm_versions).length > 0 &&
    Object.entries(value.algorithm_versions).every(([name, version]) =>
      /^[A-Za-z0-9][A-Za-z0-9._+/-]{0,79}$/.test(name) &&
      typeof version === "string" && /^[A-Za-z0-9][A-Za-z0-9._+/-]{0,79}$/.test(version)) &&
    isStringArray(value.warnings);
}
