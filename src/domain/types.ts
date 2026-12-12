import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  EVENT_TYPES,
  EVIDENCE_EVENT_TYPES,
  PROGRAMMING_LANGUAGES,
  SESSION_STATUS,
} from './constants';

/**
 * An ISO 8601 UTC timestamp, for example `2026-12-12T10:15:00.000Z`.
 * All timestamps in this app come from the server.
 */
export type ISODateString = string;

export type SessionStatus =
  (typeof SESSION_STATUS)[keyof typeof SESSION_STATUS];

export type TelemetryEventType =
  (typeof EVENT_TYPES)[keyof typeof EVENT_TYPES];

/* -------------------------------------------------------------------------- */
/* Assessment sessions                                                        */
/* -------------------------------------------------------------------------- */

export interface AssessmentSession {
  readonly id: string;
  readonly candidateName: string;
  readonly candidateEmail: string;
  readonly status: SessionStatus;
  readonly startedAt: ISODateString;
  readonly expiresAt: ISODateString;
  readonly submittedAt: ISODateString | null;
  readonly score: number | null;
  readonly reviewerNote: string | null;
  readonly flaggedCount: number;
  readonly createdAt: ISODateString;
}

/** Data needed before a session row exists. */
export interface AssessmentTiming {
  readonly startedAt: ISODateString;
  readonly expiresAt: ISODateString;
}

/* -------------------------------------------------------------------------- */
/* Submissions                                                                */
/* -------------------------------------------------------------------------- */

export type SubmissionLanguage = (typeof PROGRAMMING_LANGUAGES)[number];

/**
 * Why the final submission happened. Older rows may be NULL.
 * `tab_policy` means the server submitted after too many tab departures.
 */
export type SubmissionReason = 'manual' | 'expired' | 'tab_policy';

export interface Submission {
  readonly id: string;
  readonly sessionId: string;
  readonly code: string;
  readonly language: SubmissionLanguage;
  /** NULL for submissions that were stored before the reason existed. */
  readonly reason: SubmissionReason | null;
  readonly submittedAt: ISODateString;
}

/** Candidate work that is offered for submission. Not yet persisted. */
export interface SubmissionDraft {
  readonly code: string;
  readonly language?: SubmissionLanguage;
}

export type SubmissionRejectionReason =
  | 'already_submitted'
  | 'session_expired'
  | 'empty_code'
  | 'code_too_long';

export type SubmissionEligibility =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: SubmissionRejectionReason };

/* -------------------------------------------------------------------------- */
/* Telemetry events                                                           */
/* -------------------------------------------------------------------------- */

/**
 * A short identifier for a tab, made by the browser. It is not candidate input.
 */
export interface TabActivityMetadata {
  readonly tabId?: string;
}

/**
 * Only the length of the pasted text is stored. Clipboard contents must never
 * be collected.
 */
export interface PasteMetadata {
  readonly length: number;
}

export interface SnapshotMetadata {
  readonly codeLength: number;
}

export interface SubmissionMetadata {
  readonly codeLength: number;
}

export interface FullscreenMetadata {
  readonly reason?: string;
}

export interface ScreenShareMetadata {
  readonly reason?: string;
  readonly displaySurface?: string;
  readonly evidenceId?: string;
}

export interface CameraMetadata {
  readonly reason?: string;
  readonly evidenceId?: string;
}

export interface FaceDetectionMetadata {
  readonly faceCount: number;
  readonly confidence?: number | null;
  readonly evidenceId?: string;
}

export interface PhoneDetectionMetadata {
  readonly confidence: number;
  readonly label?: string;
  readonly evidenceId?: string;
}

interface TelemetryEventBase<TType extends TelemetryEventType, TMetadata> {
  readonly id: string;
  readonly sessionId: string;
  readonly type: TType;
  readonly timestamp: ISODateString;
  readonly metadata: TMetadata;
}

export type TabBlurEvent = TelemetryEventBase<
  'tab_blur',
  TabActivityMetadata
>;
export type TabFocusEvent = TelemetryEventBase<
  'tab_focus',
  TabActivityMetadata
>;
export type PasteEvent = TelemetryEventBase<'paste', PasteMetadata>;
export type SnapshotEvent = TelemetryEventBase<'snapshot', SnapshotMetadata>;
export type SubmissionEvent = TelemetryEventBase<
  'submission',
  SubmissionMetadata
>;
export type FullscreenExitEvent = TelemetryEventBase<
  'fullscreen_exit',
  FullscreenMetadata
>;
export type FullscreenEnterEvent = TelemetryEventBase<
  'fullscreen_enter',
  FullscreenMetadata
>;
export type ScreenShareInterruptedEvent = TelemetryEventBase<
  'screen_share_interrupted',
  ScreenShareMetadata
>;
export type ScreenShareRestoredEvent = TelemetryEventBase<
  'screen_share_restored',
  ScreenShareMetadata
>;
export type CameraInterruptedEvent = TelemetryEventBase<
  'camera_interrupted',
  CameraMetadata
>;
export type CameraRestoredEvent = TelemetryEventBase<
  'camera_restored',
  CameraMetadata
>;
export type MultipleFacesEvent = TelemetryEventBase<
  'multiple_faces',
  FaceDetectionMetadata
>;
export type FaceAbsentEvent = TelemetryEventBase<
  'face_absent',
  FaceDetectionMetadata
>;
export type PhoneDetectedEvent = TelemetryEventBase<
  'phone_detected',
  PhoneDetectionMetadata
>;

export type TelemetryEvent =
  | TabBlurEvent
  | TabFocusEvent
  | PasteEvent
  | SnapshotEvent
  | SubmissionEvent
  | FullscreenExitEvent
  | FullscreenEnterEvent
  | ScreenShareInterruptedEvent
  | ScreenShareRestoredEvent
  | CameraInterruptedEvent
  | CameraRestoredEvent
  | MultipleFacesEvent
  | FaceAbsentEvent
  | PhoneDetectedEvent;

/* -------------------------------------------------------------------------- */
/* Proctoring evidence snapshots                                              */
/* -------------------------------------------------------------------------- */

export type ProctoringEvidenceEventType =
  (typeof EVIDENCE_EVENT_TYPES)[number];

export type EvidenceMimeType = (typeof ALLOWED_EVIDENCE_MIME_TYPES)[number];

export interface ProctoringEvidenceRecord {
  readonly id: string;
  readonly sessionId: string;
  readonly eventType: ProctoringEvidenceEventType;
  readonly capturedAt: ISODateString;
  readonly faceCount: number | null;
  readonly confidence: number | null;
  readonly mimeType: EvidenceMimeType;
  readonly byteSize: number;
  readonly storageKey: string;
  readonly details: Record<string, unknown>;
  readonly expiresAt: ISODateString;
  readonly createdAt: ISODateString;
}

/* -------------------------------------------------------------------------- */
/* Proctoring policy                                                          */
/* -------------------------------------------------------------------------- */

export interface ProctoringPolicy {
  /** Genuine tab departures that trigger a candidate warning. */
  readonly warningThreshold: number;
  /** Genuine tab departures that trigger automatic submission. */
  readonly autoSubmitThreshold: number;
  readonly autoSubmitEnabled: boolean;
  readonly updatedAt: ISODateString;
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

export type ValidationResult<TValue> =
  | { readonly valid: true; readonly value: TValue }
  | { readonly valid: false; readonly errors: readonly string[] };
