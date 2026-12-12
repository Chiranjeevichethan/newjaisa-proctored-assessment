import type {
  SessionStatus,
  SubmissionReason,
} from '@/domain/types';

/** A possible signal, never a proof of cheating. */
export interface ActivityWarning {
  readonly code:
    | 'frequent_tab_departures'
    | 'paste_activity'
    | 'large_paste'
    | 'code_shrank_between_snapshots'
    | 'no_telemetry_events';
  readonly label: string;
  readonly detail: string;
  /** `warning` counts as a flag. `notice` is context only. */
  readonly severity: 'warning' | 'notice';
}

export type ActivityTimelineKind =
  | 'tab_blur'
  | 'tab_focus'
  | 'paste'
  | 'snapshot'
  | 'submission'
  | 'fullscreen_exit'
  | 'fullscreen_enter'
  | 'screen_share_interrupted'
  | 'screen_share_restored'
  | 'camera_interrupted'
  | 'camera_restored'
  | 'multiple_faces'
  | 'face_absent'
  | 'phone_detected';

export interface ActivityTimelineEntry {
  readonly id: string;
  readonly kind: ActivityTimelineKind;
  readonly label: string;
  readonly detail: string;
  readonly timestamp: string;
  /** Seconds after the session started, or null if a timestamp is bad. */
  readonly secondsFromStart: number | null;
}

/** One dashboard row. All values come from the database. */
export interface ReviewerRosterEntry {
  readonly sessionId: string;
  readonly candidateName: string;
  readonly candidateEmail: string;
  readonly status: SessionStatus;
  readonly startedAt: string;
  readonly expiresAt: string;
  readonly submittedAt: string | null;
  readonly submissionReason: SubmissionReason | null;
  readonly score: number | null;
  readonly tabSwitchCount: number;
  readonly pasteCount: number;
  readonly pastedCharacters: number;
  readonly snapshotCount: number;
  readonly flagCount: number;
  readonly warnings: readonly ActivityWarning[];
}

export type RosterStatusFilter = 'all' | SessionStatus;

export type RosterSort =
  | 'submission_desc'
  | 'submission_asc'
  | 'name_asc'
  | 'name_desc';

export interface RosterQueryOptions {
  readonly query: string;
  readonly status: RosterStatusFilter;
  readonly flaggedOnly: boolean;
  readonly sort: RosterSort;
}
