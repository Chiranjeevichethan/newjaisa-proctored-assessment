import { getEffectiveStatus } from '@/domain/session';
import type {
  AssessmentSession,
  Submission,
  TelemetryEvent,
} from '@/domain/types';
import { buildActivityReview } from './activity';
import type { ReviewerRosterEntry, RosterQueryOptions } from './types';

export interface ReviewerSessionSource {
  readonly session: AssessmentSession;
  readonly submission: Submission | null;
}

/** Builds one dashboard row from database rows and events. */
export function buildRosterEntry(
  source: ReviewerSessionSource,
  events: readonly TelemetryEvent[],
  now: string
): ReviewerRosterEntry {
  const { session, submission } = source;
  const activity = buildActivityReview(events);

  return {
    sessionId: session.id,
    candidateName: session.candidateName,
    candidateEmail: session.candidateEmail,
    status: getEffectiveStatus(session, now),
    startedAt: session.startedAt,
    expiresAt: session.expiresAt,
    submittedAt: submission?.submittedAt ?? session.submittedAt,
    submissionReason: submission?.reason ?? null,
    score: session.score,
    tabSwitchCount: activity.departures,
    pasteCount: activity.summary.pasteCount,
    pastedCharacters: activity.summary.totalPastedLength,
    snapshotCount: activity.summary.snapshotCount,
    flagCount: activity.flagCount,
    warnings: activity.warnings,
  };
}

/** Groups events by session id for the dashboard. */
export function groupEventsBySession(
  events: readonly TelemetryEvent[]
): Map<string, TelemetryEvent[]> {
  const grouped = new Map<string, TelemetryEvent[]>();

  for (const event of events) {
    const list = grouped.get(event.sessionId);

    if (list === undefined) {
      grouped.set(event.sessionId, [event]);
    } else {
      list.push(event);
    }
  }

  return grouped;
}

/** Builds every dashboard row. Events are grouped by session id. */
export function buildRoster(
  sources: readonly ReviewerSessionSource[],
  eventsBySession: ReadonlyMap<string, readonly TelemetryEvent[]>,
  now: string
): ReviewerRosterEntry[] {
  return sources.map((source) =>
    buildRosterEntry(source, eventsBySession.get(source.session.id) ?? [], now)
  );
}

export interface RosterCounts {
  readonly total: number;
  readonly inProgress: number;
  readonly submitted: number;
  readonly expired: number;
  readonly flagged: number;
}

export function computeRosterCounts(
  entries: readonly ReviewerRosterEntry[]
): RosterCounts {
  return entries.reduce<RosterCounts>(
    (counts, entry) => ({
      total: counts.total + 1,
      inProgress:
        counts.inProgress + (entry.status === 'in_progress' ? 1 : 0),
      submitted: counts.submitted + (entry.status === 'submitted' ? 1 : 0),
      expired: counts.expired + (entry.status === 'expired' ? 1 : 0),
      flagged: counts.flagged + (entry.flagCount > 0 ? 1 : 0),
    }),
    { total: 0, inProgress: 0, submitted: 0, expired: 0, flagged: 0 }
  );
}

function compareNames(
  left: ReviewerRosterEntry,
  right: ReviewerRosterEntry
): number {
  return left.candidateName.localeCompare(right.candidateName);
}

function compareSubmissionTime(
  left: ReviewerRosterEntry,
  right: ReviewerRosterEntry,
  direction: 1 | -1
): number {
  const leftTime = left.submittedAt;
  const rightTime = right.submittedAt;

  // A session without a submission goes last in either direction.
  if (leftTime === null && rightTime === null) {
    return compareNames(left, right);
  }

  if (leftTime === null) {
    return 1;
  }

  if (rightTime === null) {
    return -1;
  }

  const byTime = leftTime.localeCompare(rightTime);

  return byTime === 0 ? compareNames(left, right) : byTime * direction;
}

/** Applies the dashboard search, status filter, flag filter and sort. */
export function filterAndSortRoster(
  entries: readonly ReviewerRosterEntry[],
  options: RosterQueryOptions
): ReviewerRosterEntry[] {
  const query = options.query.trim().toLowerCase();

  const filtered = entries.filter((entry) => {
    if (options.status !== 'all' && entry.status !== options.status) {
      return false;
    }

    if (options.flaggedOnly && entry.flagCount === 0) {
      return false;
    }

    if (query.length === 0) {
      return true;
    }

    return (
      entry.candidateName.toLowerCase().includes(query) ||
      entry.candidateEmail.toLowerCase().includes(query)
    );
  });

  return [...filtered].sort((left, right) => {
    switch (options.sort) {
      case 'submission_desc':
        return compareSubmissionTime(left, right, -1);
      case 'submission_asc':
        return compareSubmissionTime(left, right, 1);
      case 'name_desc':
        return compareNames(right, left);
      case 'name_asc':
        return compareNames(left, right);
    }
  });
}
