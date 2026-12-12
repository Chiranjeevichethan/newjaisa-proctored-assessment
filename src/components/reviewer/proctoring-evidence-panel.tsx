'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionStatus } from '@/domain/types';
import {
  formatIstDateTime,
  formatIstTime,
  formatOffsetSeconds,
} from '@/lib/reviewer/format';
import type {
  ProctoringEvidenceItem,
  ProctoringEvidenceSummary,
} from '@/lib/reviewer/proctoring-evidence';

interface ProctoringEvidencePanelProps {
  readonly sessionId: string;
  readonly initialSummary: ProctoringEvidenceSummary;
  readonly retentionDays: number;
  readonly sessionStatus?: SessionStatus;
}

function formatConfidence(confidence: number | null): string {
  if (confidence === null || !Number.isFinite(confidence)) {
    return 'N/A';
  }

  return `${Math.round(confidence * 100)}%`;
}

function formatBytes(byteSize: number | null): string {
  if (byteSize === null || byteSize <= 0) {
    return '';
  }

  return `${Math.max(1, Math.round(byteSize / 1024))} KB`;
}

export function ProctoringEvidencePanel({
  sessionId,
  initialSummary,
  retentionDays,
  sessionStatus,
}: ProctoringEvidencePanelProps) {
  const [fetchedSummary, setFetchedSummary] =
    useState<ProctoringEvidenceSummary | null>(null);
  const summary = fetchedSummary ?? initialSummary;
  const [expandedItem, setExpandedItem] =
    useState<ProctoringEvidenceItem | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failedImageIds, setFailedImageIds] = useState<Record<string, boolean>>({});

  const refreshSummary = useCallback(async () => {
    setIsRefreshing(true);
    setLoadError(null);

    try {
      const response = await fetch(
        `/api/reviewer/sessions/${encodeURIComponent(sessionId)}/evidence`,
        { cache: 'no-store', credentials: 'same-origin' }
      );

      if (!response.ok) {
        setLoadError(
          `Could not load proctoring evidence (HTTP ${response.status}).`
        );
        return;
      }

      const body = (await response.json()) as {
        summary: ProctoringEvidenceSummary;
      };
      setFetchedSummary(body.summary);
      setFailedImageIds({});
    } catch {
      setLoadError('Network error while refreshing proctoring evidence.');
    } finally {
      setIsRefreshing(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (sessionStatus !== 'in_progress') {
      return;
    }

    const intervalId = window.setInterval(() => {
      void refreshSummary();
    }, 5_000);

    return () => window.clearInterval(intervalId);
  }, [sessionStatus, refreshSummary]);

  async function handleDeleteSingle(evidenceId: string) {
    if (isMutating) {
      return;
    }

    setIsMutating(true);
    setActionMessage(null);

    try {
      const response = await fetch(
        `/api/reviewer/evidence/${encodeURIComponent(evidenceId)}`,
        {
          method: 'DELETE',
          cache: 'no-store',
          credentials: 'same-origin',
        }
      );

      if (!response.ok) {
        setActionMessage('Could not delete snapshot. Try again.');
      } else {
        if (expandedItem?.evidenceId === evidenceId) {
          setExpandedItem(null);
        }
        await refreshSummary();
        setActionMessage('Snapshot deleted.');
      }
    } catch {
      setActionMessage('Network error while deleting snapshot.');
    } finally {
      setIsMutating(false);
    }
  }

  async function handleDeleteAllSessionEvidence() {
    if (isMutating) {
      return;
    }

    setIsMutating(true);
    setActionMessage(null);

    try {
      const response = await fetch(
        `/api/reviewer/sessions/${encodeURIComponent(sessionId)}/evidence`,
        {
          method: 'DELETE',
          cache: 'no-store',
          credentials: 'same-origin',
        }
      );

      if (!response.ok) {
        setActionMessage('Could not delete session snapshots.');
      } else {
        const body = (await response.json()) as { deletedCount: number };
        setExpandedItem(null);
        setConfirmDeleteAll(false);
        await refreshSummary();
        setActionMessage(
          `Deleted ${body.deletedCount} snapshot${body.deletedCount === 1 ? '' : 's'} for this session.`
        );
      }
    } catch {
      setActionMessage('Network error while deleting session snapshots.');
    } finally {
      setIsMutating(false);
    }
  }

  async function handlePurgeExpired() {
    if (isMutating) {
      return;
    }

    setIsMutating(true);
    setActionMessage(null);

    try {
      const response = await fetch('/api/reviewer/evidence/purge', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
      });

      if (!response.ok) {
        setActionMessage('Could not purge expired evidence.');
      } else {
        const body = (await response.json()) as { deletedCount: number };
        await refreshSummary();
        setActionMessage(
          `Purged ${body.deletedCount} expired snapshot${body.deletedCount === 1 ? '' : 's'} across all sessions.`
        );
      }
    } catch {
      setActionMessage('Network error while purging expired evidence.');
    } finally {
      setIsMutating(false);
    }
  }

  const metrics = [
    {
      label: 'Total alerts',
      value: summary.totalAlerts,
      testId: 'proctoring-total-alerts',
    },
    {
      label: 'Multiple-person',
      value: summary.multipleFacesCount,
      testId: 'proctoring-multiple-faces-count',
    },
    {
      label: 'Phone detections',
      value: summary.phoneDetectionCount,
      testId: 'proctoring-phone-count',
    },
    {
      label: 'Face absences',
      value: summary.faceAbsenceCount,
      testId: 'proctoring-face-absent-count',
    },
    {
      label: 'Screen interruptions',
      value: summary.screenShareInterruptionCount,
      testId: 'proctoring-screen-interrupted-count',
    },
    {
      label: 'Camera interruptions',
      value: summary.cameraInterruptionCount,
      testId: 'proctoring-camera-interrupted-count',
    },
  ];

  return (
    <section
      aria-labelledby="ai-proctoring-evidence-heading"
      data-testid="ai-proctoring-evidence-section"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
    >
      <div className="border-b border-slate-200 p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2
              id="ai-proctoring-evidence-heading"
              className="text-base font-semibold text-slate-900"
            >
              AI Proctoring Evidence
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Possible alerts only — not confirmed misconduct. Automated face,
              phone, and device signals require human review.
            </p>
          </div>
          <span className="self-start rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
            Retention: {retentionDays} days
          </span>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {metrics.map((metric) => (
            <div
              key={metric.label}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
            >
              <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                {metric.label}
              </dt>
              <dd
                data-testid={metric.testId}
                className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900"
              >
                {metric.value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs">
          <p className="text-slate-500">
            Stored snapshots: <strong>{summary.snapshotCount}</strong> (private
            authenticated access only).
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRefreshing || isMutating}
              onClick={() => void refreshSummary()}
              data-testid="refresh-evidence"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {isRefreshing ? 'Refreshing…' : 'Refresh evidence'}
            </button>
            <button
              type="button"
              disabled={isMutating}
              onClick={() => void handlePurgeExpired()}
              data-testid="purge-expired-evidence"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Purge expired evidence
            </button>
            {summary.snapshotCount > 0 ? (
              confirmDeleteAll ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => void handleDeleteAllSessionEvidence()}
                    data-testid="confirm-delete-all-evidence"
                    className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                  >
                    Confirm delete all
                  </button>
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => setConfirmDeleteAll(false)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={() => setConfirmDeleteAll(true)}
                  data-testid="delete-all-evidence"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  Delete session snapshots
                </button>
              )
            ) : null}
          </div>
        </div>

        {loadError ? (
          <p
            role="alert"
            data-testid="evidence-load-error"
            className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {loadError}
          </p>
        ) : null}

        {actionMessage ? (
          <p
            role="status"
            data-testid="evidence-action-status"
            className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
          >
            {actionMessage}
          </p>
        ) : null}
      </div>

      {summary.items.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <p className="text-sm font-medium text-slate-800">
            No AI proctoring alerts or snapshots recorded
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-slate-500">
            Confirmed face, phone, camera, or screen-sharing events and their
            webcam snapshots appear here in chronological order.
          </p>
        </div>
      ) : (
        <ol className="divide-y divide-slate-100">
          {summary.items.map((item) => (
            <li
              key={item.id}
              data-testid="proctoring-evidence-item"
              className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900">
                    {item.isAlert ? 'Possible alert' : 'Proctoring event'}
                  </span>
                  <span className="font-mono text-xs text-slate-600">
                    {formatIstTime(item.timestamp)}
                  </span>
                  {item.secondsFromStart === null ? null : (
                    <span className="font-mono text-[11px] text-slate-400">
                      ({formatOffsetSeconds(item.secondsFromStart)} from start)
                    </span>
                  )}
                </div>

                <p className="text-sm font-semibold text-slate-900">
                  {item.label}
                </p>
                <p className="text-xs leading-5 text-slate-600">
                  {item.detail}
                </p>

                <dl className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-[11px] text-slate-500">
                  <div>
                    <dt className="inline font-medium">Confidence: </dt>
                    <dd className="inline font-mono text-slate-700">
                      {formatConfidence(item.confidence)}
                    </dd>
                  </div>
                  {item.faceCount === null ? null : (
                    <div>
                      <dt className="inline font-medium">Faces: </dt>
                      <dd className="inline font-mono text-slate-700">
                        {item.faceCount}
                      </dd>
                    </div>
                  )}
                  {item.expiresAt ? (
                    <div>
                      <dt className="inline font-medium">Retained until: </dt>
                      <dd className="inline font-mono text-slate-700">
                        {formatIstDateTime(item.expiresAt)}
                      </dd>
                    </div>
                  ) : null}
                  {typeof item.details.label === 'string' ? (
                    <div>
                      <dt className="inline font-medium">Object: </dt>
                      <dd className="inline font-mono text-slate-700">
                        {item.details.label}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              {item.hasSnapshot && item.evidenceId ? (
                <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                  {failedImageIds[item.evidenceId] ? (
                    <div className="flex h-24 w-36 flex-col items-center justify-center rounded-lg border border-red-200 bg-red-50 p-2 text-center text-[11px] text-red-700">
                      <span>Snapshot failed to load</span>
                      <button
                        type="button"
                        onClick={() =>
                          setFailedImageIds((prev) => ({
                            ...prev,
                            [item.evidenceId!]: false,
                          }))
                        }
                        className="mt-1 font-semibold underline"
                      >
                        Retry
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setExpandedItem(item)}
                      data-testid={`expand-snapshot-${item.evidenceId}`}
                      className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                      title="Expand snapshot"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated private API endpoint requires direct cookie request */}
                      <img
                        src={`/api/reviewer/evidence/${encodeURIComponent(item.evidenceId)}`}
                        alt={`Snapshot for ${item.label} at ${formatIstTime(item.timestamp)}`}
                        onError={() =>
                          setFailedImageIds((prev) => ({
                            ...prev,
                            [item.evidenceId!]: true,
                          }))
                        }
                        className="h-24 w-36 object-cover transition group-hover:opacity-90"
                      />
                      <span className="absolute inset-x-0 bottom-0 bg-slate-950/75 px-2 py-0.5 text-[10px] font-medium text-white">
                        Click to expand{' '}
                        {item.byteSize ? `(${formatBytes(item.byteSize)})` : ''}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => void handleDeleteSingle(item.evidenceId!)}
                    data-testid={`delete-snapshot-${item.evidenceId}`}
                    className="text-[11px] font-medium text-red-600 underline-offset-4 hover:underline disabled:opacity-50"
                  >
                    Delete snapshot
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {expandedItem && expandedItem.evidenceId ? (
        <div
          role="presentation"
          onClick={() => setExpandedItem(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="expanded-snapshot-title"
            data-testid="expanded-snapshot-dialog"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                  Possible alert — not confirmed misconduct
                </p>
                <h3
                  id="expanded-snapshot-title"
                  className="mt-0.5 text-base font-semibold text-slate-900"
                >
                  {expandedItem.label}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatIstDateTime(expandedItem.timestamp)} · Confidence:{' '}
                  {formatConfidence(expandedItem.confidence)}
                  {expandedItem.faceCount === null
                    ? ''
                    : ` · Faces: ${expandedItem.faceCount}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExpandedItem(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
            <div className="bg-slate-950 p-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated private API endpoint */}
              <img
                src={`/api/reviewer/evidence/${encodeURIComponent(expandedItem.evidenceId)}`}
                alt={`Full-size snapshot for ${expandedItem.label}`}
                className="mx-auto max-h-[65vh] w-auto rounded-lg object-contain"
              />
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-xs text-slate-500">
              <span>{expandedItem.detail}</span>
              <button
                type="button"
                disabled={isMutating}
                onClick={() =>
                  void handleDeleteSingle(expandedItem.evidenceId!)
                }
                className="shrink-0 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 font-medium text-red-700 hover:bg-red-100"
              >
                Delete snapshot
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
