import { EVENT_TYPES, SESSION_STATUS } from '@/domain/constants';
import { parseIsoTimestamp } from '@/domain/timestamps';
import type {
  ProctoringPolicy,
  SessionStatus,
  TelemetryEvent,
} from '@/domain/types';

/** Policy fields that a candidate browser may see. */
export interface ProctoringPolicyView {
  readonly warningThreshold: number;
  readonly autoSubmitThreshold: number;
  readonly autoSubmitEnabled: boolean;
}

function orderByTime(events: readonly TelemetryEvent[]): TelemetryEvent[] {
  // The sort is stable, so events with the same millisecond keep their stored
  // order. Comparing random ids here would make the count nondeterministic.
  return [...events].sort(
    (left, right) =>
      (parseIsoTimestamp(left.timestamp) ?? 0) -
      (parseIsoTimestamp(right.timestamp) ?? 0)
  );
}

/**
 * Counts genuine tab departures.
 *
 * A departure starts at a `tab_blur` while the candidate is present. A repeated
 * blur while the tab is already away is ignored, so duplicate events do not
 * inflate the count. A `tab_focus` brings the candidate back. A missing focus
 * leaves the tab away; the next blur still does not add a departure.
 */
export function countTabDepartures(
  events: readonly TelemetryEvent[]
): number {
  let isAway = false;
  let departures = 0;

  for (const event of orderByTime(events)) {
    if (event.type === EVENT_TYPES.TAB_BLUR) {
      if (!isAway) {
        isAway = true;
        departures += 1;
      }
      continue;
    }

    if (event.type === EVENT_TYPES.TAB_FOCUS) {
      isAway = false;
    }
  }

  return departures;
}

/** True when the last tab event left the candidate away. */
export function isCandidateAway(
  events: readonly TelemetryEvent[]
): boolean {
  let isAway = false;

  for (const event of orderByTime(events)) {
    if (event.type === EVENT_TYPES.TAB_BLUR) {
      isAway = true;
    } else if (event.type === EVENT_TYPES.TAB_FOCUS) {
      isAway = false;
    }
  }

  return isAway;
}

export function isWarningReached(
  departures: number,
  policy: ProctoringPolicyView
): boolean {
  return departures >= policy.warningThreshold;
}

/**
 * Server-side decision. The browser never sends this result and cannot change
 * the thresholds. Automatic submission only happens while the session is still
 * open; an expired session is handled by the expiry submission.
 */
export function shouldAutoSubmitForTabs(input: {
  readonly departures: number;
  readonly policy: ProctoringPolicyView;
  readonly status: SessionStatus;
}): boolean {
  if (!input.policy.autoSubmitEnabled) {
    return false;
  }

  if (input.status !== SESSION_STATUS.IN_PROGRESS) {
    return false;
  }

  return input.departures >= input.policy.autoSubmitThreshold;
}

/** Fields a candidate may see; the storage timestamp stays on the server. */
export function toProctoringPolicyView(
  policy: Pick<
    ProctoringPolicy,
    'warningThreshold' | 'autoSubmitThreshold' | 'autoSubmitEnabled'
  >
): ProctoringPolicyView {
  return {
    warningThreshold: policy.warningThreshold,
    autoSubmitThreshold: policy.autoSubmitThreshold,
    autoSubmitEnabled: policy.autoSubmitEnabled,
  };
}
