import { describe, it, expect } from 'vitest';
import type { AssessmentSession, TelemetryEvent } from '@/domain/types';
import {
  buildRosterEntry,
  computeRosterCounts,
  filterAndSortRoster,
} from '../reviewer/roster';
import type {
  ReviewerRosterEntry,
  RosterQueryOptions,
} from '../reviewer/types';

const STARTED_AT = '2026-12-12T10:00:00.000Z';
const EXPIRES_AT = '2026-12-12T10:15:00.000Z';

function makeSession(
  overrides: Partial<AssessmentSession> = {}
): AssessmentSession {
  return {
    id: 'session-1',
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    status: 'in_progress',
    startedAt: STARTED_AT,
    expiresAt: EXPIRES_AT,
    submittedAt: null,
    score: null,
    reviewerNote: null,
    flaggedCount: 0,
    createdAt: STARTED_AT,
    ...overrides,
  };
}

function makeEntry(
  overrides: Partial<ReviewerRosterEntry> = {}
): ReviewerRosterEntry {
  return {
    sessionId: 'session-1',
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    status: 'submitted',
    startedAt: STARTED_AT,
    expiresAt: EXPIRES_AT,
    submittedAt: '2026-12-12T10:10:00.000Z',
    submissionReason: 'manual',
    score: null,
    tabSwitchCount: 0,
    pasteCount: 0,
    pastedCharacters: 0,
    snapshotCount: 0,
    flagCount: 0,
    warnings: [],
    ...overrides,
  };
}

const DEFAULT_OPTIONS: RosterQueryOptions = {
  query: '',
  status: 'all',
  flaggedOnly: false,
  sort: 'submission_desc',
};

describe('buildRosterEntry', () => {
  it('uses the effective status from the server clock', () => {
    const entry = buildRosterEntry(
      { session: makeSession(), submission: null },
      [],
      '2026-12-12T10:20:00.000Z'
    );

    expect(entry.status).toBe('expired');
  });

  it('takes the submission time and reason from the submission row', () => {
    const entry = buildRosterEntry(
      {
        session: makeSession({ status: 'submitted' }),
        submission: {
          id: 'submission-1',
          sessionId: 'session-1',
          code: 'code',
          language: 'javascript',
          reason: 'expired',
          submittedAt: '2026-12-12T10:14:59.000Z',
        },
      },
      [],
      '2026-12-12T10:20:00.000Z'
    );

    expect(entry.submittedAt).toBe('2026-12-12T10:14:59.000Z');
    expect(entry.submissionReason).toBe('expired');
  });

  it('computes genuine departures and flags from events', () => {
    const events: TelemetryEvent[] = [
      { type: 'tab_blur', seconds: 10 },
      { type: 'tab_focus', seconds: 20 },
      { type: 'tab_blur', seconds: 30 },
      { type: 'tab_focus', seconds: 40 },
      { type: 'tab_blur', seconds: 50 },
      { type: 'tab_focus', seconds: 60 },
    ].map(({ type, seconds }) => ({
      id: `${type}-${seconds}`,
      sessionId: 'session-1',
      type: type as 'tab_blur' | 'tab_focus',
      timestamp: new Date(Date.parse(STARTED_AT) + seconds * 1000).toISOString(),
      metadata: {},
    }));

    const entry = buildRosterEntry(
      { session: makeSession(), submission: null },
      events,
      '2026-12-12T10:05:00.000Z'
    );

    expect(entry.tabSwitchCount).toBe(3);
    expect(entry.flagCount).toBe(1);
  });

  it('ignores repeated blurs in the tab switch count', () => {
    const events: TelemetryEvent[] = [
      { type: 'tab_blur', seconds: 10 },
      { type: 'tab_blur', seconds: 20 },
      { type: 'tab_blur', seconds: 30 },
    ].map(({ type, seconds }) => ({
      id: `${type}-${seconds}`,
      sessionId: 'session-1',
      type: type as 'tab_blur' | 'tab_focus',
      timestamp: new Date(Date.parse(STARTED_AT) + seconds * 1000).toISOString(),
      metadata: {},
    }));

    const entry = buildRosterEntry(
      { session: makeSession(), submission: null },
      events,
      '2026-12-12T10:05:00.000Z'
    );

    expect(entry.tabSwitchCount).toBe(1);
    expect(entry.flagCount).toBe(0);
  });
});

describe('computeRosterCounts', () => {
  it('counts each status and flagged sessions', () => {
    const counts = computeRosterCounts([
      makeEntry({ status: 'in_progress' }),
      makeEntry({ status: 'submitted' }),
      makeEntry({ status: 'submitted', flagCount: 2 }),
      makeEntry({ status: 'expired' }),
    ]);

    expect(counts).toEqual({
      total: 4,
      inProgress: 1,
      submitted: 2,
      expired: 1,
      flagged: 1,
    });
  });

  it('returns zeros for an empty roster', () => {
    expect(computeRosterCounts([])).toEqual({
      total: 0,
      inProgress: 0,
      submitted: 0,
      expired: 0,
      flagged: 0,
    });
  });
});

describe('filterAndSortRoster', () => {
  const entries = [
    makeEntry({
      sessionId: 'a',
      candidateName: 'Asha Rao',
      candidateEmail: 'asha@example.com',
      status: 'submitted',
      submittedAt: '2026-12-12T10:10:00.000Z',
      flagCount: 0,
    }),
    makeEntry({
      sessionId: 'b',
      candidateName: 'Bilal Khan',
      candidateEmail: 'bilal@example.com',
      status: 'in_progress',
      submittedAt: null,
      flagCount: 2,
    }),
    makeEntry({
      sessionId: 'c',
      candidateName: 'Chitra Nair',
      candidateEmail: 'chitra@example.com',
      status: 'expired',
      submittedAt: '2026-12-12T10:12:00.000Z',
      flagCount: 1,
    }),
  ];

  it('searches name and email without case', () => {
    expect(
      filterAndSortRoster(entries, { ...DEFAULT_OPTIONS, query: 'BILAL' }).map(
        (entry) => entry.sessionId
      )
    ).toEqual(['b']);

    expect(
      filterAndSortRoster(entries, {
        ...DEFAULT_OPTIONS,
        query: 'chitra@example',
      }).map((entry) => entry.sessionId)
    ).toEqual(['c']);
  });

  it('filters by status', () => {
    expect(
      filterAndSortRoster(entries, {
        ...DEFAULT_OPTIONS,
        status: 'in_progress',
      }).map((entry) => entry.sessionId)
    ).toEqual(['b']);
  });

  it('filters to flagged sessions only', () => {
    expect(
      filterAndSortRoster(entries, {
        ...DEFAULT_OPTIONS,
        flaggedOnly: true,
      }).map((entry) => entry.sessionId)
    ).toEqual(['c', 'b']);
  });

  it('sorts by newest submission and keeps missing times last', () => {
    expect(
      filterAndSortRoster(entries, DEFAULT_OPTIONS).map(
        (entry) => entry.sessionId
      )
    ).toEqual(['c', 'a', 'b']);
  });

  it('sorts by oldest submission and keeps missing times last', () => {
    expect(
      filterAndSortRoster(entries, {
        ...DEFAULT_OPTIONS,
        sort: 'submission_asc',
      }).map((entry) => entry.sessionId)
    ).toEqual(['a', 'c', 'b']);
  });

  it('sorts by name', () => {
    expect(
      filterAndSortRoster(entries, {
        ...DEFAULT_OPTIONS,
        sort: 'name_asc',
      }).map((entry) => entry.candidateName)
    ).toEqual(['Asha Rao', 'Bilal Khan', 'Chitra Nair']);

    expect(
      filterAndSortRoster(entries, {
        ...DEFAULT_OPTIONS,
        sort: 'name_desc',
      }).map((entry) => entry.candidateName)
    ).toEqual(['Chitra Nair', 'Bilal Khan', 'Asha Rao']);
  });

  it('combines filters', () => {
    expect(
      filterAndSortRoster(entries, {
        query: 'a',
        status: 'submitted',
        flaggedOnly: false,
        sort: 'name_asc',
      }).map((entry) => entry.sessionId)
    ).toEqual(['a']);
  });
});
