export const FACE_MIN_CONFIDENCE = 0.5;
export const PHONE_MIN_CONFIDENCE = 0.35;
export const MIN_BOUNDING_BOX_PX = 8;

export const PHONE_CATEGORY_NAMES = new Set(['cell phone']);

export interface BoundingBoxLike {
  readonly originX: number;
  readonly originY: number;
  readonly width: number;
  readonly height: number;
}

export interface DetectionCategoryLike {
  readonly categoryName?: string;
  readonly score?: number;
}

export interface DetectionLike {
  readonly categories?: readonly DetectionCategoryLike[];
  readonly boundingBox?: BoundingBoxLike;
}

export interface DetectionResultLike {
  readonly detections: readonly DetectionLike[];
}

export interface FaceObservationResult {
  readonly faceCount: number;
  readonly faceConfidence: number | null;
}

export interface PhoneObservationResult {
  readonly phoneConfidence: number | null;
  readonly label: string | null;
  readonly boundingBox: BoundingBoxLike | null;
}

export function isValidBoundingBox(
  box: BoundingBoxLike | undefined,
  minSizePx: number = MIN_BOUNDING_BOX_PX
): box is BoundingBoxLike {
  if (!box) {
    return false;
  }

  return (
    Number.isFinite(box.originX) &&
    Number.isFinite(box.originY) &&
    Number.isFinite(box.width) &&
    Number.isFinite(box.height) &&
    box.width >= minSizePx &&
    box.height >= minSizePx
  );
}

/**
 * Extracts validated face detections from a MediaPipe FaceDetector result.
 */
export function extractFaceObservation(
  result: DetectionResultLike,
  minScore: number = FACE_MIN_CONFIDENCE
): FaceObservationResult {
  let faceCount = 0;
  let maxConfidence: number | null = null;

  for (const detection of result.detections) {
    const score = detection.categories?.[0]?.score;
    if (typeof score === 'number' && score < minScore) {
      continue;
    }

    if (
      detection.boundingBox !== undefined &&
      !isValidBoundingBox(detection.boundingBox)
    ) {
      continue;
    }

    faceCount += 1;
    if (typeof score === 'number') {
      maxConfidence =
        maxConfidence === null ? score : Math.max(maxConfidence, score);
    }
  }

  return {
    faceCount,
    faceConfidence: maxConfidence,
  };
}

/**
 * Extracts the highest-confidence COCO `cell phone` detection with a valid
 * bounding box from a MediaPipe ObjectDetector result.
 */
export function extractPhoneObservation(
  result: DetectionResultLike,
  minScore: number = PHONE_MIN_CONFIDENCE
): PhoneObservationResult {
  let bestConfidence: number | null = null;
  let bestLabel: string | null = null;
  let bestBox: BoundingBoxLike | null = null;

  for (const detection of result.detections) {
    if (
      detection.boundingBox !== undefined &&
      !isValidBoundingBox(detection.boundingBox)
    ) {
      continue;
    }

    for (const category of detection.categories ?? []) {
      const name = category.categoryName?.trim().toLowerCase() ?? '';
      const score = category.score;

      if (
        PHONE_CATEGORY_NAMES.has(name) &&
        typeof score === 'number' &&
        Number.isFinite(score) &&
        score >= minScore
      ) {
        if (bestConfidence === null || score > bestConfidence) {
          bestConfidence = score;
          bestLabel = category.categoryName?.trim() || 'cell phone';
          bestBox = detection.boundingBox ?? null;
        }
      }
    }
  }

  return {
    phoneConfidence: bestConfidence,
    label: bestLabel,
    boundingBox: bestBox,
  };
}
