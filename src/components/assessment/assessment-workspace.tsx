'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ASSESSMENT_DURATION_MS,
  SNAPSHOT_INTERVAL_MS,
} from '@/domain/constants';
import type {
  CandidateQuestion,
  EvaluationCaseStatus,
} from '@/domain/questions';
import type { SubmissionLanguage } from '@/domain/types';
import {
  formatCountdown,
  getClientRemainingMs,
  measureClockOffsetMs,
} from '@/lib/assessment/countdown';
import {
  LANGUAGE_CONFIGS,
  LANGUAGE_OPTIONS,
  starterCodeForLanguageSwitch,
} from '@/lib/assessment/languages';
import {
  recordEvent,
  runCandidateCode,
  saveDraft,
  submitAssessment,
  uploadProctoringEvidence,
  type CandidateSubmissionEvaluation,
  type RunCodeResult,
  type ServerSubmissionReason,
  type SubmissionReason,
} from '@/lib/assessment/candidate-api';
import type { PublicTestSummary } from '@/lib/evaluation/public-tests';
import { useProctoringMedia } from '@/components/proctoring/proctoring-media-provider';
import { useAiProctoring } from '@/components/proctoring/use-ai-proctoring';
import { formatIstTime } from '@/lib/format-ist';
import type { ProctoringPolicyView } from '@/lib/proctoring/tab-policy';
import { CodeEditor } from './code-editor';

const AUTOSAVE_DEBOUNCE_MS = 1_500;
const AUTOSAVE_RETRY_MS = 5_000;
const AUTO_SUBMIT_RETRY_MS = 5_000;

type LifecycleStatus = 'in_progress' | 'expired' | 'submitted';
type SaveState = 'clean' | 'dirty' | 'saving' | 'saved' | 'error';

interface AssessmentWorkspaceProps {
  readonly sessionId: string;
  readonly expiresAt: string;
  readonly serverTime: string;
  readonly initialCode: string;
  readonly initialLanguage: SubmissionLanguage;
  readonly initialSavedAt: string | null;
  readonly initialStatus: 'in_progress' | 'expired';
  readonly initialDepartures: number;
  readonly policy: ProctoringPolicyView;
  readonly question: CandidateQuestion;
}

const RUN_STATUS_LABELS: Record<RunCodeResult['status'], string> = {
  accepted: 'Finished',
  wrong_answer: 'Output differs from the sample',
  compile_error: 'Compilation error',
  runtime_error: 'Runtime error',
  timeout: 'Time limit exceeded',
  provider_error: 'The code provider failed',
};

const TIMER_TONES = {
  calm: {
    text: 'text-emerald-600',
    bar: 'bg-emerald-500',
    label: 'On time',
  },
  warning: {
    text: 'text-amber-600',
    bar: 'bg-amber-500',
    label: 'Less than 5 minutes',
  },
  danger: {
    text: 'text-red-600',
    bar: 'bg-red-500',
    label: 'Less than 1 minute',
  },
} as const;

function getTimerTone(remainingMs: number) {
  if (remainingMs <= 60_000) {
    return TIMER_TONES.danger;
  }

  if (remainingMs <= 5 * 60_000) {
    return TIMER_TONES.warning;
  }

  return TIMER_TONES.calm;
}

function describeSaveState(
  state: SaveState,
  lastSavedAt: string | null
): { readonly label: string; readonly className: string } {
  switch (state) {
    case 'saving':
      return { label: 'Saving…', className: 'text-slate-300' };
    case 'saved':
      return {
        label: lastSavedAt ? `Saved ${formatIstTime(lastSavedAt)}` : 'Saved',
        className: 'text-emerald-400',
      };
    case 'dirty':
      return { label: 'Unsaved changes', className: 'text-amber-300' };
    case 'error':
      return { label: 'Save failed — retrying', className: 'text-red-400' };
    case 'clean':
      return { label: 'Autosave on', className: 'text-slate-500' };
  }
}

export function AssessmentWorkspace({
  sessionId,
  expiresAt,
  serverTime,
  initialCode,
  initialLanguage,
  initialSavedAt,
  initialStatus,
  initialDepartures,
  policy,
  question,
}: AssessmentWorkspaceProps) {
  const [code, setCode] = useState(initialCode);
  const [language, setLanguage] = useState<SubmissionLanguage>(initialLanguage);
  const [departures, setDepartures] = useState(initialDepartures);
  const [submittedReason, setSubmittedReason] =
    useState<ServerSubmissionReason | null>(null);
  const [status, setStatus] = useState<LifecycleStatus>(initialStatus);
  const [remainingMs, setRemainingMs] = useState<number | null>(
    initialStatus === 'expired' ? 0 : null
  );
  const [saveState, setSaveState] = useState<SaveState>(
    initialSavedAt ? 'saved' : 'clean'
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(initialSavedAt);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [stdin, setStdin] = useState(
    initialLanguage === 'sql'
      ? (question.sqlSampleData ?? '')
      : (question.examples[0]?.input ?? '')
  );
  const [runResult, setRunResult] = useState<RunCodeResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [runErrorCode, setRunErrorCode] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [submissionEvaluation, setSubmissionEvaluation] =
    useState<CandidateSubmissionEvaluation | null>(null);
  const isRunningRef = useRef(false);

  const {
    cameraStream,
    screenStream,
    cameraStatus,
    screenStatus,
    requestCamera,
    trySilentCameraResume,
    requestScreenShare,
    stopAllMedia,
    setInterruptionListeners,
    captureCameraSnapshot,
    attachVideoElement,
  } = useProctoringMedia();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenExitedBanner, setFullscreenExitedBanner] = useState(false);
  const [screenInterruptedBanner, setScreenInterruptedBanner] = useState(false);
  const [cameraInterruptedBanner, setCameraInterruptedBanner] = useState(false);
  const wasFullscreenRef = useRef(false);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);

  const aiProctoring = useAiProctoring({
    sessionId,
    enabled: status === 'in_progress' && cameraStream !== null,
    videoRef: webcamVideoRef,
    cameraStream,
    captureSnapshot: captureCameraSnapshot,
  });

  const codeRef = useRef(code);
  const statusRef = useRef(status);
  const lastSavedCodeRef = useRef(initialCode);
  const lastSavedLanguageRef = useRef(initialLanguage);
  const languageRef = useRef(initialLanguage);
  const isSavingRef = useRef(false);
  const pendingSaveRef = useRef(false);
  const saveFnRef = useRef<() => Promise<void>>(async () => {});
  const isSubmittingRef = useRef(false);
  const autoSubmitStartedRef = useRef(false);

  useEffect(() => {
    statusRef.current = status;

    if (status === 'submitted' || status === 'expired') {
      stopAllMedia();
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
    }
  }, [status, stopAllMedia]);

  // Attach live webcam stream to the workspace preview element for AI monitoring.
  useEffect(() => {
    const video = webcamVideoRef.current;
    attachVideoElement(video);

    if (!video) {
      return;
    }

    if (cameraStream) {
      video.srcObject = cameraStream;
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }

    return () => {
      attachVideoElement(null);
    };
  }, [cameraStream, attachVideoElement]);

  // Resume webcam silently after an intentional refresh if permission was already granted.
  useEffect(() => {
    if (status !== 'in_progress') {
      return;
    }

    if (!cameraStream) {
      void trySilentCameraResume();
    }
  }, [status, cameraStream, trySilentCameraResume]);

  // Monitor camera and screen-sharing interruptions while in progress.
  useEffect(() => {
    if (status !== 'in_progress') {
      setInterruptionListeners(null);
      return;
    }

    setInterruptionListeners({
      onScreenShareStopped: (reason) => {
        setScreenInterruptedBanner(true);
        const capturedAt = new Date().toISOString();

        void (async () => {
          const snapshot = await captureCameraSnapshot();
          if (snapshot) {
            const uploaded = await uploadProctoringEvidence({
              sessionId,
              eventType: 'screen_share_interrupted',
              capturedAt,
              imageBlob: snapshot,
              details: { reason },
            });
            if (uploaded.ok) {
              return;
            }
          }

          await recordEvent(sessionId, {
            type: 'screen_share_interrupted',
            timestamp: capturedAt,
            metadata: { reason },
          });
        })();
      },
      onCameraStopped: (reason) => {
        setCameraInterruptedBanner(true);
        const capturedAt = new Date().toISOString();

        void (async () => {
          const snapshot = await captureCameraSnapshot();
          if (snapshot) {
            const uploaded = await uploadProctoringEvidence({
              sessionId,
              eventType: 'camera_interrupted',
              capturedAt,
              imageBlob: snapshot,
              details: { reason },
            });
            if (uploaded.ok) {
              return;
            }
          }

          await recordEvent(sessionId, {
            type: 'camera_interrupted',
            timestamp: capturedAt,
            metadata: { reason },
          });
        })();
      },
    });

    return () => {
      setInterruptionListeners(null);
    };
  }, [status, sessionId, setInterruptionListeners, captureCameraSnapshot]);

  // Track fullscreen state transitions without double-counting tab departures.
  useEffect(() => {
    if (status !== 'in_progress') {
      return;
    }

    const syncInitial = () => {
      const active = Boolean(document.fullscreenElement);
      wasFullscreenRef.current = active;
      setIsFullscreen(active);
    };

    syncInitial();

    const handleFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      const wasActive = wasFullscreenRef.current;
      wasFullscreenRef.current = active;
      setIsFullscreen(active);

      if (statusRef.current !== 'in_progress') {
        return;
      }

      if (wasActive && !active) {
        setFullscreenExitedBanner(true);
        void recordEvent(sessionId, {
          type: 'fullscreen_exit',
          timestamp: new Date().toISOString(),
          metadata: { reason: 'Candidate exited fullscreen' },
        });
      } else if (!wasActive && active) {
        setFullscreenExitedBanner(false);
        void recordEvent(sessionId, {
          type: 'fullscreen_enter',
          timestamp: new Date().toISOString(),
          metadata: { reason: 'Candidate entered fullscreen' },
        });
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [sessionId, status]);

  const handleRecoverScreenShare = useCallback(async () => {
    const ok = await requestScreenShare();
    if (ok) {
      setScreenInterruptedBanner(false);
      await recordEvent(sessionId, {
        type: 'screen_share_restored',
        timestamp: new Date().toISOString(),
        metadata: { reason: 'Candidate restored entire-screen sharing' },
      });
    }
  }, [requestScreenShare, sessionId]);

  const handleRecoverCamera = useCallback(async () => {
    const ok = await requestCamera();
    if (ok) {
      setCameraInterruptedBanner(false);
      await recordEvent(sessionId, {
        type: 'camera_restored',
        timestamp: new Date().toISOString(),
        metadata: { reason: 'Candidate restored webcam access' },
      });
    }
  }, [requestCamera, sessionId]);

  const handleRequestFullscreen = useCallback(async () => {
    try {
      if (
        typeof document !== 'undefined' &&
        !document.fullscreenElement &&
        typeof document.documentElement.requestFullscreen === 'function'
      ) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen rejection if unsupported.
    }
  }, []);

  const handleCodeChange = useCallback((value: string) => {
    codeRef.current = value;
    setCode(value);
    setSaveState((current) => (current === 'saving' ? current : 'dirty'));
  }, []);

  // Switching language never erases edited code. Only an empty editor or an
  // untouched starter template is replaced with the new starter template.
  const handleLanguageChange = useCallback(
    (nextLanguage: SubmissionLanguage) => {
      if (statusRef.current !== 'in_progress') {
        return;
      }

      const replacement = starterCodeForLanguageSwitch(
        codeRef.current,
        languageRef.current,
        nextLanguage,
        question.starterCode
      );

      languageRef.current = nextLanguage;
      setLanguage(nextLanguage);
      setRunResult(null);
      setRunError(null);
      setRunErrorCode(null);
      setStdin((current) => {
        const defaultExampleInput = question.examples[0]?.input ?? '';
        const defaultSqlSample = question.sqlSampleData ?? '';
        if (nextLanguage === 'sql' && current === defaultExampleInput) {
          return defaultSqlSample;
        }
        if (nextLanguage !== 'sql' && current === defaultSqlSample) {
          return defaultExampleInput;
        }
        return current;
      });
      setSaveState((current) => (current === 'saving' ? current : 'dirty'));

      if (replacement !== null) {
        codeRef.current = replacement;
        setCode(replacement);
      }
    },
    [question.starterCode, question.examples, question.sqlSampleData]
  );

  /* ------------------------------ timer ---------------------------------- */

  useEffect(() => {
    const clockOffsetMs = measureClockOffsetMs(serverTime, Date.now());

    const tick = () => {
      setRemainingMs(
        getClientRemainingMs(expiresAt, clockOffsetMs, Date.now())
      );
    };

    tick();
    const intervalId = window.setInterval(tick, 1000);

    return () => window.clearInterval(intervalId);
  }, [expiresAt, serverTime]);

  /* ------------------------------ autosave ------------------------------- */

  const performSave = useCallback(async () => {
    if (statusRef.current !== 'in_progress') {
      return;
    }

    if (isSavingRef.current) {
      pendingSaveRef.current = true;
      return;
    }

    const codeToSave = codeRef.current;
    const languageToSave = languageRef.current;

    if (
      codeToSave === lastSavedCodeRef.current &&
      languageToSave === lastSavedLanguageRef.current
    ) {
      pendingSaveRef.current = false;
      return;
    }

    isSavingRef.current = true;
    setSaveState('saving');

    const outcome = await saveDraft(
      sessionId,
      codeToSave,
      languageToSave
    );
    isSavingRef.current = false;

    if (outcome.ok) {
      lastSavedCodeRef.current = codeToSave;
      lastSavedLanguageRef.current = languageToSave;
      setLastSavedAt(outcome.savedAt);
      setSaveState(codeRef.current === codeToSave ? 'saved' : 'dirty');
    } else {
      setSaveState('error');
    }

    if (pendingSaveRef.current) {
      pendingSaveRef.current = false;
      void saveFnRef.current();
    }
  }, [sessionId]);

  useEffect(() => {
    saveFnRef.current = performSave;
  }, [performSave]);

  useEffect(() => {
    if (status !== 'in_progress') {
      return;
    }

    if (
      code === lastSavedCodeRef.current &&
      language === lastSavedLanguageRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      void performSave();
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [code, language, status, performSave]);

  useEffect(() => {
    if (saveState !== 'error') {
      return;
    }

    const timer = window.setTimeout(() => {
      void performSave();
    }, AUTOSAVE_RETRY_MS);

    return () => window.clearTimeout(timer);
  }, [saveState, performSave]);

  /* ----------------------------- telemetry ------------------------------- */

  useEffect(() => {
    if (status !== 'in_progress') {
      return;
    }

    const intervalId = window.setInterval(() => {
      void recordEvent(sessionId, {
        type: 'snapshot',
        timestamp: new Date().toISOString(),
        metadata: { codeLength: codeRef.current.length },
      });
    }, SNAPSHOT_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [sessionId, status]);

  useEffect(() => {
    if (status !== 'in_progress') {
      return;
    }

    let isBlurred = false;

    const sendTabEvent = async (type: 'tab_blur' | 'tab_focus') => {
      const outcome = await recordEvent(sessionId, {
        type,
        timestamp: new Date().toISOString(),
        metadata: {},
      });

      if (!outcome.ok) {
        return;
      }

      if (outcome.departures !== null) {
        setDepartures(outcome.departures);
      }

      // The server may have applied the tab-switch policy.
      if (outcome.submission !== null) {
        statusRef.current = 'submitted';
        setStatus('submitted');
        setSubmittedAt(outcome.submission.submittedAt);
        setSubmittedReason(outcome.submission.reason);
      }
    };

    const handleBlur = () => {
      if (isBlurred) {
        return;
      }

      isBlurred = true;
      void sendTabEvent('tab_blur');
      void performSave();
    };

    const handleFocus = () => {
      if (!isBlurred) {
        return;
      }

      isBlurred = false;
      void sendTabEvent('tab_focus');
    };

    const handleVisibility = () => {
      if (document.hidden) {
        handleBlur();
        return;
      }

      handleFocus();
    };

    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [sessionId, status, performSave]);

  const handlePaste = useCallback(
    (length: number) => {
      if (statusRef.current !== 'in_progress') {
        return;
      }

      void recordEvent(sessionId, {
        type: 'paste',
        timestamp: new Date().toISOString(),
        metadata: { length },
      });
    },
    [sessionId]
  );

  /* ------------------------------- run ----------------------------------- */

  const availableLanguages = question.languages;

  const handleRun = useCallback(async () => {
    if (
      isRunningRef.current ||
      statusRef.current !== 'in_progress' ||
      codeRef.current.trim().length === 0
    ) {
      return;
    }

    isRunningRef.current = true;
    setIsRunning(true);
    setRunError(null);
    setRunErrorCode(null);
    setRunResult(null);

    const outcome = await runCandidateCode(
      sessionId,
      codeRef.current,
      languageRef.current,
      stdin
    );

    isRunningRef.current = false;
    setIsRunning(false);

    if (outcome.ok) {
      setRunResult(outcome.result);
    } else {
      setRunError(outcome.message);
      setRunErrorCode(outcome.code);
    }
  }, [sessionId, stdin]);

  /* ------------------------------ submit --------------------------------- */

  const submit = useCallback(
    async (reason: SubmissionReason) => {
      if (statusRef.current === 'submitted' || isSubmittingRef.current) {
        return;
      }

      isSubmittingRef.current = true;
      setIsSubmitting(true);
      setSubmitError(null);

      if (
        reason === 'manual' &&
        (codeRef.current !== lastSavedCodeRef.current ||
          languageRef.current !== lastSavedLanguageRef.current)
      ) {
        await performSave();
      }

      const outcome = await submitAssessment(
        sessionId,
        codeRef.current,
        languageRef.current,
        reason
      );

      isSubmittingRef.current = false;
      setIsSubmitting(false);

      if (outcome.ok || outcome.code === 'already_submitted') {
        statusRef.current = 'submitted';
        setStatus('submitted');
        setSubmittedAt(outcome.submittedAt);
        setSubmittedReason(reason);
        if (outcome.ok) {
          setSubmissionEvaluation(outcome.evaluation);
        }
        setShowConfirm(false);
        return;
      }

      setSubmitError(outcome.message);
    },
    [performSave, sessionId]
  );

  useEffect(() => {
    if (remainingMs === null || remainingMs > 0) {
      return;
    }

    if (autoSubmitStartedRef.current || statusRef.current === 'submitted') {
      return;
    }

    autoSubmitStartedRef.current = true;

    if (statusRef.current === 'in_progress') {
      statusRef.current = 'expired';
      setStatus('expired');
    }

    setShowConfirm(false);
    void submit('expired');
  }, [remainingMs, submit]);

  useEffect(() => {
    if (
      status !== 'expired' ||
      submitError === null ||
      !autoSubmitStartedRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      void submit('expired');
    }, AUTO_SUBMIT_RETRY_MS);

    return () => window.clearTimeout(timer);
  }, [status, submitError, submit]);

  /* ------------------------------ screens -------------------------------- */

  if (status === 'submitted') {
    const submittedContent =
      submittedReason === 'tab_policy'
        ? {
            tone: 'danger' as const,
            title: 'Assessment submitted automatically',
            message: `You left the assessment tab ${departures} ${
              departures === 1 ? 'time' : 'times'
            }. The proctoring policy submitted your latest saved code.`,
          }
        : submittedReason === 'expired'
          ? {
              tone: 'success' as const,
              title: 'Time is up — work submitted',
              message:
                'The assessment timer ended. Your latest saved code was submitted automatically.',
            }
          : {
              tone: 'success' as const,
              title: 'Assessment submitted',
              message:
                'Your final answer is saved. This session is now closed and cannot be edited.',
            };

    return (
      <div className="space-y-6">
        <ResultPanel
          testId="submitted-panel"
          tone={submittedContent.tone}
          title={submittedContent.title}
          message={submittedContent.message}
          detail={
            submittedAt === null
              ? null
              : `Submitted at ${formatIstTime(submittedAt)}`
          }
        />
        {submissionEvaluation === null ? null : (
          <div
            data-testid="submit-evaluation-panel"
            className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold">Evaluation summary</h3>
                <p className="text-xs text-slate-500">
                  Public and hidden test-case results
                </p>
              </div>
              <span
                data-testid="submit-tests-summary"
                className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-800"
              >
                Passed: {submissionEvaluation.passedCount} · Failed:{' '}
                {submissionEvaluation.failedCount} · Total:{' '}
                {submissionEvaluation.totalCount}
              </span>
            </div>

            {submissionEvaluation.publicTests.totalCount > 0 ? (
              <PublicTestCasesView
                summary={submissionEvaluation.publicTests}
                variant="light"
                testIdPrefix="submit-public"
              />
            ) : null}

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Hidden test cases
                </p>
                <span
                  data-testid="submit-hidden-summary"
                  className="text-xs font-semibold text-slate-700"
                >
                  {submissionEvaluation.hiddenTests.passedCount} /{' '}
                  {submissionEvaluation.hiddenTests.totalCount} passed
                </span>
              </div>
              {submissionEvaluation.hiddenTests.message ? (
                <p className="text-xs text-slate-600">
                  {submissionEvaluation.hiddenTests.message}
                </p>
              ) : null}
              {submissionEvaluation.hiddenTests.cases.length > 0 ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {submissionEvaluation.hiddenTests.cases.map((entry) => (
                    <span
                      key={entry.position}
                      data-testid={`submit-hidden-case-${entry.position}`}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                        entry.status === 'passed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      Hidden #{entry.position}: {CASE_STATUS_LABELS[entry.status]}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (status === 'expired') {
    return (
      <ResultPanel
        testId="expired-panel"
        tone="danger"
        title="Time is up"
        message={
          isSubmitting
            ? 'Saving your final answer now. Keep this page open.'
            : 'The assessment timer has ended. Your latest saved draft is sent as the final submission.'
        }
        detail={
          isSubmitting ? null : (submitError ?? 'The editor is now read-only.')
        }
        action={
          isSubmitting || submitError === null ? null : (
            <button
              type="button"
              onClick={() => void submit('expired')}
              className="mt-6 inline-flex items-center justify-center rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-500"
            >
              Retry submission
            </button>
          )
        }
      />
    );
  }

  const percentLeft =
    remainingMs === null
      ? 100
      : Math.max(0, Math.min(100, (remainingMs / ASSESSMENT_DURATION_MS) * 100));

  const timerText =
    remainingMs === null ? '--:--' : formatCountdown(remainingMs);
  const tone = getTimerTone(remainingMs ?? ASSESSMENT_DURATION_MS);
  const shortSessionId = sessionId.slice(0, 8);
  const saveStatus = describeSaveState(saveState, lastSavedAt);
  const cameraActive = cameraStatus === 'active' && cameraStream !== null;
  const screenActive = screenStatus === 'active' && screenStream !== null;

  return (
    <div className="space-y-6">
      <div className="sticky top-0 z-20 -mx-4 border-b border-slate-200 bg-slate-50/95 backdrop-blur sm:-mx-6">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Session
              </p>
              <p className="font-mono text-xs text-slate-600">
                {shortSessionId}
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
              In progress
            </span>
            <span
              data-testid="camera-indicator"
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                cameraActive
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                  : 'bg-red-50 text-red-700 ring-red-200'
              }`}
            >
              {cameraActive ? 'Camera active' : 'Camera inactive'}
            </span>
            <span
              data-testid="screen-indicator"
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                screenActive
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                  : 'bg-red-50 text-red-700 ring-red-200'
              }`}
            >
              {screenActive ? 'Screen sharing active' : 'Screen sharing inactive'}
            </span>
            <span
              data-testid="fullscreen-indicator"
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                isFullscreen
                  ? 'bg-slate-100 text-slate-700 ring-slate-200'
                  : 'bg-amber-50 text-amber-800 ring-amber-200'
              }`}
            >
              {isFullscreen ? 'Fullscreen' : 'Not fullscreen'}
            </span>
            <span
              data-testid="ai-proctoring-indicator"
              className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200"
              title={aiProctoring.statusMessage}
            >
              {aiProctoring.status === 'ready'
                ? 'AI monitor active'
                : aiProctoring.status === 'fallback'
                  ? 'AI fallback'
                  : aiProctoring.status === 'loading'
                    ? 'AI loading…'
                    : 'Proctoring ready'}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div
              className={`overflow-hidden rounded-lg border border-slate-300 bg-slate-900 ${
                cameraActive ? 'block' : 'hidden'
              }`}
            >
              <video
                ref={webcamVideoRef}
                data-testid="workspace-camera-preview"
                autoPlay
                muted
                playsInline
                className="h-9 w-12 object-cover sm:h-10 sm:w-14"
              />
            </div>
            <p className="hidden text-xs text-slate-500 lg:block">
              The server decides the end time.
            </p>
            <div className="text-right">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Time remaining
              </p>
              <p
                role="timer"
                aria-live="off"
                aria-label={`Time remaining: ${timerText}`}
                data-testid="remaining-time"
                className={`font-mono text-2xl font-semibold tabular-nums ${tone.text}`}
              >
                {timerText}
              </p>
            </div>
          </div>
        </div>

        <div
          className="h-1 w-full bg-slate-200"
          role="progressbar"
          aria-label="Time remaining"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percentLeft)}
        >
          <div
            className={`h-full transition-[width] duration-1000 ease-linear ${tone.bar}`}
            style={{ width: `${percentLeft}%` }}
          />
        </div>
      </div>

      {(!screenActive || !cameraActive || screenInterruptedBanner || cameraInterruptedBanner) ? (
        <div
          data-testid="proctoring-recovery-banner"
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="text-sm text-red-900">
            <p className="font-semibold">Proctoring recovery required</p>
            <p className="mt-1 text-xs leading-5 text-red-800">
              {!cameraActive && !screenActive
                ? 'Webcam and entire-screen sharing are not currently active. Re-enable both to comply with assessment proctoring policy.'
                : !screenActive
                  ? 'Entire-screen sharing is not active. Please re-share your entire screen.'
                  : 'Your webcam stream is disconnected. Please re-enable your camera.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!cameraActive ? (
              <button
                type="button"
                data-testid="recover-camera-button"
                onClick={() => void handleRecoverCamera()}
                className="rounded-lg bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-600"
              >
                Re-enable camera
              </button>
            ) : null}
            {!screenActive ? (
              <button
                type="button"
                data-testid="recover-screen-button"
                onClick={() => void handleRecoverScreenShare()}
                className="rounded-lg bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-600"
              >
                Re-share entire screen
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {fullscreenExitedBanner || !isFullscreen ? (
        <div
          data-testid="fullscreen-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <span>
            {fullscreenExitedBanner
              ? 'Fullscreen mode was exited and recorded. Please return to fullscreen.'
              : 'Fullscreen mode is recommended while taking the assessment.'}
          </span>
          <button
            type="button"
            data-testid="enter-fullscreen-button"
            onClick={() => void handleRequestFullscreen()}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
          >
            Enter fullscreen
          </button>
        </div>
      ) : null}

      {aiProctoring.lastAlertMessage ? (
        <div
          data-testid="ai-proctoring-notice"
          role="status"
          className="rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900"
        >
          <strong>Proctoring notice:</strong> {aiProctoring.lastAlertMessage}
        </div>
      ) : null}

      {aiProctoring.lastError ? (
        <div
          data-testid="ai-proctoring-error"
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <strong>Proctoring upload issue:</strong> {aiProctoring.lastError}
        </div>
      ) : null}

      {departures >= policy.warningThreshold ? (
        <div
          data-testid="policy-warning"
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-5"
        >
          <h2 className="text-sm font-semibold text-amber-900">
            Proctoring warning
          </h2>
          <p className="mt-1 text-sm leading-6 text-amber-800">
            You have left the assessment tab{' '}
            <strong>{departures}</strong>{' '}
            {departures === 1 ? 'time' : 'times'}.{' '}
            {policy.autoSubmitEnabled
              ? `At ${policy.autoSubmitThreshold} departures your assessment is submitted automatically.`
              : 'Your tab activity is recorded and shown to the reviewer.'}
          </p>
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
            Question 1 of 1 · {LANGUAGE_CONFIGS[language].label}
          </p>
          <h2 className="mt-2 text-xl font-semibold text-slate-900">
            {question.title}
          </h2>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            {question.description}
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium capitalize text-slate-600">
              {question.difficulty}
            </span>
            {question.topic ? (
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-medium text-indigo-700">
                {question.topic}
              </span>
            ) : null}
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
              {Math.round(question.timeLimitSeconds / 60)} minute limit
            </span>
          </div>

          {question.inputFormat ? (
            <div className="mt-5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Input format
              </h3>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                {question.inputFormat}
              </p>
            </div>
          ) : null}

          {question.outputFormat ? (
            <div className="mt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Output format
              </h3>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                {question.outputFormat}
              </p>
            </div>
          ) : null}

          {question.sqlSchema ? (
            <div className="mt-5" data-testid="candidate-sql-schema">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Database schema
              </h3>
              <pre className="mt-1.5 overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs leading-5 text-slate-100">
                {question.sqlSchema}
              </pre>
            </div>
          ) : null}

          {question.sqlSampleData ? (
            <div className="mt-4" data-testid="candidate-sql-sample-data">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Sample dataset
              </h3>
              <pre className="mt-1.5 overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs leading-5 text-slate-100">
                {question.sqlSampleData}
              </pre>
            </div>
          ) : null}

          <h3 className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Requirements
          </h3>
          <ul className="mt-2 space-y-2">
            {question.constraints.map((requirement) => (
              <li
                key={requirement}
                className="flex gap-2 text-sm leading-6 text-slate-600"
              >
                <span
                  aria-hidden="true"
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400"
                />
                <span>{requirement}</span>
              </li>
            ))}
          </ul>

          <h3 className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {question.examples.length === 1 ? 'Example' : 'Examples'}
          </h3>
          <div className="mt-2 space-y-4">
            {question.examples.map((example, index) => (
              <div key={index} className="space-y-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Input{question.examples.length > 1 ? ` ${index + 1}` : ''}
                  </p>
                  <pre className="mt-1 overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs leading-5 text-slate-100">
                    {example.input}
                  </pre>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Output{question.examples.length > 1 ? ` ${index + 1}` : ''}
                  </p>
                  <pre className="mt-1 overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs leading-5 text-slate-100">
                    {example.output}
                  </pre>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-[#282c34] shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5">
            <div className="flex items-center gap-3">
              <label htmlFor="language-select" className="sr-only">
                Programming language
              </label>
              <select
                id="language-select"
                data-testid="language-select"
                value={language}
                onChange={(event) =>
                  handleLanguageChange(
                    event.target.value as SubmissionLanguage
                  )
                }
                className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-medium text-slate-200 outline-none focus:ring-2 focus:ring-indigo-400"
              >
                {LANGUAGE_OPTIONS.filter((option) =>
                  availableLanguages.includes(option.value)
                ).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="font-mono text-xs text-slate-300">
                {LANGUAGE_CONFIGS[language].fileName}
              </span>
            </div>
            <div className="flex items-center gap-4">
              <span
                data-testid="save-status"
                aria-live="polite"
                className={`text-xs ${saveStatus.className}`}
              >
                {saveStatus.label}
              </span>
              <span className="text-xs text-slate-500">
                {code.length} characters
              </span>
            </div>
          </div>

          <CodeEditor
            initialValue={initialCode}
            value={code}
            language={language}
            onChange={handleCodeChange}
            onPaste={handlePaste}
            readOnly={false}
            ariaLabel={`Code editor for your ${LANGUAGE_CONFIGS[language].label} solution`}
          />

          <div className="space-y-3 border-t border-slate-800 px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  {language === 'sql' ? 'Run SQL query' : 'Run code'}
                </h3>
                <p className="text-xs text-slate-400">
                  {language === 'sql'
                    ? 'Runs your SQL query against an isolated in-memory sample database. Hidden test datasets are never shown.'
                    : 'Runs on the server code provider with the input below. Only sample runs are visible; hidden tests are never shown.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRun()}
                disabled={isRunning || code.trim().length === 0}
                data-testid="run-button"
                className="inline-flex items-center justify-center rounded-lg border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
              >
                {isRunning ? 'Running…' : 'Run code'}
              </button>
            </div>

            <div>
              <label
                htmlFor="run-stdin"
                className="text-xs font-medium text-slate-300"
              >
                {language === 'sql'
                  ? 'Optional custom seed SQL (leave blank to use sample dataset)'
                  : 'Standard input (from the sample)'}
              </label>
              <textarea
                id="run-stdin"
                data-testid="run-stdin"
                value={stdin}
                onChange={(event) => setStdin(event.target.value)}
                rows={3}
                spellCheck={false}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </div>

            {runError ? (
              <div
                role="alert"
                data-testid="run-error"
                className="space-y-1 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200"
              >
                <p>{runError}</p>
                {runErrorCode === 'execution_not_configured' ? (
                  <p className="text-[11px] text-red-300/90">
                    Administrator setup: configure <code>JUDGE0_API_URL</code> (and{' '}
                    <code>JUDGE0_API_KEY</code> / <code>JUDGE0_API_HOST</code> if
                    required by your Judge0 provider) in <code>.env.local</code>.
                  </p>
                ) : null}
              </div>
            ) : null}

            {runResult ? (
              <div
                data-testid="run-result"
                className="space-y-2 rounded-lg border border-slate-700 bg-slate-900 p-3 text-xs text-slate-200"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    data-testid="run-status"
                    className={`font-semibold ${
                      runResult.status === 'accepted'
                        ? 'text-emerald-300'
                        : 'text-amber-300'
                    }`}
                  >
                    {RUN_STATUS_LABELS[runResult.status]}
                  </span>
                  {runResult.timeMs === null ? null : (
                    <span className="text-slate-400">
                      {runResult.timeMs} ms
                    </span>
                  )}
                  {runResult.memoryKb === null ? null : (
                    <span className="text-slate-400">
                      {runResult.memoryKb} KB
                    </span>
                  )}
                </div>
                {runResult.message ? (
                  <p className="text-amber-200">{runResult.message}</p>
                ) : null}
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">
                    Standard output
                  </p>
                  <pre
                    data-testid="run-stdout"
                    className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs"
                  >
                    {runResult.stdout.trim().length === 0
                      ? '(no stdout produced)'
                      : runResult.stdout}
                  </pre>
                  {runResult.status === 'accepted' &&
                  runResult.stdout.trim().length === 0 &&
                  (!runResult.publicTests ||
                    runResult.publicTests.totalCount === 0) ? (
                    <p className="mt-1 text-[11px] text-amber-300">
                      Execution finished with no stdout output. Print or SELECT a
                      result to verify your code.
                    </p>
                  ) : null}
                </div>
                {runResult.stderr.trim().length > 0 ? (
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-slate-500">
                      Standard error
                    </p>
                    <pre
                      data-testid="run-stderr"
                      className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs text-red-200"
                    >
                      {runResult.stderr}
                    </pre>
                  </div>
                ) : null}
                {runResult.compileOutput.trim().length > 0 ? (
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-slate-500">
                      Compiler output
                    </p>
                    <pre
                      data-testid="run-compile-output"
                      className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs text-red-200"
                    >
                      {runResult.compileOutput}
                    </pre>
                  </div>
                ) : null}
                {runResult.publicTests &&
                runResult.publicTests.totalCount > 0 ? (
                  <PublicTestCasesView
                    summary={runResult.publicTests}
                    variant="dark"
                    testIdPrefix="run"
                  />
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-800 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-5 text-slate-400">
              Your code is autosaved. The editor only highlights syntax. Run
              code uses the server provider; submission is final.
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmitError(null);
                setShowConfirm(true);
              }}
              data-testid="submit-button"
              className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              Submit assessment
            </button>
          </div>
        </section>
      </div>

      {showConfirm ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-4"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="submit-dialog-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2
              id="submit-dialog-title"
              className="text-lg font-semibold text-slate-900"
            >
              Submit your assessment?
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              You cannot edit or submit again after this. Your latest code is
              sent to the assessment server.
            </p>

            {submitError ? (
              <p
                role="alert"
                className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              >
                {submitError}
              </p>
            ) : null}

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                disabled={isSubmitting}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => void submit('manual')}
                disabled={isSubmitting}
                data-testid="confirm-submit"
                className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:bg-indigo-300"
              >
                {isSubmitting ? 'Submitting…' : 'Confirm submission'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const CASE_STATUS_LABELS: Record<EvaluationCaseStatus, string> = {
  passed: 'Passed',
  wrong_answer: 'Wrong answer',
  compile_error: 'Compile error',
  runtime_error: 'Runtime error',
  timeout: 'Timed out',
  provider_error: 'Provider error',
  skipped: 'Skipped',
};

function PublicTestCasesView({
  summary,
  variant,
  testIdPrefix,
}: {
  readonly summary: PublicTestSummary;
  readonly variant: 'dark' | 'light';
  readonly testIdPrefix: string;
}) {
  const isDark = variant === 'dark';

  return (
    <div
      data-testid={`${testIdPrefix}-public-tests`}
      className={`space-y-2 border-t pt-3 ${
        isDark ? 'border-slate-800' : 'border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          className={`text-[11px] font-semibold uppercase tracking-wide ${
            isDark ? 'text-slate-400' : 'text-slate-600'
          }`}
        >
          Public test cases
        </p>
        <span
          data-testid={`${testIdPrefix}-tests-summary`}
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            summary.failedCount === 0
              ? isDark
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-emerald-100 text-emerald-800'
              : isDark
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-amber-100 text-amber-800'
          }`}
        >
          Passed: {summary.passedCount} · Failed: {summary.failedCount} · Total:{' '}
          {summary.totalCount}
        </span>
      </div>

      <div className="space-y-2">
        {summary.cases.map((entry) => (
          <div
            key={entry.position}
            data-testid={`${testIdPrefix}-test-case-${entry.position}`}
            className={`space-y-1.5 rounded-lg border p-2.5 text-xs ${
              isDark
                ? 'border-slate-800 bg-slate-950/60 text-slate-200'
                : 'border-slate-200 bg-slate-50 text-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                Sample test #{entry.position}
              </span>
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                  entry.status === 'passed'
                    ? isDark
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-emerald-100 text-emerald-800'
                    : isDark
                      ? 'bg-red-500/20 text-red-300'
                      : 'bg-red-100 text-red-800'
                }`}
              >
                {CASE_STATUS_LABELS[entry.status]}
              </span>
            </div>

            {entry.message ? (
              <p className={isDark ? 'text-amber-300' : 'text-amber-700'}>
                {entry.message}
              </p>
            ) : null}

            <div className="grid gap-2 sm:grid-cols-3">
              <div>
                <p
                  className={`text-[10px] uppercase ${
                    isDark ? 'text-slate-500' : 'text-slate-500'
                  }`}
                >
                  Input
                </p>
                <pre className="mt-0.5 max-h-24 overflow-auto whitespace-pre-wrap font-mono text-[11px]">
                  {entry.input.trim().length === 0 ? '(empty)' : entry.input}
                </pre>
              </div>
              <div>
                <p
                  className={`text-[10px] uppercase ${
                    isDark ? 'text-slate-500' : 'text-slate-500'
                  }`}
                >
                  Expected
                </p>
                <pre className="mt-0.5 max-h-24 overflow-auto whitespace-pre-wrap font-mono text-[11px]">
                  {entry.expectedOutput}
                </pre>
              </div>
              <div>
                <p
                  className={`text-[10px] uppercase ${
                    isDark ? 'text-slate-500' : 'text-slate-500'
                  }`}
                >
                  Actual output
                </p>
                <pre className="mt-0.5 max-h-24 overflow-auto whitespace-pre-wrap font-mono text-[11px]">
                  {entry.actualOutput.trim().length === 0
                    ? '(no stdout produced)'
                    : entry.actualOutput}
                </pre>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ResultPanel({
  testId,
  tone,
  title,
  message,
  detail,
  action,
}: {
  readonly testId: string;
  readonly tone: 'success' | 'danger';
  readonly title: string;
  readonly message: string;
  readonly detail: string | null;
  readonly action?: ReactNode;
}) {
  const toneClasses =
    tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
      : 'border-red-200 bg-red-50 text-red-900';

  return (
    <div
      data-testid={testId}
      role="status"
      className={`mx-auto mt-6 max-w-xl rounded-2xl border p-8 text-center ${toneClasses}`}
    >
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-3 text-sm leading-6">{message}</p>
      {detail ? <p className="mt-3 text-xs opacity-80">{detail}</p> : null}
      {action}
    </div>
  );
}
