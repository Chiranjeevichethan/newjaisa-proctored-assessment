
export const ASSESSMENT_DURATION_SECONDS = 15 * 60;

export const SNAPSHOT_INTERVAL_SECONDS = 30;

export const ASSESSMENT_DURATION_MS =
  ASSESSMENT_DURATION_SECONDS * 1000;

export const SNAPSHOT_INTERVAL_MS =
  SNAPSHOT_INTERVAL_SECONDS * 1000;

export const EVENT_TYPES = {
  TAB_BLUR: 'tab_blur',
  TAB_FOCUS: 'tab_focus',
  PASTE: 'paste',
  SNAPSHOT: 'snapshot',
  SUBMISSION: 'submission',
  FULLSCREEN_EXIT: 'fullscreen_exit',
  FULLSCREEN_ENTER: 'fullscreen_enter',
  SCREEN_SHARE_INTERRUPTED: 'screen_share_interrupted',
  SCREEN_SHARE_RESTORED: 'screen_share_restored',
  CAMERA_INTERRUPTED: 'camera_interrupted',
  CAMERA_RESTORED: 'camera_restored',
  MULTIPLE_FACES: 'multiple_faces',
  FACE_ABSENT: 'face_absent',
  PHONE_DETECTED: 'phone_detected',
} as const;

export const EVIDENCE_EVENT_TYPES = [
  'multiple_faces',
  'phone_detected',
  'face_absent',
  'screen_share_interrupted',
  'camera_interrupted',
] as const;

export const ALLOWED_EVIDENCE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const MAX_EVIDENCE_BYTES = 512 * 1024;

export const DEFAULT_EVIDENCE_RETENTION_DAYS = 30;

export const SESSION_STATUS = {
  IN_PROGRESS: 'in_progress',
  SUBMITTED: 'submitted',
  EXPIRED: 'expired',
} as const;

export const MAX_CODE_LENGTH = 50_000;

/** The languages the editor and the submissions support. */
export const PROGRAMMING_LANGUAGES = [
  'javascript',
  'python',
  'java',
  'c',
  'cpp',
  'sql',
] as const;

export const DEFAULT_PROGRAMMING_LANGUAGE = 'javascript';

/**
 * Default tab-switch policy. Warnings start at 3 genuine departures and the
 * server submits the saved draft at 6, unless a reviewer changes the policy.
 */
export const DEFAULT_PROCTORING_POLICY = {
  warningThreshold: 3,
  autoSubmitThreshold: 6,
  autoSubmitEnabled: true,
} as const;
