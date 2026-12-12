import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { ActivitySummaryPanel } from '@/components/reviewer/activity-summary-panel';
import { ActivityTimeline } from '@/components/reviewer/activity-timeline';
import { EvaluationPanel } from '@/components/reviewer/evaluation-panel';
import { ProctoringEvidencePanel } from '@/components/reviewer/proctoring-evidence-panel';
import { ReviewerCodeViewer } from '@/components/reviewer/reviewer-code-viewer';
import { ReviewerReviewForm } from '@/components/reviewer/reviewer-review-form';
import { ReviewerShell } from '@/components/reviewer/reviewer-shell';
import { StatusBadge } from '@/components/reviewer/status-badge';
import { db } from '@/db';
import { createEvaluationRepository } from '@/db/repositories/evaluation-repository';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createEvidenceRepository } from '@/db/repositories/evidence-repository';
import { createPolicyRepository } from '@/db/repositories/policy-repository';
import { createReviewerRepository } from '@/db/repositories/reviewer-repository';
import { getEffectiveStatus } from '@/domain/session';
import type { SubmissionReason } from '@/domain/types';
import {
  formatDuration,
  formatIstDateTime,
} from '@/lib/reviewer/format';
import {
  toProctoringPolicyView,
} from '@/lib/proctoring/tab-policy';
import {
  buildActivityReview,
  buildActivityTimeline,
} from '@/lib/reviewer/activity';
import { buildProctoringEvidenceSummary } from '@/lib/reviewer/proctoring-evidence';
import { getEvidenceRetentionDays } from '@/lib/server/evidence-storage';
import { isReviewerPageAuthorized } from '@/lib/server/reviewer-page-auth';

export const metadata: Metadata = {
  title: 'Candidate review | NewJaisa',
  robots: { index: false, follow: false },
};

interface ReviewerSessionPageProps {
  readonly params: Promise<{ sessionId: string }>;
}

function diffSeconds(fromIso: string, toIso: string): number {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);

  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    return 0;
  }

  return Math.max(0, (to - from) / 1000);
}

function reasonLabel(reason: SubmissionReason | null): string {
  if (reason === 'manual') {
    return 'Manual submission';
  }

  if (reason === 'expired') {
    return 'Automatic at expiry';
  }

  if (reason === 'tab_policy') {
    return 'Automatic (tab-switch policy)';
  }

  return 'Reason not recorded';
}

function ReviewFallback() {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading the candidate review…</span>
      <div className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <div className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        <div className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      </div>
    </div>
  );
}

async function ReviewerSessionContent({
  params,
}: ReviewerSessionPageProps) {
  await connection();

  if (!(await isReviewerPageAuthorized())) {
    redirect('/reviewer/login');
  }

  const { sessionId } = await params;
  const record = createReviewerRepository(db).findSession(sessionId);

  if (record === null) {
    notFound();
  }

  const { session, submission } = record;
  const serverTime = new Date().toISOString();
  const status = getEffectiveStatus(session, serverTime);
  const events = createEventRepository(db).findBySessionId(sessionId);
  const evidenceRecords = createEvidenceRepository(db).findBySessionId(sessionId);
  const proctoringEvidence = buildProctoringEvidenceSummary(
    evidenceRecords,
    events,
    session.startedAt
  );
  const evidenceRetentionDays = getEvidenceRetentionDays();
  const activity = buildActivityReview(events);
  const policy = toProctoringPolicyView(createPolicyRepository(db).get());
  const evaluation =
    submission === null
      ? null
      : createEvaluationRepository(db).findBySubmissionId(submission.id);
  const timeline = buildActivityTimeline(
    events,
    submission,
    session.startedAt
  );

  const elapsedSeconds =
    status === 'in_progress'
      ? diffSeconds(session.startedAt, serverTime)
      : diffSeconds(
          session.startedAt,
          submission?.submittedAt ?? session.expiresAt
        );

  const remainingSeconds =
    status === 'in_progress'
      ? diffSeconds(serverTime, session.expiresAt)
      : 0;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/reviewer"
          className="text-xs font-medium text-slate-500 underline-offset-4 hover:text-slate-800 hover:underline"
        >
          ← Back to dashboard
        </Link>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold text-slate-900">
                {session.candidateName}
              </h1>
              <StatusBadge status={status} />
              {session.score === null ? null : (
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                  Scored {session.score}/100
                </span>
              )}
            </div>
            <p className="mt-1 break-all text-sm text-slate-600">
              {session.candidateEmail}
            </p>
            <p className="mt-1 font-mono text-[11px] text-slate-400">
              Session {session.id}
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-4 text-xs sm:text-right">
            <div>
              <dt className="font-medium uppercase tracking-wide text-slate-500">
                Started
              </dt>
              <dd className="mt-0.5 font-mono text-slate-700">
                {formatIstDateTime(session.startedAt)}
              </dd>
            </div>
            <div>
              <dt className="font-medium uppercase tracking-wide text-slate-500">
                Expired / ends
              </dt>
              <dd className="mt-0.5 font-mono text-slate-700">
                {formatIstDateTime(session.expiresAt)}
              </dd>
            </div>
            <div>
              <dt className="font-medium uppercase tracking-wide text-slate-500">
                Submitted
              </dt>
              <dd className="mt-0.5 font-mono text-slate-700">
                {submission === null
                  ? 'Not submitted'
                  : formatIstDateTime(submission.submittedAt)}
              </dd>
            </div>
            <div>
              <dt className="font-medium uppercase tracking-wide text-slate-500">
                {status === 'in_progress' ? 'Remaining' : 'Elapsed'}
              </dt>
              <dd className="mt-0.5 font-mono text-slate-700">
                {formatDuration(
                  status === 'in_progress' ? remainingSeconds : elapsedSeconds
                )}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <div className="min-w-0 space-y-6">
          <section
            aria-labelledby="submitted-code-heading"
            className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-6">
              <div>
                <h2
                  id="submitted-code-heading"
                  className="text-base font-semibold text-slate-900"
                >
                  Submitted code
                </h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Read-only. The code is displayed as text and is never executed
                  on this server.
                </p>
              </div>
              {submission === null ? null : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                    {submission.language}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                    {submission.code.length} characters
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      submission.reason === null
                        ? 'bg-slate-100 text-slate-500'
                        : 'bg-indigo-50 text-indigo-700'
                    }`}
                  >
                    {reasonLabel(submission.reason)}
                  </span>
                </div>
              )}
            </div>

            {submission === null ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">
                  No submission was stored
                </p>
                <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-slate-500">
                  {status === 'in_progress'
                    ? 'This assessment is still open. The candidate has not submitted yet.'
                    : 'The session ended without a stored submission, so there is no code to review.'}
                </p>
              </div>
            ) : (
              <ReviewerCodeViewer
                code={submission.code}
                language={submission.language}
              />
            )}
          </section>

          <ProctoringEvidencePanel
            sessionId={session.id}
            initialSummary={proctoringEvidence}
            retentionDays={evidenceRetentionDays}
            sessionStatus={status}
          />

          <section
            aria-labelledby="activity-timeline-heading"
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
          >
            <div className="border-b border-slate-200 p-6">
              <h2
                id="activity-timeline-heading"
                className="text-base font-semibold text-slate-900"
              >
                Activity timeline
              </h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Stored events in time order, plus the submission record.
                Snapshots hold the code length only. Times are IST.
              </p>
            </div>
            <ActivityTimeline entries={timeline} />
          </section>
        </div>

        <aside className="min-w-0 space-y-6">
          <EvaluationPanel evaluation={evaluation} />

          <ActivitySummaryPanel
            summary={{
              ...activity.summary,
              departures: activity.departures,
            }}
            warnings={activity.warnings}
            flagCount={activity.flagCount}
          />

          <ReviewerReviewForm
            sessionId={session.id}
            initialScore={session.score}
            initialNotes={session.reviewerNote}
          />

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">
              Proctoring policy
            </h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Warning at</dt>
                <dd className="font-medium text-slate-800">
                  {policy.warningThreshold} departures
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Automatic submission</dt>
                <dd className="font-medium text-slate-800">
                  {policy.autoSubmitEnabled
                    ? `At ${policy.autoSubmitThreshold} departures`
                    : 'Disabled'}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              This is the policy that is active now. It can be changed under
              Policy in the dashboard.
            </p>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">
              Session facts
            </h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Session status</dt>
                <dd className="font-medium text-slate-800">{status}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Submission stored</dt>
                <dd className="font-medium text-slate-800">
                  {submission === null ? 'No' : 'Yes'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Recorded flags</dt>
                <dd className="font-medium text-slate-800">
                  {activity.flagCount}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Events</dt>
                <dd className="font-medium text-slate-800">
                  {activity.summary.eventCount}
                </dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}

export default function ReviewerSessionPage({
  params,
}: ReviewerSessionPageProps) {
  return (
    <ReviewerShell>
      <Suspense fallback={<ReviewFallback />}>
        <ReviewerSessionContent params={params} />
      </Suspense>
    </ReviewerShell>
  );
}
