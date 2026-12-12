import { describe, it, expect } from 'vitest';
import type { TelemetryEvent } from '@/domain/types';
import {
  buildActivityReview,
  buildActivityTimeline,
} from '../reviewer/activity';

const STARTED_AT = '2026-12-12T10:00:00.000Z';

function at(seconds: number): string {
  return new Date(Date.parse(STARTED_AT) + seconds * 1000).toISOString();
}

function tabBlur(seconds: number, id = `blur-${seconds}`): TelemetryEvent {
  return {
    id,
    sessionId: 'session-1',
    type: 'tab_blur',
    timestamp: at(seconds),
    metadata: {},
  };
}

function tabFocus(seconds: number, id = `focus-${seconds}`): TelemetryEvent {
  return {
    id,
    sessionId: 'session-1',
    type: 'tab_focus',
    timestamp: at(seconds),
    metadata: {},
  };
}

function paste(
  seconds: number,
  length: number,
  id = `paste-${seconds}`
): TelemetryEvent {
  return {
    id,
    sessionId: 'session-1',
    type: 'paste',
    timestamp: at(seconds),
    metadata: { length },
  };
}

function snapshot(seconds: number, codeLength: number): TelemetryEvent {
  return {
    id: `snapshot-${seconds}`,
    sessionId: 'session-1',
    type: 'snapshot',
    timestamp: at(seconds),
    metadata: { codeLength },
  };
}

describe('buildActivityReview', () => {
  it('reports an empty session as a notice, not a flag', () => {
    const review = buildActivityReview([]);

    expect(review.summary.eventCount).toBe(0);
    expect(review.flagCount).toBe(0);
    expect(review.warnings).toHaveLength(1);
    expect(review.warnings[0]?.code).toBe('no_telemetry_events');
    expect(review.warnings[0]?.severity).toBe('notice');
  });

  it('counts observed tab and paste activity', () => {
    const review = buildActivityReview([
      tabBlur(10),
      tabFocus(20),
      paste(30, 12),
      snapshot(40, 100),
    ]);

    expect(review.summary.blurCount).toBe(1);
    expect(review.summary.focusCount).toBe(1);
    expect(review.summary.pasteCount).toBe(1);
    expect(review.summary.totalPastedLength).toBe(12);
    expect(review.summary.snapshotCount).toBe(1);
    expect(review.flagCount).toBe(1);
    expect(review.warnings.map((warning) => warning.code)).toEqual([
      'paste_activity',
    ]);
  });

  it('flags three or more genuine tab departures', () => {
    const twoDepartures = buildActivityReview([
      tabBlur(10),
      tabFocus(20),
      tabBlur(30),
      tabFocus(40),
    ]);

    expect(twoDepartures.departures).toBe(2);
    expect(
      twoDepartures.warnings.some(
        (warning) => warning.code === 'frequent_tab_departures'
      )
    ).toBe(false);

    const threeDepartures = buildActivityReview([
      tabBlur(10),
      tabFocus(20),
      tabBlur(30),
      tabFocus(40),
      tabBlur(50),
      tabFocus(60),
    ]);

    expect(threeDepartures.departures).toBe(3);
    expect(
      threeDepartures.warnings.some(
        (warning) => warning.code === 'frequent_tab_departures'
      )
    ).toBe(true);
    expect(threeDepartures.flagCount).toBe(1);
  });

  it('does not count repeated blurs as new departures', () => {
    const review = buildActivityReview([
      tabBlur(10),
      tabBlur(15),
      tabBlur(20),
      tabFocus(25),
    ]);

    expect(review.departures).toBe(1);
    expect(review.summary.blurCount).toBe(3);
  });

  it('flags a large total paste volume', () => {
    const review = buildActivityReview([paste(10, 400), paste(20, 200)]);

    expect(review.summary.totalPastedLength).toBe(600);
    expect(review.warnings.map((warning) => warning.code)).toEqual([
      'paste_activity',
      'large_paste',
    ]);
  });

  it('flags code that shrank between snapshots', () => {
    const review = buildActivityReview([
      snapshot(10, 800),
      snapshot(40, 300),
    ]);

    expect(
      review.warnings.some(
        (warning) => warning.code === 'code_shrank_between_snapshots'
      )
    ).toBe(true);
  });

  it('does not flag a small snapshot change', () => {
    const review = buildActivityReview([
      snapshot(10, 800),
      snapshot(40, 650),
    ]);

    expect(review.warnings).toHaveLength(0);
  });

  it('does not count notices as flags', () => {
    const review = buildActivityReview([]);

    expect(review.warnings).toHaveLength(1);
    expect(review.flagCount).toBe(0);
  });
});

describe('buildActivityTimeline', () => {
  const submission = {
    submittedAt: at(500),
    reason: 'manual' as const,
  };

  it('orders events by time and adds the submission record', () => {
    const timeline = buildActivityTimeline(
      [paste(30, 10), tabBlur(10), snapshot(20, 50)],
      submission,
      STARTED_AT
    );

    expect(timeline.map((entry) => entry.kind)).toEqual([
      'tab_blur',
      'snapshot',
      'paste',
      'submission',
    ]);
    expect(timeline[0]?.secondsFromStart).toBe(10);
    expect(timeline[3]?.secondsFromStart).toBe(500);
  });

  it('describes paste events with a length only', () => {
    const timeline = buildActivityTimeline(
      [paste(12, 7)],
      null,
      STARTED_AT
    );

    expect(timeline[0]?.label).toBe('Pasted text');
    expect(timeline[0]?.detail).toContain('7 characters');
    expect(timeline[0]?.detail).not.toContain('clipboard text');
  });

  it('names an automatic submission', () => {
    const timeline = buildActivityTimeline([], { submittedAt: at(900), reason: 'expired' }, STARTED_AT);

    expect(timeline).toHaveLength(1);
    expect(timeline[0]?.detail).toContain('automatic');
  });

  it('marks a submission without a stored reason', () => {
    const timeline = buildActivityTimeline(
      [],
      { submittedAt: at(900), reason: null },
      STARTED_AT
    );

    expect(timeline[0]?.detail).toContain('not recorded');
  });

  it('returns an empty timeline when there are no events and no submission', () => {
    expect(buildActivityTimeline([], null, STARTED_AT)).toEqual([]);
  });
});
