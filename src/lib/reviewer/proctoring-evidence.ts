import { EVENT_TYPES } from '@/domain/constants';
import { parseIsoTimestamp } from '@/domain/timestamps';
import type {
  ISODateString,
  ProctoringEvidenceRecord,
  TelemetryEvent,
} from '@/domain/types';

export type ProctoringTimelineEventType =
  | 'multiple_faces'
  | 'phone_detected'
  | 'face_absent'
  | 'screen_share_interrupted'
  | 'screen_share_restored'
  | 'camera_interrupted'
  | 'camera_restored'
  | 'fullscreen_exit'
  | 'fullscreen_enter';

export interface ProctoringEvidenceItem {
  readonly id: string;
  readonly evidenceId: string | null;
  readonly eventType: ProctoringTimelineEventType;
  readonly label: string;
  readonly detail: string;
  readonly timestamp: ISODateString;
  readonly secondsFromStart: number | null;
  readonly faceCount: number | null;
  readonly confidence: number | null;
  readonly hasSnapshot: boolean;
  readonly expiresAt: ISODateString | null;
  readonly byteSize: number | null;
  readonly isAlert: boolean;
  readonly details: Record<string, unknown>;
}

export interface ProctoringEvidenceSummary {
  readonly totalAlerts: number;
  readonly multipleFacesCount: number;
  readonly phoneDetectionCount: number;
  readonly faceAbsenceCount: number;
  readonly screenShareInterruptionCount: number;
  readonly cameraInterruptionCount: number;
  readonly fullscreenExitCount: number;
  readonly snapshotCount: number;
  readonly items: readonly ProctoringEvidenceItem[];
}

const ALERT_TYPES = new Set<ProctoringTimelineEventType>([
  'multiple_faces',
  'phone_detected',
  'face_absent',
  'screen_share_interrupted',
  'camera_interrupted',
]);

const PROCTORING_EVENT_TYPES = new Set<string>([
  EVENT_TYPES.MULTIPLE_FACES,
  EVENT_TYPES.PHONE_DETECTED,
  EVENT_TYPES.FACE_ABSENT,
  EVENT_TYPES.SCREEN_SHARE_INTERRUPTED,
  EVENT_TYPES.SCREEN_SHARE_RESTORED,
  EVENT_TYPES.CAMERA_INTERRUPTED,
  EVENT_TYPES.CAMERA_RESTORED,
  EVENT_TYPES.FULLSCREEN_EXIT,
  EVENT_TYPES.FULLSCREEN_ENTER,
]);

function describeProctoringType(
  eventType: ProctoringTimelineEventType,
  faceCount: number | null,
  confidence: number | null,
  reason?: string
): { readonly label: string; readonly detail: string } {
  const confidenceSuffix =
    confidence === null ? '' : ` (${Math.round(confidence * 100)}% confidence)`;

  switch (eventType) {
    case 'multiple_faces':
      return {
        label: 'Possible multiple people in frame',
        detail: `Detected ${faceCount ?? 'multiple'} faces in webcam frame${confidenceSuffix}. Possible alert only.`,
      };
    case 'phone_detected':
      return {
        label: 'Possible mobile phone detected',
        detail: `Visible mobile phone detected in camera view${confidenceSuffix}. Possible alert only.`,
      };
    case 'face_absent':
      return {
        label: 'Possible candidate absence',
        detail: 'No face detected across consecutive webcam frames. Possible alert only.',
      };
    case 'screen_share_interrupted':
      return {
        label: 'Screen sharing interrupted',
        detail: reason
          ? `Entire-screen sharing stopped (${reason}).`
          : 'Entire-screen sharing stopped during the assessment.',
      };
    case 'screen_share_restored':
      return {
        label: 'Screen sharing restored',
        detail: 'Candidate resumed screen sharing.',
      };
    case 'camera_interrupted':
      return {
        label: 'Camera interrupted',
        detail: reason
          ? `Webcam feed stopped or disconnected (${reason}).`
          : 'Webcam feed stopped or disconnected during the assessment.',
      };
    case 'camera_restored':
      return {
        label: 'Camera restored',
        detail: 'Candidate re-enabled webcam feed.',
      };
    case 'fullscreen_exit':
      return {
        label: 'Fullscreen exited',
        detail: 'Candidate exited fullscreen mode.',
      };
    case 'fullscreen_enter':
      return {
        label: 'Fullscreen entered',
        detail: 'Candidate entered fullscreen mode.',
      };
  }
}

function secondsFrom(startedAtMs: number | null, timestamp: string): number | null {
  const eventMs = parseIsoTimestamp(timestamp);

  if (startedAtMs === null || eventMs === null) {
    return null;
  }

  return Math.round((eventMs - startedAtMs) / 1000);
}

/**
 * Builds the reviewer AI proctoring evidence view by merging private snapshot
 * records and telemetry events without double-counting linked records.
 */
export function buildProctoringEvidenceSummary(
  evidenceRecords: readonly ProctoringEvidenceRecord[],
  events: readonly TelemetryEvent[],
  startedAt: ISODateString
): ProctoringEvidenceSummary {
  const startedAtMs = parseIsoTimestamp(startedAt);
  const linkedEvidenceIds = new Set(evidenceRecords.map((record) => record.id));
  const items: ProctoringEvidenceItem[] = [];

  for (const record of evidenceRecords) {
    const reason =
      typeof record.details.reason === 'string' ? record.details.reason : undefined;
    const described = describeProctoringType(
      record.eventType,
      record.faceCount,
      record.confidence,
      reason
    );

    items.push({
      id: `evidence:${record.id}`,
      evidenceId: record.id,
      eventType: record.eventType,
      label: described.label,
      detail: described.detail,
      timestamp: record.capturedAt,
      secondsFromStart: secondsFrom(startedAtMs, record.capturedAt),
      faceCount: record.faceCount,
      confidence: record.confidence,
      hasSnapshot: true,
      expiresAt: record.expiresAt,
      byteSize: record.byteSize,
      isAlert: ALERT_TYPES.has(record.eventType),
      details: record.details,
    });
  }

  for (const event of events) {
    if (!PROCTORING_EVENT_TYPES.has(event.type)) {
      continue;
    }

    const meta = event.metadata as Record<string, unknown>;
    const linkedId =
      typeof meta.evidenceId === 'string' ? meta.evidenceId : null;

    if (linkedId !== null && linkedEvidenceIds.has(linkedId)) {
      continue;
    }

    const eventType = event.type as ProctoringTimelineEventType;
    const faceCount = typeof meta.faceCount === 'number' ? meta.faceCount : null;
    const confidence =
      typeof meta.confidence === 'number' ? meta.confidence : null;
    const reason = typeof meta.reason === 'string' ? meta.reason : undefined;
    const described = describeProctoringType(
      eventType,
      faceCount,
      confidence,
      reason
    );

    items.push({
      id: `event:${event.id}`,
      evidenceId: null,
      eventType,
      label: described.label,
      detail: described.detail,
      timestamp: event.timestamp,
      secondsFromStart: secondsFrom(startedAtMs, event.timestamp),
      faceCount,
      confidence,
      hasSnapshot: false,
      expiresAt: null,
      byteSize: null,
      isAlert: ALERT_TYPES.has(eventType),
      details: meta,
    });
  }

  items.sort((left, right) => left.timestamp.localeCompare(right.timestamp));

  let multipleFacesCount = 0;
  let phoneDetectionCount = 0;
  let faceAbsenceCount = 0;
  let screenShareInterruptionCount = 0;
  let cameraInterruptionCount = 0;
  let fullscreenExitCount = 0;

  for (const item of items) {
    switch (item.eventType) {
      case 'multiple_faces':
        multipleFacesCount += 1;
        break;
      case 'phone_detected':
        phoneDetectionCount += 1;
        break;
      case 'face_absent':
        faceAbsenceCount += 1;
        break;
      case 'screen_share_interrupted':
        screenShareInterruptionCount += 1;
        break;
      case 'camera_interrupted':
        cameraInterruptionCount += 1;
        break;
      case 'fullscreen_exit':
        fullscreenExitCount += 1;
        break;
      default:
        break;
    }
  }

  const totalAlerts =
    multipleFacesCount +
    phoneDetectionCount +
    faceAbsenceCount +
    screenShareInterruptionCount +
    cameraInterruptionCount;

  return {
    totalAlerts,
    multipleFacesCount,
    phoneDetectionCount,
    faceAbsenceCount,
    screenShareInterruptionCount,
    cameraInterruptionCount,
    fullscreenExitCount,
    snapshotCount: evidenceRecords.length,
    items,
  };
}
