import { describe, it, expect } from 'vitest';
import {
  extractFaceObservation,
  extractPhoneObservation,
  isValidBoundingBox,
} from '@/lib/proctoring/ai-detection';

describe('ai-detection', () => {
  it('validates bounding box dimensions', () => {
    expect(
      isValidBoundingBox({ originX: 10, originY: 20, width: 40, height: 60 })
    ).toBe(true);
    expect(
      isValidBoundingBox({ originX: 10, originY: 20, width: 3, height: 60 })
    ).toBe(false);
    expect(isValidBoundingBox(undefined)).toBe(false);
  });

  it('counts validated faces and picks highest confidence', () => {
    const result = extractFaceObservation({
      detections: [
        {
          categories: [{ score: 0.91 }],
          boundingBox: { originX: 20, originY: 20, width: 80, height: 80 },
        },
        {
          categories: [{ score: 0.77 }],
          boundingBox: { originX: 140, originY: 25, width: 70, height: 75 },
        },
        {
          // Below confidence threshold
          categories: [{ score: 0.31 }],
          boundingBox: { originX: 200, originY: 20, width: 50, height: 50 },
        },
        {
          // Degenerate box
          categories: [{ score: 0.95 }],
          boundingBox: { originX: 0, originY: 0, width: 2, height: 2 },
        },
      ],
    });

    expect(result).toEqual({
      faceCount: 2,
      faceConfidence: 0.91,
    });
  });

  it('extracts COCO cell phone category with valid bounding box and threshold', () => {
    const detected = extractPhoneObservation({
      detections: [
        {
          categories: [{ categoryName: 'laptop', score: 0.88 }],
          boundingBox: { originX: 10, originY: 10, width: 120, height: 90 },
        },
        {
          categories: [{ categoryName: 'cell phone', score: 0.42 }],
          boundingBox: { originX: 80, originY: 60, width: 35, height: 70 },
        },
      ],
    });

    expect(detected.phoneConfidence).toBe(0.42);
    expect(detected.label).toBe('cell phone');
    expect(detected.boundingBox).toEqual({
      originX: 80,
      originY: 60,
      width: 35,
      height: 70,
    });

    const belowThreshold = extractPhoneObservation({
      detections: [
        {
          categories: [{ categoryName: 'cell phone', score: 0.25 }],
          boundingBox: { originX: 80, originY: 60, width: 35, height: 70 },
        },
      ],
    });

    expect(belowThreshold).toEqual({
      phoneConfidence: null,
      label: null,
      boundingBox: null,
    });
  });
});
