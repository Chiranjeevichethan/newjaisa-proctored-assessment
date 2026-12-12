'use client';

import { useEffect, useRef, useState } from 'react';
import {
  recordEvent,
  uploadProctoringEvidence,
} from '@/lib/assessment/candidate-api';
import {
  extractFaceObservation,
  extractPhoneObservation,
  FACE_MIN_CONFIDENCE,
  PHONE_MIN_CONFIDENCE,
  type DetectionResultLike,
} from '@/lib/proctoring/ai-detection';
import {
  AiProctoringMonitor,
  type AiAlertType,
} from '@/lib/proctoring/ai-monitor';

export type AiModelStatus = 'idle' | 'loading' | 'ready' | 'partial' | 'fallback';

export interface AiProctoringState {
  readonly status: AiModelStatus;
  readonly faceModelReady: boolean;
  readonly phoneModelReady: boolean;
  readonly faceCount: number | null;
  readonly statusMessage: string;
  readonly lastAlertMessage: string | null;
  readonly lastError: string | null;
}

interface UseAiProctoringOptions {
  readonly sessionId: string;
  readonly enabled: boolean;
  readonly videoRef: React.RefObject<HTMLVideoElement | null>;
  readonly cameraStream: MediaStream | null;
  readonly captureSnapshot: () => Promise<Blob | null>;
}

const DETECTION_INTERVAL_MS = 700;

function formatAlertNotice(type: AiAlertType, faceCount: number | null): string {
  switch (type) {
    case 'multiple_faces':
      return `Possible multiple people detected (${faceCount ?? 'multiple'} faces). A snapshot was captured for review.`;
    case 'face_absent':
      return 'No face was detected in the camera view for several seconds. Stay in frame.';
    case 'phone_detected':
      return 'A possible mobile phone was detected in the camera view. A snapshot was captured for review.';
  }
}

export function useAiProctoring({
  sessionId,
  enabled,
  videoRef,
  cameraStream,
  captureSnapshot,
}: UseAiProctoringOptions): AiProctoringState {
  const [state, setState] = useState<AiProctoringState>({
    status: 'idle',
    faceModelReady: false,
    phoneModelReady: false,
    faceCount: null,
    statusMessage: 'AI proctoring waiting for camera',
    lastAlertMessage: null,
    lastError: null,
  });

  const monitorRef = useRef(new AiProctoringMonitor());
  const lastFaceTimestampRef = useRef(0);
  const lastObjectTimestampRef = useRef(0);
  const captureSnapshotRef = useRef(captureSnapshot);

  useEffect(() => {
    captureSnapshotRef.current = captureSnapshot;
  }, [captureSnapshot]);

  useEffect(() => {
    if (!enabled || !cameraStream) {
      monitorRef.current.reset();
      return;
    }

    let cancelled = false;
    let faceDetector: {
      detectForVideo: (
        frame: HTMLVideoElement,
        timestampMs: number
      ) => DetectionResultLike;
      close: () => void;
    } | null = null;
    let objectDetector: {
      detectForVideo: (
        frame: HTMLVideoElement,
        timestampMs: number
      ) => DetectionResultLike;
      close: () => void;
    } | null = null;
    let intervalId: number | null = null;

    async function initModels() {
      setState((prev) => ({
        ...prev,
        status: 'loading',
        statusMessage: 'Loading face and object detection models…',
      }));

      try {
        const visionPkg = await import('@mediapipe/tasks-vision');
        const vision = await visionPkg.FilesetResolver.forVisionTasks(
          '/mediapipe/wasm'
        );

        let faceReady = false;
        let phoneReady = false;

        try {
          faceDetector = await visionPkg.FaceDetector.createFromOptions(
            vision,
            {
              baseOptions: {
                modelAssetPath: '/models/blaze_face_short_range.tflite',
              },
              runningMode: 'VIDEO',
              minDetectionConfidence: FACE_MIN_CONFIDENCE,
            }
          );
          faceReady = true;
        } catch {
          faceDetector = null;
        }

        try {
          objectDetector = await visionPkg.ObjectDetector.createFromOptions(
            vision,
            {
              baseOptions: {
                modelAssetPath: '/models/efficientdet_lite0.tflite',
              },
              runningMode: 'VIDEO',
              scoreThreshold: PHONE_MIN_CONFIDENCE,
              maxResults: 8,
              categoryAllowlist: ['cell phone'],
            }
          );
          phoneReady = true;
        } catch {
          objectDetector = null;
        }

        if (cancelled) {
          faceDetector?.close();
          objectDetector?.close();
          return;
        }

        const nextStatus: AiModelStatus =
          faceReady && phoneReady
            ? 'ready'
            : faceReady || phoneReady
              ? 'partial'
              : 'fallback';

        const statusMessage =
          nextStatus === 'ready'
            ? 'Face & phone detection active'
            : nextStatus === 'partial'
              ? faceReady
                ? 'Face detection active (phone model unavailable)'
                : 'Phone detection active (face model unavailable)'
              : 'AI detection models unavailable; webcam monitoring continues';

        setState((prev) => ({
          ...prev,
          status: nextStatus,
          faceModelReady: faceReady,
          phoneModelReady: phoneReady,
          statusMessage,
        }));

        if (!faceReady && !phoneReady) {
          return;
        }

        intervalId = window.setInterval(() => {
          if (cancelled || document.hidden) {
            return;
          }

          const video = videoRef.current;
          if (!video) {
            return;
          }

          if (video.paused && video.srcObject) {
            void video.play().catch(() => {});
          }

          if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
            return;
          }

          const rawNow = Math.round(performance.now());
          let faceCount: number | null = null;
          let faceConfidence: number | null = null;

          if (faceDetector) {
            try {
              const faceTs = Math.max(lastFaceTimestampRef.current + 1, rawNow);
              lastFaceTimestampRef.current = faceTs;
              const faceResult = faceDetector.detectForVideo(video, faceTs);
              const parsedFace = extractFaceObservation(
                faceResult,
                FACE_MIN_CONFIDENCE
              );
              faceCount = parsedFace.faceCount;
              faceConfidence = parsedFace.faceConfidence;
            } catch {
              // Skip this frame on transient inference errors.
            }
          }

          let phoneConfidence: number | null = null;
          let phoneLabel: string | null = null;
          let phoneBoundingBox: {
            readonly originX: number;
            readonly originY: number;
            readonly width: number;
            readonly height: number;
          } | null = null;

          if (objectDetector) {
            try {
              const objectTs = Math.max(
                lastObjectTimestampRef.current + 1,
                rawNow
              );
              lastObjectTimestampRef.current = objectTs;
              const objectResult = objectDetector.detectForVideo(video, objectTs);
              const parsedPhone = extractPhoneObservation(
                objectResult,
                PHONE_MIN_CONFIDENCE
              );
              phoneConfidence = parsedPhone.phoneConfidence;
              phoneLabel = parsedPhone.label;
              phoneBoundingBox = parsedPhone.boundingBox;
            } catch {
              // Skip this frame on transient inference errors.
            }
          }

          const alerts = monitorRef.current.observe({
            faceCount,
            faceConfidence,
            phoneConfidence,
            nowMs: Date.now(),
          });

          if (process.env.NODE_ENV === 'development') {
            const progress = monitorRef.current.getProgress();
            if (
              faceCount !== 1 ||
              phoneConfidence !== null ||
              alerts.length > 0
            ) {
              console.debug(
                `[AI Proctoring] faceCount=${faceCount} phone=${phoneLabel ?? 'none'}(${phoneConfidence !== null ? phoneConfidence.toFixed(2) : 'n/a'}) confirm=${JSON.stringify(progress)} alerts=${alerts.map((a) => a.type).join(',') || 'none'}`
              );
            }
          }

          setState((prev) => ({
            ...prev,
            faceCount,
            ...(alerts.length > 0
              ? {
                  lastAlertMessage: formatAlertNotice(
                    alerts[alerts.length - 1].type,
                    alerts[alerts.length - 1].faceCount
                  ),
                  lastError: null,
                }
              : {}),
          }));

          for (const alert of alerts) {
            const capturedAt = new Date(alert.timestampMs).toISOString();
            const details: Record<string, unknown> =
              alert.type === 'phone_detected'
                ? {
                    label: phoneLabel ?? 'cell phone',
                    ...(phoneBoundingBox ? { boundingBox: phoneBoundingBox } : {}),
                  }
                : {};

            void (async () => {
              const snapshot = await captureSnapshotRef.current();
              if (cancelled) {
                return;
              }

              if (snapshot) {
                const outcome = await uploadProctoringEvidence({
                  sessionId,
                  eventType: alert.type,
                  capturedAt,
                  imageBlob: snapshot,
                  faceCount: alert.faceCount,
                  confidence: alert.confidence,
                  details,
                });

                if (process.env.NODE_ENV === 'development') {
                  console.debug(
                    `[AI Proctoring] Upload ${alert.type}: ok=${outcome.ok} status=${outcome.status ?? 'network_error'}`
                  );
                }

                if (outcome.ok) {
                  return;
                }

                if (!cancelled) {
                  setState((prev) => ({
                    ...prev,
                    lastError: `Evidence snapshot upload failed (${outcome.status ?? 'network'}): ${outcome.message}`,
                  }));
                }
              } else {
                if (process.env.NODE_ENV === 'development') {
                  console.debug(
                    `[AI Proctoring] Snapshot capture returned null for ${alert.type}`
                  );
                }
                if (!cancelled) {
                  setState((prev) => ({
                    ...prev,
                    lastError:
                      'Could not capture webcam frame for proctoring alert.',
                  }));
                }
              }

              await recordEvent(sessionId, {
                type: alert.type,
                timestamp: capturedAt,
                metadata:
                  alert.type === 'phone_detected'
                    ? {
                        confidence: alert.confidence ?? PHONE_MIN_CONFIDENCE,
                        label: phoneLabel ?? 'cell phone',
                      }
                    : {
                        faceCount:
                          alert.faceCount ??
                          (alert.type === 'face_absent' ? 0 : 2),
                        ...(alert.confidence === null
                          ? {}
                          : { confidence: alert.confidence }),
                      },
              });
            })();
          }
        }, DETECTION_INTERVAL_MS);
      } catch {
        if (!cancelled) {
          setState((prev) => ({
            ...prev,
            status: 'fallback',
            faceModelReady: false,
            phoneModelReady: false,
            statusMessage:
              'AI detection models unavailable; webcam monitoring continues',
          }));
        }
      }
    }

    void initModels();

    return () => {
      cancelled = true;
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
      faceDetector?.close();
      objectDetector?.close();
    };
  }, [sessionId, enabled, cameraStream, videoRef]);

  return state;
}
