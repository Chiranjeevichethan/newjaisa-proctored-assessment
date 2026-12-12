import { EVENT_TYPES } from '@/domain/constants';
import { summarizeTelemetry, type TelemetrySummary } from '@/domain/telemetry';
import { parseIsoTimestamp } from '@/domain/timestamps';
import { countTabDepartures } from '@/lib/proctoring/tab-policy';
import type {
  ISODateString,
  Submission,
  TelemetryEvent,
} from '@/domain/types';
import type {
  ActivityTimelineEntry,
  ActivityWarning,
} from './types';

/** A candidate who leaves the tab this often gets a warning. */
export const TAB_DEPARTURE_FLAG_THRESHOLD = 3;

/** One paste larger than this many characters gets a warning. */
export const LARGE_PASTE_CHARACTERS = 500;

/** A drop of this many characters between snapshots gets a warning. */
export const SNAPSHOT_SHRINK_THRESHOLD = 200;

export interface ActivityReview {
  readonly summary: TelemetrySummary;
  /** Genuine departures: a repeated blur while away does not count again. */
  readonly departures: number;
  readonly warnings: readonly ActivityWarning[];
  /** Only warnings count as flags. Notices are context. */
  readonly flagCount: number;
}

function countFlags(warnings: readonly ActivityWarning[]): number {
  return warnings.filter((warning) => warning.severity === 'warning').length;
}

function findSnapshotLengths(
  events: readonly TelemetryEvent[]
): Array<{ readonly timestamp: ISODateString; readonly codeLength: number }> {
  return events
    .filter((event) => event.type === EVENT_TYPES.SNAPSHOT)
    .map((event) => {
      const metadata = event.metadata as { codeLength?: unknown };

      return {
        timestamp: event.timestamp,
        codeLength:
          typeof metadata.codeLength === 'number' ? metadata.codeLength : -1,
      };
    })
    .filter((entry) => entry.codeLength >= 0)
    .sort((left, right) => left.timestamp.localeCompare(right.timestamp));
}

/**
 * Builds the reviewer view of the telemetry. Counts are observed facts.
 * Warnings are possible signals only; they can never prove misconduct, and
 * browser telemetry cannot detect a second physical device.
 */
export function buildActivityReview(
  events: readonly TelemetryEvent[]
): ActivityReview {
  const summary = summarizeTelemetry(events);
  const departures = countTabDepartures(events);
  const warnings: ActivityWarning[] = [];

  if (summary.eventCount === 0) {
    warnings.push({
      code: 'no_telemetry_events',
      label: 'No telemetry events',
      detail:
        'The database has no proctoring events for this session. This may mean the candidate left before the monitoring started.',
      severity: 'notice',
    });
  }

  if (departures >= TAB_DEPARTURE_FLAG_THRESHOLD) {
    warnings.push({
      code: 'frequent_tab_departures',
      label: `${departures} tab departures`,
      detail: 'The candidate left the assessment tab several times.',
      severity: 'warning',
    });
  }

  if (summary.pasteCount > 0) {
    warnings.push({
      code: 'paste_activity',
      label: `${summary.pasteCount} paste ${
        summary.pasteCount === 1 ? 'event' : 'events'
      }`,
      detail: `${summary.totalPastedLength} pasted ${
        summary.totalPastedLength === 1 ? 'character' : 'characters'
      }. The clipboard text was never stored.`,
      severity: 'warning',
    });
  }

  if (summary.totalPastedLength >= LARGE_PASTE_CHARACTERS) {
    warnings.push({
      code: 'large_paste',
      label: 'Large paste',
      detail: `One session pasted ${summary.totalPastedLength} characters in total.`,
      severity: 'warning',
    });
  }

  const snapshots = findSnapshotLengths(events);

  for (let index = 1; index < snapshots.length; index += 1) {
    const previous = snapshots[index - 1];
    const current = snapshots[index];

    if (
      previous !== undefined &&
      current !== undefined &&
      previous.codeLength - current.codeLength >= SNAPSHOT_SHRINK_THRESHOLD
    ) {
      warnings.push({
        code: 'code_shrank_between_snapshots',
        label: 'Code got smaller',
        detail: `Saved code length fell from ${previous.codeLength} to ${current.codeLength} characters between snapshots.`,
        severity: 'warning',
      });
      break;
    }
  }

  return {
    summary,
    departures,
    warnings,
    flagCount: countFlags(warnings),
  };
}

function describeSubmissionReason(
  reason: Submission['reason']
): string {
  switch (reason) {
    case 'manual':
      return 'manual';
    case 'expired':
      return 'automatic, timer expired';
    case 'tab_policy':
      return 'automatic, tab-switch policy';
    default:
      return 'not recorded';
  }
}

function describeEvent(event: TelemetryEvent): {
  readonly label: string;
  readonly detail: string;
} {
  switch (event.type) {
    case EVENT_TYPES.TAB_BLUR:
      return {
        label: 'Left the assessment tab',
        detail: 'The browser reported that the tab lost focus.',
      };
    case EVENT_TYPES.TAB_FOCUS:
      return {
        label: 'Returned to the assessment tab',
        detail: 'The browser reported that the tab got focus again.',
      };
    case EVENT_TYPES.PASTE: {
      const length = (event.metadata as { length?: unknown }).length;
      const safeLength = typeof length === 'number' ? length : 0;

      return {
        label: 'Pasted text',
        detail: `${safeLength} ${
          safeLength === 1 ? 'character' : 'characters'
        } pasted. The text itself was not stored.`,
      };
    }
    case EVENT_TYPES.SNAPSHOT: {
      const codeLength = (event.metadata as { codeLength?: unknown })
        .codeLength;
      const safeLength = typeof codeLength === 'number' ? codeLength : 0;

      return {
        label: 'Automatic snapshot',
        detail: `Saved code length: ${safeLength} characters.`,
      };
    }
    case EVENT_TYPES.SUBMISSION: {
      const codeLength = (event.metadata as { codeLength?: unknown })
        .codeLength;

      return {
        label: 'Submission event',
        detail:
          typeof codeLength === 'number'
            ? `Code length at submission: ${codeLength} characters.`
            : 'The submission was recorded.',
      };
    }
    case EVENT_TYPES.FULLSCREEN_EXIT:
      return {
        label: 'Exited fullscreen',
        detail: 'The browser exited fullscreen mode.',
      };
    case EVENT_TYPES.FULLSCREEN_ENTER:
      return {
        label: 'Entered fullscreen',
        detail: 'The browser entered fullscreen mode.',
      };
    case EVENT_TYPES.SCREEN_SHARE_INTERRUPTED:
      return {
        label: 'Screen sharing interrupted',
        detail: 'Entire-screen sharing stopped during the session.',
      };
    case EVENT_TYPES.SCREEN_SHARE_RESTORED:
      return {
        label: 'Screen sharing restored',
        detail: 'Candidate re-shared their screen.',
      };
    case EVENT_TYPES.CAMERA_INTERRUPTED:
      return {
        label: 'Camera interrupted',
        detail: 'Webcam stream stopped or disconnected.',
      };
    case EVENT_TYPES.CAMERA_RESTORED:
      return {
        label: 'Camera restored',
        detail: 'Candidate reconnected the webcam.',
      };
    case EVENT_TYPES.MULTIPLE_FACES: {
      const faceCount = (event.metadata as { faceCount?: unknown }).faceCount;
      return {
        label: 'Possible multiple people detected',
        detail: `Possible alert: ${typeof faceCount === 'number' ? faceCount : 'multiple'} faces observed in webcam frame.`,
      };
    }
    case EVENT_TYPES.FACE_ABSENT:
      return {
        label: 'Possible face absence',
        detail: 'Possible alert: no face observed across consecutive frames.',
      };
    case EVENT_TYPES.PHONE_DETECTED:
      return {
        label: 'Possible mobile phone detected',
        detail: 'Possible alert: mobile phone detected in camera frame.',
      };
  }
}

/**
 * Builds the chronological timeline. The submission is added from the
 * submission row, because the candidate APIs do not store a submission event.
 */
export function buildActivityTimeline(
  events: readonly TelemetryEvent[],
  submission: Pick<Submission, 'submittedAt' | 'reason'> | null,
  startedAt: ISODateString
): ActivityTimelineEntry[] {
  const startedAtMs = parseIsoTimestamp(startedAt);
  // Stable sort: events with the same millisecond keep their stored order.
  const orderedEvents = [...events].sort(
    (left, right) =>
      (parseIsoTimestamp(left.timestamp) ?? 0) -
      (parseIsoTimestamp(right.timestamp) ?? 0)
  );

  let isAway = false;
  let departureCount = 0;

  const timeline: ActivityTimelineEntry[] = orderedEvents.map((event) => {
    const described = describeEvent(event);
    const eventMs = parseIsoTimestamp(event.timestamp);
    let label = described.label;
    let detail = described.detail;

    if (event.type === EVENT_TYPES.TAB_BLUR) {
      if (isAway) {
        label = 'Tab blur repeated';
        detail =
          'The tab blurred again while the candidate was already away. This is not counted as a new departure.';
      } else {
        isAway = true;
        departureCount += 1;
        detail = `Departure ${departureCount} recorded. The browser reported that the tab lost focus.`;
      }
    } else if (event.type === EVENT_TYPES.TAB_FOCUS) {
      const wasAway = isAway;
      isAway = false;

      if (wasAway) {
        detail = `Returned after departure ${departureCount}. The browser reported that the tab got focus again.`;
      }
    }

    return {
      id: event.id,
      kind: event.type,
      label,
      detail,
      timestamp: event.timestamp,
      secondsFromStart:
        startedAtMs === null || eventMs === null
          ? null
          : Math.round((eventMs - startedAtMs) / 1000),
    };
  });

  if (submission !== null) {
    const submittedAtMs = parseIsoTimestamp(submission.submittedAt);

    timeline.push({
      id: 'submission-record',
      kind: 'submission',
      label: 'Assessment submitted',
      detail:
        submission.reason === null
          ? 'Stored submission. The reason was not recorded for this session.'
          : `Stored submission (${describeSubmissionReason(
              submission.reason
            )}).`,
      timestamp: submission.submittedAt,
      secondsFromStart:
        startedAtMs === null || submittedAtMs === null
          ? null
          : Math.round((submittedAtMs - startedAtMs) / 1000),
    });
  }

  // Stable sort: entries from the same moment keep the order they were built.
  return timeline.sort((left, right) =>
    left.timestamp.localeCompare(right.timestamp)
  );
}
