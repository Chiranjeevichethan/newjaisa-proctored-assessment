'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useProctoringMedia } from '@/components/proctoring/proctoring-media-provider';
import { DEFAULT_EVIDENCE_RETENTION_DAYS } from '@/domain/constants';
import {
  validateCandidateDetails,
  type CandidateFormErrors,
} from '@/lib/candidate-validation';

interface StartSessionResponse {
  readonly sessionId: string;
  readonly expiresAt: string;
  readonly serverTime: string;
}

interface ApiIssue {
  readonly path?: string;
  readonly message?: string;
}

interface ApiErrorBody {
  readonly error?: string;
  readonly message?: string;
  readonly issues?: readonly ApiIssue[];
}

function toFieldErrors(
  issues: readonly ApiIssue[] | undefined
): CandidateFormErrors {
  const errors: {
    candidateName?: string;
    candidateEmail?: string;
    consent?: string;
  } = {};

  for (const issue of issues ?? []) {
    if (issue.path === 'candidateName' && issue.message !== undefined) {
      errors.candidateName = issue.message;
    }

    if (issue.path === 'candidateEmail' && issue.message !== undefined) {
      errors.candidateEmail = issue.message;
    }
  }

  return errors;
}

function isStartSessionResponse(value: unknown): value is StartSessionResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { sessionId?: unknown }).sessionId === 'string'
  );
}

const inputClassName =
  'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:bg-slate-50';

export function StartSessionForm() {
  const router = useRouter();
  const {
    cameraStream,
    cameraStatus,
    cameraError,
    screenStatus,
    screenError,
    screenDisplaySurface,
    requestCamera,
    requestScreenShare,
  } = useProctoringMedia();

  const [candidateName, setCandidateName] = useState('');
  const [candidateEmail, setCandidateEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<CandidateFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }

    if (cameraStream) {
      video.srcObject = cameraStream;
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
  }, [cameraStream]);

  const cameraGranted = cameraStatus === 'active';
  const screenGranted = screenStatus === 'active';
  const setupReady = cameraGranted && screenGranted;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const nextErrors = validateCandidateDetails(
      { candidateName, candidateEmail },
      consent
    );

    setErrors(nextErrors);
    setFormError(null);

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    if (!setupReady) {
      setFormError(
        'Both webcam access and entire-screen sharing are required before starting the assessment timer.'
      );
      return;
    }

    setIsSubmitting(true);

    // Request fullscreen from the explicit candidate click gesture when available.
    try {
      if (
        typeof document !== 'undefined' &&
        !document.fullscreenElement &&
        typeof document.documentElement.requestFullscreen === 'function'
      ) {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch {
      // Fullscreen may be unavailable in embedded or automated contexts.
    }

    try {
      const response = await fetch('/api/sessions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidateName: candidateName.trim(),
          candidateEmail: candidateEmail.trim(),
        }),
      });

      const data: unknown = await response.json().catch(() => null);

      if (!response.ok || !isStartSessionResponse(data)) {
        const errorBody = data as ApiErrorBody | null;

        setErrors(toFieldErrors(errorBody?.issues));
        setFormError(
          errorBody?.message ?? 'We could not start your assessment. Try again.'
        );
        setIsSubmitting(false);
        return;
      }

      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.setItem(`nj_proctoring_init_${data.sessionId}`, '1');
        } catch {
          // Ignore storage unavailability.
        }
      }

      router.push(`/assessment/${data.sessionId}`);
    } catch {
      setFormError(
        'Network problem. Check your connection, then try again.'
      );
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
    >
      <h2 className="text-lg font-semibold text-slate-900">
        Candidate details &amp; proctoring setup
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        Complete both proctoring checks below. The 15-minute timer does not start
        until permissions are granted and you click Start Assessment.
      </p>

      <div className="mt-6 space-y-5">
        <div>
          <label
            htmlFor="candidateName"
            className="block text-sm font-medium text-slate-800"
          >
            Full name
          </label>
          <input
            id="candidateName"
            name="candidateName"
            type="text"
            autoComplete="name"
            value={candidateName}
            onChange={(event) => setCandidateName(event.target.value)}
            disabled={isSubmitting}
            aria-invalid={errors.candidateName !== undefined}
            aria-describedby={
              errors.candidateName ? 'candidateName-error' : undefined
            }
            className={`mt-1.5 ${inputClassName}`}
            placeholder="Asha Rao"
          />
          {errors.candidateName ? (
            <p
              id="candidateName-error"
              className="mt-1.5 text-sm text-red-600"
            >
              {errors.candidateName}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="candidateEmail"
            className="block text-sm font-medium text-slate-800"
          >
            Email address
          </label>
          <input
            id="candidateEmail"
            name="candidateEmail"
            type="email"
            autoComplete="email"
            value={candidateEmail}
            onChange={(event) => setCandidateEmail(event.target.value)}
            disabled={isSubmitting}
            aria-invalid={errors.candidateEmail !== undefined}
            aria-describedby={
              errors.candidateEmail ? 'candidateEmail-error' : undefined
            }
            className={`mt-1.5 ${inputClassName}`}
            placeholder="asha@example.com"
          />
          {errors.candidateEmail ? (
            <p
              id="candidateEmail-error"
              className="mt-1.5 text-sm text-red-600"
            >
              {errors.candidateEmail}
            </p>
          ) : null}
        </div>

        {/* Mandatory Proctoring Setup */}
        <div
          data-testid="proctoring-setup-panel"
          className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Mandatory proctoring permissions
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Grant both webcam access and entire-screen sharing to unlock Start
              Assessment.
            </p>
          </div>

          {/* 1. Webcam Setup */}
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-slate-900">
                  1. Webcam permission
                </p>
                <p
                  data-testid="camera-status"
                  className={`text-xs font-medium ${
                    cameraGranted
                      ? 'text-emerald-700'
                      : cameraError
                        ? 'text-red-600'
                        : 'text-slate-500'
                  }`}
                >
                  {cameraGranted
                    ? 'Camera active'
                    : cameraStatus === 'requesting'
                      ? 'Requesting camera permission…'
                      : 'Required before starting'}
                </p>
              </div>
              <button
                type="button"
                data-testid="enable-camera-button"
                onClick={() => void requestCamera()}
                disabled={isSubmitting || cameraStatus === 'requesting'}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  cameraGranted
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {cameraGranted ? 'Camera Ready' : 'Enable Camera'}
              </button>
            </div>

            {cameraError ? (
              <p
                role="alert"
                data-testid="camera-error"
                className="mt-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-700"
              >
                {cameraError}
              </p>
            ) : null}

            <div className="mt-3 overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
              <video
                ref={videoRef}
                data-testid="setup-camera-preview"
                autoPlay
                muted
                playsInline
                className={`h-36 w-full object-cover ${cameraGranted ? 'block' : 'hidden'}`}
              />
              {!cameraGranted ? (
                <div className="flex h-20 items-center justify-center px-3 text-center text-xs text-slate-400">
                  Live camera preview will appear here once camera access is granted.
                </div>
              ) : null}
            </div>
          </div>

          {/* 2. Entire Screen Sharing Setup */}
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-slate-900">
                  2. Entire screen sharing
                </p>
                <p
                  data-testid="screen-status"
                  className={`text-xs font-medium ${
                    screenGranted
                      ? 'text-emerald-700'
                      : screenError
                        ? 'text-red-600'
                        : 'text-slate-500'
                  }`}
                >
                  {screenGranted
                    ? screenDisplaySurface === 'monitor'
                      ? 'Entire screen sharing active'
                      : 'Screen sharing active (surface type not reported by browser)'
                    : screenStatus === 'requesting'
                      ? 'Waiting for screen selection…'
                      : 'Select "Entire Screen" when prompted'}
                </p>
              </div>
              <button
                type="button"
                data-testid="share-screen-button"
                onClick={() => void requestScreenShare()}
                disabled={isSubmitting || screenStatus === 'requesting'}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  screenGranted
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {screenGranted ? 'Screen Ready' : 'Share Entire Screen'}
              </button>
            </div>

            {screenError ? (
              <p
                role="alert"
                data-testid="screen-error"
                className="mt-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-700"
              >
                {screenError}
              </p>
            ) : (
              <p className="mt-2 text-xs leading-5 text-slate-500">
                Choose <strong>Entire Screen</strong> (not a single tab or
                window). Browser APIs verify the selected surface after sharing
                starts where supported, and cannot always lock the picker before
                selection. No continuous video or screen recordings are stored.
              </p>
            )}
          </div>
        </div>

        {/* Clear Consent & Retention Disclosure */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="mb-3 space-y-1.5 text-xs leading-5 text-slate-600">
            <p className="font-semibold text-slate-800">
              Proctoring notice &amp; data retention
            </p>
            <p>
              <strong>What is monitored:</strong> local in-browser face and
              mobile-phone detection on webcam frames, active camera and screen
              sharing status, fullscreen/tab focus changes, paste character
              counts (never clipboard text), and periodic code length snapshots.
            </p>
            <p>
              <strong>What is captured:</strong> still webcam snapshots are
              uploaded privately only when a confirmed alert (multiple faces,
              repeated face absence, visible mobile phone) or camera/screen
              interruption occurs.
            </p>
            <p>
              <strong>Access &amp; retention:</strong> snapshots are stored
              privately on the server and accessible only to authorized NewJaisa
              reviewers for up to{' '}
              <strong>{DEFAULT_EVIDENCE_RETENTION_DAYS} days</strong> (or until
              deleted earlier by a reviewer).
            </p>
          </div>

          <label className="flex gap-3 border-t border-slate-200 pt-3 text-sm text-slate-700">
            <input
              type="checkbox"
              name="consent"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              disabled={isSubmitting}
              aria-invalid={errors.consent !== undefined}
              aria-describedby={errors.consent ? 'consent-error' : undefined}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-2 focus:ring-indigo-300"
            />
            <span>
              I understand and consent to webcam, screen-sharing, fullscreen,
              and activity monitoring during this assessment, including private
              snapshot capture on confirmed alerts.
            </span>
          </label>
          {errors.consent ? (
            <p id="consent-error" className="mt-2 text-sm text-red-600">
              {errors.consent}
            </p>
          ) : null}
        </div>

        {formError ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {formError}
          </div>
        ) : null}

        <button
          type="submit"
          data-testid="start-assessment-button"
          disabled={isSubmitting || !setupReady}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-indigo-300"
        >
          {isSubmitting ? (
            <>
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
              />
              Starting assessment…
            </>
          ) : setupReady ? (
            'Start Assessment'
          ) : (
            'Grant Camera & Entire Screen to Start'
          )}
        </button>

        <p className="text-center text-xs text-slate-500">
          By starting, you agree to follow the assessment rules above.
        </p>
      </div>
    </form>
  );
}
