import { EVENT_TYPES } from './constants';
import { parseIsoTimestamp } from './timestamps';
import type {
  AssessmentTiming,
  ISODateString,
  TelemetryEvent,
  TelemetryEventType,
  ValidationResult,
} from './types';

/** Metadata keys that each event type may carry. */
const ALLOWED_METADATA_KEYS: Record<TelemetryEventType, readonly string[]> = {
  [EVENT_TYPES.TAB_BLUR]: ['tabId'],
  [EVENT_TYPES.TAB_FOCUS]: ['tabId'],
  [EVENT_TYPES.PASTE]: ['length'],
  [EVENT_TYPES.SNAPSHOT]: ['codeLength'],
  [EVENT_TYPES.SUBMISSION]: ['codeLength'],
  [EVENT_TYPES.FULLSCREEN_EXIT]: ['reason'],
  [EVENT_TYPES.FULLSCREEN_ENTER]: ['reason'],
  [EVENT_TYPES.SCREEN_SHARE_INTERRUPTED]: ['reason', 'displaySurface', 'evidenceId'],
  [EVENT_TYPES.SCREEN_SHARE_RESTORED]: ['reason', 'displaySurface'],
  [EVENT_TYPES.CAMERA_INTERRUPTED]: ['reason', 'evidenceId'],
  [EVENT_TYPES.CAMERA_RESTORED]: ['reason'],
  [EVENT_TYPES.MULTIPLE_FACES]: ['faceCount', 'confidence', 'evidenceId'],
  [EVENT_TYPES.FACE_ABSENT]: ['faceCount', 'confidence', 'evidenceId'],
  [EVENT_TYPES.PHONE_DETECTED]: ['confidence', 'label', 'evidenceId'],
};

/**
 * Keys that could hold clipboard contents or candidate code. They are refused
 * so that a payload can never store what the candidate copied.
 */
const FORBIDDEN_METADATA_KEYS: readonly string[] = [
  'clipboard',
  'clipboardtext',
  'content',
  'code',
  'data',
  'payload',
  'text',
];

const MAX_TAB_ID_LENGTH = 100;

export function isSupportedEventType(
  value: unknown
): value is TelemetryEventType {
  return (
    typeof value === 'string' &&
    (Object.values(EVENT_TYPES) as string[]).includes(value)
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isConfidenceScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

export interface TelemetryValidationOptions {
  /** The session window. Timestamps outside it are refused. */
  readonly timing?: AssessmentTiming;
  /** When given, the event must belong to this session. */
  readonly sessionId?: string;
}

/**
 * Checks an untrusted telemetry payload. A valid payload is returned with a
 * normalised UTC timestamp. Nothing from the clipboard is accepted.
 */
export function validateTelemetryEvent(
  input: unknown,
  options: TelemetryValidationOptions = {}
): ValidationResult<TelemetryEvent> {
  const errors: string[] = [];

  if (!isPlainObject(input)) {
    return { valid: false, errors: ['Event must be an object'] };
  }

  const { id, sessionId, type, timestamp, metadata } = input;

  if (!isNonEmptyString(id)) {
    errors.push('Event id must be a non-empty string');
  }

  if (!isNonEmptyString(sessionId)) {
    errors.push('Event sessionId must be a non-empty string');
  } else if (options.sessionId !== undefined && sessionId !== options.sessionId) {
    errors.push('Event sessionId does not match the session');
  }

  if (!isSupportedEventType(type)) {
    errors.push(`Unsupported event type: ${String(type)}`);
  }

  const timestampMs = validateTimestamp(timestamp, options.timing, errors);

  const metadataValue = metadata === undefined ? {} : metadata;
  const validatedMetadata = isPlainObject(metadataValue)
    ? metadataValue
    : null;

  if (validatedMetadata === null) {
    errors.push('Event metadata must be an object');
  } else if (isSupportedEventType(type)) {
    validateMetadata(type, validatedMetadata, errors);
  }

  if (
    errors.length > 0 ||
    !isSupportedEventType(type) ||
    timestampMs === null ||
    validatedMetadata === null
  ) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    value: {
      id: id as string,
      sessionId: sessionId as string,
      type,
      timestamp: new Date(timestampMs).toISOString(),
      metadata: validatedMetadata,
    } as TelemetryEvent,
  };
}

function validateTimestamp(
  timestamp: unknown,
  timing: AssessmentTiming | undefined,
  errors: string[]
): number | null {
  const timestampMs = parseIsoTimestamp(timestamp);

  if (timestampMs === null) {
    errors.push(
      'Event timestamp must be ISO 8601 with Z or an explicit UTC offset'
    );
    return null;
  }

  if (timing !== undefined) {
    const startedAtMs = parseIsoTimestamp(timing.startedAt);
    const expiresAtMs = parseIsoTimestamp(timing.expiresAt);

    if (startedAtMs === null) {
      errors.push('Session start timestamp is not a valid ISO 8601 timestamp');
      return null;
    }

    if (expiresAtMs === null) {
      errors.push(
        'Session expiry timestamp is not a valid ISO 8601 timestamp'
      );
      return null;
    }

    if (timestampMs < startedAtMs) {
      errors.push('Event timestamp is before the session started');
    }

    // The expiry instant belongs to no one: an event at expiresAt is refused.
    if (timestampMs >= expiresAtMs) {
      errors.push('Event timestamp is at or after the session expiry');
    }
  }

  return timestampMs;
}

function validateMetadata(
  type: TelemetryEventType,
  metadata: Record<string, unknown>,
  errors: string[]
): void {
  const allowedKeys = ALLOWED_METADATA_KEYS[type];

  for (const key of Object.keys(metadata)) {
    const normalisedKey = key.toLowerCase();

    if (FORBIDDEN_METADATA_KEYS.includes(normalisedKey)) {
      errors.push(
        `Metadata key "${key}" is not allowed: clipboard contents and code must not be stored`
      );
      continue;
    }

    if (!allowedKeys.includes(key)) {
      errors.push(`Metadata key "${key}" is not allowed for ${type} events`);
    }
  }

  switch (type) {
    case EVENT_TYPES.TAB_BLUR:
    case EVENT_TYPES.TAB_FOCUS: {
      if (
        metadata.tabId !== undefined &&
        (!isNonEmptyString(metadata.tabId) ||
          metadata.tabId.length > MAX_TAB_ID_LENGTH)
      ) {
        errors.push('tabId must be a non-empty string of 100 characters or less');
      }
      break;
    }
    case EVENT_TYPES.PASTE: {
      if (!isNonNegativeInteger(metadata.length)) {
        errors.push('Paste metadata must have a non-negative integer length');
      }
      break;
    }
    case EVENT_TYPES.SNAPSHOT:
    case EVENT_TYPES.SUBMISSION: {
      if (
        metadata.codeLength !== undefined &&
        !isNonNegativeInteger(metadata.codeLength)
      ) {
        errors.push('codeLength must be a non-negative integer');
      }
      break;
    }
    case EVENT_TYPES.FULLSCREEN_EXIT:
    case EVENT_TYPES.FULLSCREEN_ENTER: {
      if (
        metadata.reason !== undefined &&
        (!isNonEmptyString(metadata.reason) || metadata.reason.length > 200)
      ) {
        errors.push('reason must be a non-empty string of 200 characters or less');
      }
      break;
    }
    case EVENT_TYPES.SCREEN_SHARE_INTERRUPTED:
    case EVENT_TYPES.SCREEN_SHARE_RESTORED: {
      if (
        metadata.reason !== undefined &&
        (!isNonEmptyString(metadata.reason) || metadata.reason.length > 200)
      ) {
        errors.push('reason must be a non-empty string of 200 characters or less');
      }
      if (
        metadata.displaySurface !== undefined &&
        (!isNonEmptyString(metadata.displaySurface) ||
          metadata.displaySurface.length > 40)
      ) {
        errors.push('displaySurface must be a short non-empty string');
      }
      if (
        metadata.evidenceId !== undefined &&
        (!isNonEmptyString(metadata.evidenceId) || metadata.evidenceId.length > 100)
      ) {
        errors.push('evidenceId must be a valid string');
      }
      break;
    }
    case EVENT_TYPES.CAMERA_INTERRUPTED:
    case EVENT_TYPES.CAMERA_RESTORED: {
      if (
        metadata.reason !== undefined &&
        (!isNonEmptyString(metadata.reason) || metadata.reason.length > 200)
      ) {
        errors.push('reason must be a non-empty string of 200 characters or less');
      }
      if (
        metadata.evidenceId !== undefined &&
        (!isNonEmptyString(metadata.evidenceId) || metadata.evidenceId.length > 100)
      ) {
        errors.push('evidenceId must be a valid string');
      }
      break;
    }
    case EVENT_TYPES.MULTIPLE_FACES:
    case EVENT_TYPES.FACE_ABSENT: {
      if (!isNonNegativeInteger(metadata.faceCount)) {
        errors.push('faceCount must be a non-negative integer');
      }
      if (
        metadata.confidence !== undefined &&
        metadata.confidence !== null &&
        !isConfidenceScore(metadata.confidence)
      ) {
        errors.push('confidence must be between 0 and 1');
      }
      if (
        metadata.evidenceId !== undefined &&
        (!isNonEmptyString(metadata.evidenceId) || metadata.evidenceId.length > 100)
      ) {
        errors.push('evidenceId must be a valid string');
      }
      break;
    }
    case EVENT_TYPES.PHONE_DETECTED: {
      if (!isConfidenceScore(metadata.confidence)) {
        errors.push('confidence must be between 0 and 1');
      }
      if (
        metadata.label !== undefined &&
        (!isNonEmptyString(metadata.label) || metadata.label.length > 60)
      ) {
        errors.push('label must be a short non-empty string');
      }
      if (
        metadata.evidenceId !== undefined &&
        (!isNonEmptyString(metadata.evidenceId) || metadata.evidenceId.length > 100)
      ) {
        errors.push('evidenceId must be a valid string');
      }
      break;
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Aggregation                                                                */
/* -------------------------------------------------------------------------- */

interface OrderedEvent {
  readonly event: TelemetryEvent;
  readonly epochMs: number;
}

function orderEvents(events: readonly TelemetryEvent[]): OrderedEvent[] {
  return events
    .map((event) => {
      const epochMs = parseIsoTimestamp(event.timestamp);

      if (epochMs === null) {
        throw new RangeError(`Invalid event timestamp: ${event.timestamp}`);
      }

      return { event, epochMs };
    })
    .sort((left, right) => left.epochMs - right.epochMs);
}

export interface TabActivityPair {
  readonly blurredAt: ISODateString;
  /** When the interval ended, or null when the candidate did not come back. */
  readonly endedAt: ISODateString | null;
  readonly endedBy: 'focus' | 'blur' | null;
  /** Zero when the interval is still open. */
  readonly durationMs: number;
}

export interface TabActivitySummary {
  readonly blurCount: number;
  readonly focusCount: number;
  readonly totalBlurredMs: number;
  readonly pairs: readonly TabActivityPair[];
}

/**
 * Pairs each blur with the next focus event.
 *
 * A blur closes the previous interval, so a repeated blur without a focus ends
 * the earlier interval at that second blur and opens a new one. Each blur thus
 * gets its own timeline entry. A blur that is still open at the end is reported
 * with a null end and zero duration, because its length is unknown.
 */
export function aggregateTabActivity(
  events: readonly TelemetryEvent[]
): TabActivitySummary {
  let blurCount = 0;
  let focusCount = 0;
  let totalBlurredMs = 0;
  let openBlur: { readonly at: ISODateString; readonly epochMs: number } | null =
    null;

  const pairs: TabActivityPair[] = [];

  const closeInterval = (
    startedAt: ISODateString,
    startedAtMs: number,
    endedAt: ISODateString,
    endedAtMs: number,
    endedBy: TabActivityPair['endedBy']
  ): void => {
    const durationMs = Math.max(0, endedAtMs - startedAtMs);

    pairs.push({ blurredAt: startedAt, endedAt, endedBy, durationMs });
    totalBlurredMs += durationMs;
  };

  for (const { event, epochMs } of orderEvents(events)) {
    if (event.type === EVENT_TYPES.TAB_BLUR) {
      blurCount += 1;

      if (openBlur !== null) {
        closeInterval(
          openBlur.at,
          openBlur.epochMs,
          event.timestamp,
          epochMs,
          'blur'
        );
      }

      openBlur = { at: event.timestamp, epochMs };
      continue;
    }

    if (event.type === EVENT_TYPES.TAB_FOCUS) {
      focusCount += 1;

      if (openBlur !== null) {
        closeInterval(
          openBlur.at,
          openBlur.epochMs,
          event.timestamp,
          epochMs,
          'focus'
        );
        openBlur = null;
      }
    }
  }

  if (openBlur !== null) {
    pairs.push({
      blurredAt: openBlur.at,
      endedAt: null,
      endedBy: null,
      durationMs: 0,
    });
  }

  return { blurCount, focusCount, totalBlurredMs, pairs };
}

export function countPasteEvents(events: readonly TelemetryEvent[]): number {
  return events.filter((event) => event.type === EVENT_TYPES.PASTE).length;
}

/**
 * Total length of all pasted text. The text itself is never available. A stored
 * event with a missing or invalid length adds nothing, so the total stays a
 * real number.
 */
export function getTotalPastedLength(
  events: readonly TelemetryEvent[]
): number {
  return events.reduce((total, event) => {
    if (event.type !== EVENT_TYPES.PASTE) {
      return total;
    }

    const length = event.metadata.length;

    if (typeof length !== 'number' || !Number.isFinite(length) || length < 0) {
      return total;
    }

    return total + length;
  }, 0);
}

export function countSnapshotEvents(events: readonly TelemetryEvent[]): number {
  return events.filter((event) => event.type === EVENT_TYPES.SNAPSHOT).length;
}

export interface TelemetrySummary extends TabActivitySummary {
  readonly eventCount: number;
  readonly firstEventAt: ISODateString | null;
  readonly lastEventAt: ISODateString | null;
  readonly pasteCount: number;
  readonly totalPastedLength: number;
  readonly snapshotCount: number;
}

/** One flat summary for a reviewer screen. */
export function summarizeTelemetry(
  events: readonly TelemetryEvent[]
): TelemetrySummary {
  const tabActivity = aggregateTabActivity(events);
  const ordered = orderEvents(events);

  return {
    ...tabActivity,
    eventCount: events.length,
    firstEventAt: ordered[0]?.event.timestamp ?? null,
    lastEventAt: ordered[ordered.length - 1]?.event.timestamp ?? null,
    pasteCount: countPasteEvents(events),
    totalPastedLength: getTotalPastedLength(events),
    snapshotCount: countSnapshotEvents(events),
  };
}
