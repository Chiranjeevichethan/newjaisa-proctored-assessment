import { describe, it, expect } from 'vitest';
import {
  aggregateTabActivity,
  countPasteEvents,
  countSnapshotEvents,
  getTotalPastedLength,
  isSupportedEventType,
  summarizeTelemetry,
  validateTelemetryEvent,
} from '../telemetry';
import type {
  PasteEvent,
  SnapshotEvent,
  TabBlurEvent,
  TabFocusEvent,
  TelemetryEvent,
} from '../types';

const SESSION_ID = 'session-1';
const STARTED_AT = '2026-12-12T10:00:00.000Z';
const EXPIRES_AT = '2026-12-12T10:15:00.000Z';
const TIMING = { startedAt: STARTED_AT, expiresAt: EXPIRES_AT };

const METADATA_BY_TYPE: Record<string, Record<string, unknown>> = {
  tab_blur: {},
  tab_focus: { tabId: 'tab-1' },
  paste: { length: 4 },
  snapshot: { codeLength: 10 },
  submission: { codeLength: 10 },
};

function rawEvent(
  type: string,
  timestamp: string,
  metadata: Record<string, unknown> = METADATA_BY_TYPE[type] ?? {}
) {
  return {
    id: 'event-1',
    sessionId: SESSION_ID,
    type,
    timestamp,
    metadata,
  };
}

function rawPaste(overrides: Record<string, unknown> = {}) {
  return {
    id: 'event-1',
    sessionId: SESSION_ID,
    type: 'paste',
    timestamp: '2026-12-12T10:01:00.000Z',
    metadata: { length: 12 },
    ...overrides,
  };
}

let nextId = 0;

function tabBlur(at: string): TabBlurEvent {
  nextId += 1;
  return {
    id: `blur-${nextId}`,
    sessionId: SESSION_ID,
    type: 'tab_blur',
    timestamp: at,
    metadata: {},
  };
}

function tabFocus(at: string): TabFocusEvent {
  nextId += 1;
  return {
    id: `focus-${nextId}`,
    sessionId: SESSION_ID,
    type: 'tab_focus',
    timestamp: at,
    metadata: {},
  };
}

function paste(at: string, length = 10): PasteEvent {
  nextId += 1;
  return {
    id: `paste-${nextId}`,
    sessionId: SESSION_ID,
    type: 'paste',
    timestamp: at,
    metadata: { length },
  };
}

function snapshot(at: string, codeLength = 100): SnapshotEvent {
  nextId += 1;
  return {
    id: `snapshot-${nextId}`,
    sessionId: SESSION_ID,
    type: 'snapshot',
    timestamp: at,
    metadata: { codeLength },
  };
}

describe('isSupportedEventType', () => {
  it('accepts every supported event type', () => {
    for (const type of [
      'tab_blur',
      'tab_focus',
      'paste',
      'snapshot',
      'submission',
    ]) {
      expect(isSupportedEventType(type)).toBe(true);
    }
  });

  it('rejects unknown values', () => {
    expect(isSupportedEventType('keypress')).toBe(false);
    expect(isSupportedEventType(undefined)).toBe(false);
    expect(isSupportedEventType(1)).toBe(false);
  });
});

describe('validateTelemetryEvent', () => {
  it('accepts a valid paste event', () => {
    const result = validateTelemetryEvent(rawPaste(), {
      sessionId: SESSION_ID,
      timing: TIMING,
    });

    expect(result).toEqual({
      valid: true,
      value: {
        id: 'event-1',
        sessionId: SESSION_ID,
        type: 'paste',
        timestamp: '2026-12-12T10:01:00.000Z',
        metadata: { length: 12 },
      },
    });
  });

  it('accepts a valid snapshot event', () => {
    const result = validateTelemetryEvent(
      rawEvent('snapshot', '2026-12-12T10:02:00.000Z'),
      { timing: TIMING }
    );

    expect(result.valid).toBe(true);
  });

  it('accepts a valid submission event', () => {
    const result = validateTelemetryEvent(
      rawEvent('submission', '2026-12-12T10:03:00.000Z'),
      { timing: TIMING }
    );

    expect(result.valid).toBe(true);
  });

  it('accepts an event at exactly the session start', () => {
    expect(
      validateTelemetryEvent(rawPaste({ timestamp: STARTED_AT }), {
        timing: TIMING,
      }).valid
    ).toBe(true);
  });

  it('refuses an event at exactly the session expiry', () => {
    const result = validateTelemetryEvent(
      rawPaste({ timestamp: EXPIRES_AT }),
      { timing: TIMING }
    );

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors.join(' ')).toContain('at or after the session expiry');
    }
  });

  it('refuses the expiry instant for every event type', () => {
    for (const type of [
      'tab_blur',
      'tab_focus',
      'paste',
      'snapshot',
      'submission',
    ]) {
      expect(
        validateTelemetryEvent(rawEvent(type, EXPIRES_AT), { timing: TIMING })
          .valid
      ).toBe(false);
    }
  });

  it('accepts one millisecond before expiry for every event type', () => {
    for (const type of [
      'tab_blur',
      'tab_focus',
      'paste',
      'snapshot',
      'submission',
    ]) {
      expect(
        validateTelemetryEvent(
          rawEvent(type, '2026-12-12T10:14:59.999Z'),
          { timing: TIMING }
        ).valid
      ).toBe(true);
    }
  });

  it('normalises a timestamp with an offset to UTC', () => {
    const result = validateTelemetryEvent(
      rawPaste({ timestamp: '2026-12-12T15:31:00+05:30' }),
      { timing: TIMING }
    );

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.value.timestamp).toBe('2026-12-12T10:01:00.000Z');
    }
  });

  it('compares an offset timestamp with the session window', () => {
    // 10:16:00Z is after expiry, written in +05:30.
    expect(
      validateTelemetryEvent(rawPaste({ timestamp: '2026-12-12T15:46:00+05:30' }), {
        timing: TIMING,
      }).valid
    ).toBe(false);
  });

  it('accepts tab metadata with a tab id', () => {
    const result = validateTelemetryEvent({
      id: 'event-2',
      sessionId: SESSION_ID,
      type: 'tab_blur',
      timestamp: STARTED_AT,
      metadata: { tabId: 'tab-1' },
    });

    expect(result.valid).toBe(true);
  });

  it('defaults missing metadata to an empty object', () => {
    const result = validateTelemetryEvent({
      id: 'event-3',
      sessionId: SESSION_ID,
      type: 'tab_focus',
      timestamp: STARTED_AT,
    });

    expect(result).toEqual({
      valid: true,
      value: {
        id: 'event-3',
        sessionId: SESSION_ID,
        type: 'tab_focus',
        timestamp: STARTED_AT,
        metadata: {},
      },
    });
  });

  it('rejects a non-object payload', () => {
    expect(validateTelemetryEvent(null)).toEqual({
      valid: false,
      errors: ['Event must be an object'],
    });
    expect(validateTelemetryEvent('paste').valid).toBe(false);
    expect(validateTelemetryEvent([]).valid).toBe(false);
  });

  it('rejects an unsupported event type', () => {
    const result = validateTelemetryEvent(rawPaste({ type: 'keypress' }));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors.join(' ')).toContain('Unsupported event type');
    }
  });

  it('rejects a missing session id', () => {
    expect(validateTelemetryEvent(rawPaste({ sessionId: '' })).valid).toBe(
      false
    );
    expect(validateTelemetryEvent(rawPaste({ sessionId: 5 })).valid).toBe(false);
  });

  it('rejects an event for another session', () => {
    const result = validateTelemetryEvent(rawPaste(), {
      sessionId: 'another-session',
    });

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors.join(' ')).toContain('does not match');
    }
  });

  it('rejects an invalid timestamp', () => {
    expect(
      validateTelemetryEvent(rawPaste({ timestamp: 'not-a-date' })).valid
    ).toBe(false);
    expect(validateTelemetryEvent(rawPaste({ timestamp: 12345 })).valid).toBe(
      false
    );
  });

  it('rejects a timezone-less timestamp', () => {
    const result = validateTelemetryEvent(
      rawPaste({ timestamp: '2026-12-12T10:01:00' })
    );

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors.join(' ')).toContain('UTC offset');
    }
  });

  it('rejects a loose timestamp that Date.parse would accept', () => {
    for (const timestamp of ['0', '12/12/2026 10:00', 'Dec 12, 2026']) {
      expect(validateTelemetryEvent(rawPaste({ timestamp })).valid).toBe(false);
    }
  });

  it('rejects an event before the session started', () => {
    expect(
      validateTelemetryEvent(rawPaste({ timestamp: '2026-12-12T09:59:59.999Z' }), {
        timing: TIMING,
      }).valid
    ).toBe(false);
  });

  it('rejects an event one millisecond after expiry', () => {
    const result = validateTelemetryEvent(
      rawPaste({ timestamp: '2026-12-12T10:15:00.001Z' }),
      { timing: TIMING }
    );

    expect(result.valid).toBe(false);
  });

  it('rejects invalid session timing options', () => {
    expect(
      validateTelemetryEvent(rawPaste(), {
        timing: { startedAt: 'bad', expiresAt: EXPIRES_AT },
      }).valid
    ).toBe(false);

    expect(
      validateTelemetryEvent(rawPaste(), {
        timing: { startedAt: STARTED_AT, expiresAt: '2026-12-12T10:15:00' },
      }).valid
    ).toBe(false);
  });

  it('rejects clipboard contents in paste metadata', () => {
    const result = validateTelemetryEvent(
      rawPaste({ metadata: { length: 12, content: 'secret code' } })
    );

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors.join(' ')).toContain('clipboard contents');
    }
  });

  it('rejects clipboard contents whatever the key case', () => {
    expect(
      validateTelemetryEvent(rawPaste({ metadata: { length: 12, Text: 'abc' } }))
        .valid
    ).toBe(false);
  });

  it('rejects unknown metadata keys', () => {
    const result = validateTelemetryEvent(
      rawPaste({ metadata: { length: 12, note: 'hello' } })
    );

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors.join(' ')).toContain('"note" is not allowed');
    }
  });

  it('rejects a missing, negative or fractional paste length', () => {
    for (const metadata of [
      {},
      { length: -1 },
      { length: 1.5 },
      { length: '5' },
      { length: Number.NaN },
      { length: Number.POSITIVE_INFINITY },
    ]) {
      expect(validateTelemetryEvent(rawPaste({ metadata })).valid).toBe(false);
    }
  });

  it('accepts a zero paste length', () => {
    expect(
      validateTelemetryEvent(rawPaste({ metadata: { length: 0 } })).valid
    ).toBe(true);
  });

  it('rejects non-object metadata', () => {
    expect(validateTelemetryEvent(rawPaste({ metadata: 'length=12' })).valid).toBe(
      false
    );
    expect(validateTelemetryEvent(rawPaste({ metadata: [] })).valid).toBe(false);
  });

  it('rejects an empty tab id', () => {
    const result = validateTelemetryEvent({
      id: 'event-4',
      sessionId: SESSION_ID,
      type: 'tab_focus',
      timestamp: STARTED_AT,
      metadata: { tabId: '' },
    });

    expect(result.valid).toBe(false);
  });

  it('rejects a tab id longer than 100 characters', () => {
    const result = validateTelemetryEvent({
      id: 'event-5',
      sessionId: SESSION_ID,
      type: 'tab_focus',
      timestamp: STARTED_AT,
      metadata: { tabId: 'a'.repeat(101) },
    });

    expect(result.valid).toBe(false);
  });

  it('rejects a negative code length on a snapshot', () => {
    const result = validateTelemetryEvent({
      id: 'event-6',
      sessionId: SESSION_ID,
      type: 'snapshot',
      timestamp: STARTED_AT,
      metadata: { codeLength: -5 },
    });

    expect(result.valid).toBe(false);
  });

  it('reports every problem in one result', () => {
    const result = validateTelemetryEvent({
      id: '',
      sessionId: '',
      type: 'keypress',
      timestamp: 'nope',
    });

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors.length).toBeGreaterThanOrEqual(4);
    }
  });
});

describe('aggregateTabActivity', () => {
  it('returns zeros for no events', () => {
    expect(aggregateTabActivity([])).toEqual({
      blurCount: 0,
      focusCount: 0,
      totalBlurredMs: 0,
      pairs: [],
    });
  });

  it('pairs a blur with the next focus event', () => {
    const summary = aggregateTabActivity([
      tabBlur('2026-12-12T10:01:00.000Z'),
      tabFocus('2026-12-12T10:01:30.000Z'),
    ]);

    expect(summary.blurCount).toBe(1);
    expect(summary.focusCount).toBe(1);
    expect(summary.totalBlurredMs).toBe(30_000);
    expect(summary.pairs).toEqual([
      {
        blurredAt: '2026-12-12T10:01:00.000Z',
        endedAt: '2026-12-12T10:01:30.000Z',
        endedBy: 'focus',
        durationMs: 30_000,
      },
    ]);
  });

  it('records a zero-length interval when blur and focus share a time', () => {
    const summary = aggregateTabActivity([
      tabBlur('2026-12-12T10:01:00.000Z'),
      tabFocus('2026-12-12T10:01:00.000Z'),
    ]);

    expect(summary.totalBlurredMs).toBe(0);
    expect(summary.pairs).toHaveLength(1);
    expect(summary.pairs[0]?.durationMs).toBe(0);
  });

  it('counts several blur and focus cycles', () => {
    const summary = aggregateTabActivity([
      tabBlur('2026-12-12T10:01:00.000Z'),
      tabFocus('2026-12-12T10:01:10.000Z'),
      tabBlur('2026-12-12T10:05:00.000Z'),
      tabFocus('2026-12-12T10:05:20.000Z'),
    ]);

    expect(summary.blurCount).toBe(2);
    expect(summary.focusCount).toBe(2);
    expect(summary.totalBlurredMs).toBe(30_000);
    expect(summary.pairs).toHaveLength(2);
    expect(summary.pairs.map((pair) => pair.endedBy)).toEqual(['focus', 'focus']);
  });

  it('sorts events that arrive out of order', () => {
    const summary = aggregateTabActivity([
      tabFocus('2026-12-12T10:01:30.000Z'),
      tabBlur('2026-12-12T10:01:00.000Z'),
    ]);

    expect(summary.totalBlurredMs).toBe(30_000);
  });

  it('reports a blur without a focus event', () => {
    const summary = aggregateTabActivity([tabBlur('2026-12-12T10:14:00.000Z')]);

    expect(summary.blurCount).toBe(1);
    expect(summary.focusCount).toBe(0);
    expect(summary.totalBlurredMs).toBe(0);
    expect(summary.pairs).toEqual([
      {
        blurredAt: '2026-12-12T10:14:00.000Z',
        endedAt: null,
        endedBy: null,
        durationMs: 0,
      },
    ]);
  });

  it('ignores a focus event without a blur', () => {
    const summary = aggregateTabActivity([
      tabFocus('2026-12-12T10:01:00.000Z'),
    ]);

    expect(summary.focusCount).toBe(1);
    expect(summary.pairs).toEqual([]);
  });

  it('closes the previous interval when a blur repeats', () => {
    const summary = aggregateTabActivity([
      tabBlur('2026-12-12T10:01:00.000Z'),
      tabBlur('2026-12-12T10:01:05.000Z'),
      tabFocus('2026-12-12T10:01:10.000Z'),
    ]);

    expect(summary.blurCount).toBe(2);
    expect(summary.focusCount).toBe(1);
    expect(summary.totalBlurredMs).toBe(10_000);
    expect(summary.pairs).toEqual([
      {
        blurredAt: '2026-12-12T10:01:00.000Z',
        endedAt: '2026-12-12T10:01:05.000Z',
        endedBy: 'blur',
        durationMs: 5_000,
      },
      {
        blurredAt: '2026-12-12T10:01:05.000Z',
        endedAt: '2026-12-12T10:01:10.000Z',
        endedBy: 'focus',
        durationMs: 5_000,
      },
    ]);
  });

  it('keeps one pair per blur for three blur events in a row', () => {
    const summary = aggregateTabActivity([
      tabBlur('2026-12-12T10:01:00.000Z'),
      tabBlur('2026-12-12T10:01:01.000Z'),
      tabBlur('2026-12-12T10:01:02.000Z'),
    ]);

    expect(summary.blurCount).toBe(3);
    expect(summary.pairs).toHaveLength(3);
    expect(summary.pairs.map((pair) => pair.endedBy)).toEqual([
      'blur',
      'blur',
      null,
    ]);
    expect(summary.totalBlurredMs).toBe(2_000);
  });

  it('ignores paste and snapshot events', () => {
    const summary = aggregateTabActivity([
      paste('2026-12-12T10:01:00.000Z'),
      snapshot('2026-12-12T10:01:30.000Z'),
    ]);

    expect(summary.blurCount).toBe(0);
    expect(summary.pairs).toEqual([]);
  });

  it('throws on an invalid stored timestamp', () => {
    const broken: TelemetryEvent = {
      ...tabBlur(STARTED_AT),
      timestamp: 'bad-date',
    };

    expect(() => aggregateTabActivity([broken])).toThrow(RangeError);
  });

  it('throws on a timezone-less stored timestamp', () => {
    const broken: TelemetryEvent = {
      ...tabBlur(STARTED_AT),
      timestamp: '2026-12-12T10:01:00',
    };

    expect(() => aggregateTabActivity([broken])).toThrow(RangeError);
  });
});

describe('paste, snapshot and summary counts', () => {
  const events: TelemetryEvent[] = [
    tabBlur('2026-12-12T10:01:00.000Z'),
    tabFocus('2026-12-12T10:01:30.000Z'),
    paste('2026-12-12T10:02:00.000Z', 10),
    paste('2026-12-12T10:03:00.000Z', 5),
    snapshot('2026-12-12T10:03:30.000Z'),
    snapshot('2026-12-12T10:04:00.000Z'),
    snapshot('2026-12-12T10:04:30.000Z'),
  ];

  it('counts paste events', () => {
    expect(countPasteEvents(events)).toBe(2);
    expect(countPasteEvents([])).toBe(0);
  });

  it('sums pasted text length', () => {
    expect(getTotalPastedLength(events)).toBe(15);
    expect(getTotalPastedLength([])).toBe(0);
  });

  it('ignores missing, non-numeric and invalid paste lengths', () => {
    const brokenLengths: unknown[] = [
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      -5,
      'ten',
      null,
    ];

    for (const length of brokenLengths) {
      const broken = {
        ...paste(STARTED_AT),
        metadata: { length },
      } as unknown as TelemetryEvent;

      const total = getTotalPastedLength([broken, paste(STARTED_AT, 7)]);

      expect(total).toBe(7);
      expect(Number.isNaN(total)).toBe(false);
    }
  });

  it('ignores paste events with no metadata at all', () => {
    const broken = {
      ...paste(STARTED_AT),
      metadata: {},
    } as unknown as TelemetryEvent;

    expect(getTotalPastedLength([broken])).toBe(0);
  });

  it('counts snapshot events', () => {
    expect(countSnapshotEvents(events)).toBe(3);
    expect(countSnapshotEvents([])).toBe(0);
  });

  it('summarises all telemetry', () => {
    expect(summarizeTelemetry(events)).toEqual({
      blurCount: 1,
      focusCount: 1,
      totalBlurredMs: 30_000,
      pairs: [
        {
          blurredAt: '2026-12-12T10:01:00.000Z',
          endedAt: '2026-12-12T10:01:30.000Z',
          endedBy: 'focus',
          durationMs: 30_000,
        },
      ],
      eventCount: 7,
      firstEventAt: '2026-12-12T10:01:00.000Z',
      lastEventAt: '2026-12-12T10:04:30.000Z',
      pasteCount: 2,
      totalPastedLength: 15,
      snapshotCount: 3,
    });
  });

  it('summarises unsorted events in time order', () => {
    const summary = summarizeTelemetry([
      paste('2026-12-12T10:04:00.000Z', 3),
      snapshot('2026-12-12T10:01:00.000Z'),
    ]);

    expect(summary.firstEventAt).toBe('2026-12-12T10:01:00.000Z');
    expect(summary.lastEventAt).toBe('2026-12-12T10:04:00.000Z');
  });

  it('summarises an empty event list', () => {
    expect(summarizeTelemetry([])).toEqual({
      blurCount: 0,
      focusCount: 0,
      totalBlurredMs: 0,
      pairs: [],
      eventCount: 0,
      firstEventAt: null,
      lastEventAt: null,
      pasteCount: 0,
      totalPastedLength: 0,
      snapshotCount: 0,
    });
  });
});
