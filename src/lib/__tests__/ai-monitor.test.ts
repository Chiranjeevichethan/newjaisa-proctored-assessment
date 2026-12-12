import { describe, it, expect } from 'vitest';
import { AiProctoringMonitor } from '@/lib/proctoring/ai-monitor';

describe('AiProctoringMonitor', () => {
  it('treats single face frames as normal with no alerts', () => {
    const monitor = new AiProctoringMonitor();

    for (let i = 0; i < 10; i += 1) {
      const alerts = monitor.observe({
        faceCount: 1,
        faceConfidence: 0.95,
        phoneConfidence: null,
        nowMs: 1_000 + i * 700,
      });
      expect(alerts).toEqual([]);
    }
  });

  it('requires consecutive frames before confirming multiple faces or absence', () => {
    const monitor = new AiProctoringMonitor({
      multipleFacesFrames: 3,
      faceAbsentFrames: 4,
    });

    // Two frames of 2 faces -> not confirmed yet
    expect(
      monitor.observe({
        faceCount: 2,
        faceConfidence: 0.9,
        phoneConfidence: null,
        nowMs: 1_000,
      })
    ).toEqual([]);
    expect(
      monitor.observe({
        faceCount: 2,
        faceConfidence: 0.9,
        phoneConfidence: null,
        nowMs: 1_700,
      })
    ).toEqual([]);

    // Normal frame resets counter
    expect(
      monitor.observe({
        faceCount: 1,
        faceConfidence: 0.95,
        phoneConfidence: null,
        nowMs: 2_400,
      })
    ).toEqual([]);

    // Three frames of 0 faces -> still under threshold of 4
    for (let i = 0; i < 3; i += 1) {
      expect(
        monitor.observe({
          faceCount: 0,
          faceConfidence: null,
          phoneConfidence: null,
          nowMs: 3_000 + i * 700,
        })
      ).toEqual([]);
    }

    // Fourth consecutive frame confirms face_absent
    const confirmed = monitor.observe({
      faceCount: 0,
      faceConfidence: null,
      phoneConfidence: null,
      nowMs: 5_100,
    });
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]?.type).toBe('face_absent');
  });

  it('suppresses duplicate alerts for the same continuous multiple-person episode', () => {
    const monitor = new AiProctoringMonitor({
      multipleFacesFrames: 3,
      alertCooldownMs: 20_000,
    });

    let emitted = 0;
    for (let i = 0; i < 12; i += 1) {
      const alerts = monitor.observe({
        faceCount: 2,
        faceConfidence: 0.88,
        phoneConfidence: null,
        nowMs: 10_000 + i * 700,
      });
      emitted += alerts.length;
    }

    expect(emitted).toBe(1);
  });

  it('enforces cooldown after clearing a continuous episode', () => {
    const monitor = new AiProctoringMonitor({
      multipleFacesFrames: 2,
      normalResetFrames: 2,
      alertCooldownMs: 20_000,
      globalMinIntervalMs: 1_000,
    });

    // Episode 1 starts at t=1000..2000
    monitor.observe({ faceCount: 2, faceConfidence: 0.9, phoneConfidence: null, nowMs: 1_000 });
    const first = monitor.observe({ faceCount: 2, faceConfidence: 0.9, phoneConfidence: null, nowMs: 2_000 });
    expect(first).toHaveLength(1);

    // Clear episode with 2 normal frames
    monitor.observe({ faceCount: 1, faceConfidence: 0.95, phoneConfidence: null, nowMs: 3_000 });
    monitor.observe({ faceCount: 1, faceConfidence: 0.95, phoneConfidence: null, nowMs: 4_000 });

    // Re-trigger within cooldown (< 20s) -> suppressed
    monitor.observe({ faceCount: 2, faceConfidence: 0.9, phoneConfidence: null, nowMs: 5_000 });
    expect(
      monitor.observe({ faceCount: 2, faceConfidence: 0.9, phoneConfidence: null, nowMs: 6_000 })
    ).toEqual([]);

    // After cooldown expires -> emits new alert
    const afterCooldown = monitor.observe({
      faceCount: 2,
      faceConfidence: 0.91,
      phoneConfidence: null,
      nowMs: 25_000,
    });
    expect(afterCooldown).toHaveLength(1);
    expect(afterCooldown[0]?.type).toBe('multiple_faces');
  });

  it('confirms visible phone detections only after repeated frames without duplicates', () => {
    const monitor = new AiProctoringMonitor({ phoneFrames: 3 });

    expect(
      monitor.observe({ faceCount: 1, faceConfidence: 0.95, phoneConfidence: 0.72, nowMs: 1_000 })
    ).toEqual([]);
    expect(
      monitor.observe({ faceCount: 1, faceConfidence: 0.95, phoneConfidence: 0.75, nowMs: 1_700 })
    ).toEqual([]);

    const confirmed = monitor.observe({
      faceCount: 1,
      faceConfidence: 0.95,
      phoneConfidence: 0.81,
      nowMs: 2_400,
    });
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]?.type).toBe('phone_detected');
    expect(confirmed[0]?.confidence).toBe(0.81);

    // Continuous frames do not duplicate
    expect(
      monitor.observe({ faceCount: 1, faceConfidence: 0.95, phoneConfidence: 0.83, nowMs: 3_100 })
    ).toEqual([]);
  });
});
