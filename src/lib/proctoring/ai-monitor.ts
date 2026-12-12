export const AI_MONITOR_DEFAULTS = {
  multipleFacesFrames: 3,
  faceAbsentFrames: 4,
  phoneFrames: 3,
  normalResetFrames: 2,
  alertCooldownMs: 20_000,
  globalMinIntervalMs: 3_000,
} as const;

export type AiAlertType = 'multiple_faces' | 'face_absent' | 'phone_detected';

export interface AiFrameObservation {
  /** Number of visible faces, or null if face detector is unavailable. */
  readonly faceCount: number | null;
  readonly faceConfidence: number | null;
  /** Highest cell-phone confidence in frame, or null if none/unavailable. */
  readonly phoneConfidence: number | null;
  readonly nowMs: number;
}

export interface ConfirmedAiAlert {
  readonly type: AiAlertType;
  readonly faceCount: number | null;
  readonly confidence: number | null;
  readonly timestampMs: number;
}

interface AlertChannelState {
  consecutiveHits: number;
  normalClearHits: number;
  episodeActive: boolean;
  lastEmittedAtMs: number | null;
}

function createChannelState(): AlertChannelState {
  return {
    consecutiveHits: 0,
    normalClearHits: 0,
    episodeActive: false,
    lastEmittedAtMs: null,
  };
}

export interface AiMonitorConfig {
  readonly multipleFacesFrames?: number;
  readonly faceAbsentFrames?: number;
  readonly phoneFrames?: number;
  readonly normalResetFrames?: number;
  readonly alertCooldownMs?: number;
  readonly globalMinIntervalMs?: number;
}

/**
 * Stateful frame-debouncing and cooldown tracker for browser AI proctoring.
 *
 * - Requires consecutive detections before confirming an alert.
 * - Suppresses duplicate alerts/snapshots during one continuous episode.
 * - Enforces per-type cooldowns and a global minimum interval between alerts.
 */
export class AiProctoringMonitor {
  private readonly multipleFacesThreshold: number;
  private readonly faceAbsentThreshold: number;
  private readonly phoneThreshold: number;
  private readonly normalResetFrames: number;
  private readonly alertCooldownMs: number;
  private readonly globalMinIntervalMs: number;

  private readonly multipleFaces = createChannelState();
  private readonly faceAbsent = createChannelState();
  private readonly phoneDetected = createChannelState();
  private lastGlobalEmitMs: number | null = null;

  constructor(config: AiMonitorConfig = {}) {
    this.multipleFacesThreshold =
      config.multipleFacesFrames ?? AI_MONITOR_DEFAULTS.multipleFacesFrames;
    this.faceAbsentThreshold =
      config.faceAbsentFrames ?? AI_MONITOR_DEFAULTS.faceAbsentFrames;
    this.phoneThreshold = config.phoneFrames ?? AI_MONITOR_DEFAULTS.phoneFrames;
    this.normalResetFrames =
      config.normalResetFrames ?? AI_MONITOR_DEFAULTS.normalResetFrames;
    this.alertCooldownMs =
      config.alertCooldownMs ?? AI_MONITOR_DEFAULTS.alertCooldownMs;
    this.globalMinIntervalMs =
      config.globalMinIntervalMs ?? AI_MONITOR_DEFAULTS.globalMinIntervalMs;
  }

  private canEmit(channel: AlertChannelState, nowMs: number): boolean {
    if (channel.episodeActive) {
      return false;
    }

    if (
      channel.lastEmittedAtMs !== null &&
      nowMs - channel.lastEmittedAtMs < this.alertCooldownMs
    ) {
      return false;
    }

    if (
      this.lastGlobalEmitMs !== null &&
      nowMs - this.lastGlobalEmitMs < this.globalMinIntervalMs
    ) {
      return false;
    }

    return true;
  }

  private recordMiss(channel: AlertChannelState): void {
    channel.consecutiveHits = 0;

    if (channel.episodeActive) {
      channel.normalClearHits += 1;

      if (channel.normalClearHits >= this.normalResetFrames) {
        channel.episodeActive = false;
        channel.normalClearHits = 0;
      }
    }
  }

  private recordHit(
    channel: AlertChannelState,
    threshold: number,
    type: AiAlertType,
    faceCount: number | null,
    confidence: number | null,
    nowMs: number,
    out: ConfirmedAiAlert[]
  ): void {
    channel.consecutiveHits += 1;
    channel.normalClearHits = 0;

    if (channel.consecutiveHits < threshold) {
      return;
    }

    if (this.canEmit(channel, nowMs)) {
      channel.episodeActive = true;
      channel.lastEmittedAtMs = nowMs;
      this.lastGlobalEmitMs = nowMs;
      out.push({
        type,
        faceCount,
        confidence,
        timestampMs: nowMs,
      });
    }
  }

  observe(frame: AiFrameObservation): ConfirmedAiAlert[] {
    const alerts: ConfirmedAiAlert[] = [];

    if (frame.faceCount !== null) {
      if (frame.faceCount === 1) {
        this.recordMiss(this.multipleFaces);
        this.recordMiss(this.faceAbsent);
      } else if (frame.faceCount > 1) {
        this.recordMiss(this.faceAbsent);
        this.recordHit(
          this.multipleFaces,
          this.multipleFacesThreshold,
          'multiple_faces',
          frame.faceCount,
          frame.faceConfidence,
          frame.nowMs,
          alerts
        );
      } else {
        this.recordMiss(this.multipleFaces);
        this.recordHit(
          this.faceAbsent,
          this.faceAbsentThreshold,
          'face_absent',
          0,
          null,
          frame.nowMs,
          alerts
        );
      }
    }

    if (frame.phoneConfidence !== null) {
      this.recordHit(
        this.phoneDetected,
        this.phoneThreshold,
        'phone_detected',
        frame.faceCount,
        frame.phoneConfidence,
        frame.nowMs,
        alerts
      );
    } else {
      this.recordMiss(this.phoneDetected);
    }

    return alerts;
  }

  getProgress(): {
    readonly multipleFacesHits: number;
    readonly faceAbsentHits: number;
    readonly phoneHits: number;
  } {
    return {
      multipleFacesHits: this.multipleFaces.consecutiveHits,
      faceAbsentHits: this.faceAbsent.consecutiveHits,
      phoneHits: this.phoneDetected.consecutiveHits,
    };
  }

  reset(): void {
    Object.assign(this.multipleFaces, createChannelState());
    Object.assign(this.faceAbsent, createChannelState());
    Object.assign(this.phoneDetected, createChannelState());
    this.lastGlobalEmitMs = null;
  }
}
