import type { ProcessingResultReport } from "../../src/api/types";

const analyzedImage = {
  width: 2048,
  height: 1536,
  source_width: 4000,
  source_height: 3000,
  image_format: "JPEG",
  face_count: 1,
  detections: [{ x: 100, y: 120, width: 200, height: 240, confidence: 0.91 }],
  quality: {
    sharpness_score: 125.5,
    blur_assessment: "sharp",
    mean_brightness: 122.4,
    contrast_score: 56.2,
    exposure_assessment: "acceptable",
    clipped_shadow_percent: 0.2,
    clipped_highlight_percent: 0.1,
    compression_blockiness_score: null,
    compression_assessment: "not_assessed",
  },
  quality_warnings: [],
  detection_warnings: [],
  preprocessing_warnings: [],
} as const;

export const validResultReport: ProcessingResultReport = {
  schema_version: "1.0.0",
  job_id: "00000000-0000-4000-8000-000000000001",
  status: "completed",
  operation: { name: "face_quality", version: "1.0.0" },
  processing_time_ms: 1245,
  result: {
    images: { image_a: analyzedImage, image_b: { ...analyzedImage, face_count: 0, detections: [] } },
    warnings: ["LOW_CONTRAST_IMAGE"],
  },
  algorithm_versions: {
    operation: "face_quality/1.0.0",
    face_detection: "yunet-2023mar-opencv-zoo-f12e1279",
    quality: "quality-heuristics-v1",
  },
  warnings: ["LOW_CONTRAST_IMAGE"],
};
