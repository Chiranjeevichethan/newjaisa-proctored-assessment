import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PROCTORING_POLICY,
  SESSION_STATUS,
} from '@/domain/constants';
import type { TelemetryEvent } from '@/domain/types';
import { proctoringPolicySchema } from '../proctoring/policy';
import {
  countTabDepartures,
  isCandidateAway,
  isWarningReached,
  shouldAutoSubmitForTabs,
} from '../proctoring/tab-policy';

const STARTED_AT = '2026-12-12T10:00:00.000Z';

function at(seconds: number): string {
  return new Date(Date.parse(STARTED_AT) + seconds * 1000).toISOString();
}

function tabEvent(
  type: 'tab_blur' | 'tab_focus',
  seconds: number
): TelemetryEvent {
  return {
    id: `${type}-${seconds}`,
    sessionId: 'session-1',
    type,
    timestamp: at(seconds),
    metadata: {},
  };
}

function otherEvent(seconds: number): TelemetryEvent {
  return {
    id: `paste-${seconds}`,
    sessionId: 'session-1',
    type: 'paste',
    timestamp: at(seconds),
    metadata: { length: 4 },
  };
}

const POLICY = {
  warningThreshold: 3,
  autoSubmitThreshold: 6,
  autoSubmitEnabled: true,
};

describe('countTabDepartures', () => {
  it('counts one departure per away period', () => {
    expect(
      countTabDepartures([
        tabEvent('tab_blur', 10),
        tabEvent('tab_focus', 20),
        tabEvent('tab_blur', 30),
        tabEvent('tab_focus', 40),
      ])
    ).toBe(2);
  });

  it('does not count duplicate blurs as new departures', () => {
    expect(
      countTabDepartures([
        tabEvent('tab_blur', 10),
        tabEvent('tab_blur', 20),
        tabEvent('tab_blur', 30),
      ])
    ).toBe(1);
  });

  it('handles a missing focus without inventing departures', () => {
    expect(
      countTabDepartures([
        tabEvent('tab_blur', 10),
        tabEvent('tab_blur', 20),
        tabEvent('tab_blur', 30),
        otherEvent(40),
      ])
    ).toBe(1);
  });

  it('orders events by time', () => {
    expect(
      countTabDepartures([
        tabEvent('tab_focus', 30),
        tabEvent('tab_blur', 20),
        tabEvent('tab_blur', 10),
      ])
    ).toBe(1);
  });

  it('ignores paste and snapshot events', () => {
    expect(countTabDepartures([otherEvent(10), otherEvent(20)])).toBe(0);
  });

  it('reports whether the candidate is still away', () => {
    expect(isCandidateAway([tabEvent('tab_blur', 10)])).toBe(true);
    expect(
      isCandidateAway([
        tabEvent('tab_blur', 10),
        tabEvent('tab_focus', 20),
      ])
    ).toBe(false);
  });
});

describe('policy thresholds', () => {
  it('reaches the warning at the configured count', () => {
    expect(isWarningReached(2, POLICY)).toBe(false);
    expect(isWarningReached(3, POLICY)).toBe(true);
  });

  it('auto-submits at the configured count while the session is open', () => {
    expect(
      shouldAutoSubmitForTabs({
        departures: 6,
        policy: POLICY,
        status: SESSION_STATUS.IN_PROGRESS,
      })
    ).toBe(true);

    expect(
      shouldAutoSubmitForTabs({
        departures: 5,
        policy: POLICY,
        status: SESSION_STATUS.IN_PROGRESS,
      })
    ).toBe(false);
  });

  it('never auto-submits when the policy is disabled', () => {
    expect(
      shouldAutoSubmitForTabs({
        departures: 20,
        policy: { ...POLICY, autoSubmitEnabled: false },
        status: SESSION_STATUS.IN_PROGRESS,
      })
    ).toBe(false);
  });

  it('never auto-submits a closed session', () => {
    for (const status of [SESSION_STATUS.EXPIRED, SESSION_STATUS.SUBMITTED]) {
      expect(
        shouldAutoSubmitForTabs({ departures: 20, policy: POLICY, status })
      ).toBe(false);
    }
  });
});

describe('proctoringPolicySchema', () => {
  it('accepts the defaults', () => {
    expect(
      proctoringPolicySchema.safeParse(DEFAULT_PROCTORING_POLICY).success
    ).toBe(true);
  });

  it('rejects values below the minimum', () => {
    expect(
      proctoringPolicySchema.safeParse({ ...POLICY, warningThreshold: 0 })
        .success
    ).toBe(false);
    expect(
      proctoringPolicySchema.safeParse({ ...POLICY, autoSubmitThreshold: 1 })
        .success
    ).toBe(false);
  });

  it('rejects a non-integer value', () => {
    expect(
      proctoringPolicySchema.safeParse({
        ...POLICY,
        warningThreshold: 2.5,
      }).success
    ).toBe(false);
  });

  it('requires automatic submission to be after the warning', () => {
    expect(
      proctoringPolicySchema.safeParse({
        warningThreshold: 5,
        autoSubmitThreshold: 5,
        autoSubmitEnabled: true,
      }).success
    ).toBe(false);

    expect(
      proctoringPolicySchema.safeParse({
        warningThreshold: 6,
        autoSubmitThreshold: 5,
        autoSubmitEnabled: true,
      }).success
    ).toBe(false);
  });

  it('rejects an unknown field or a non-boolean switch', () => {
    expect(
      proctoringPolicySchema.safeParse({ ...POLICY, extra: true }).success
    ).toBe(false);
    expect(
      proctoringPolicySchema.safeParse({
        ...POLICY,
        autoSubmitEnabled: 'yes',
      }).success
    ).toBe(false);
  });
});
