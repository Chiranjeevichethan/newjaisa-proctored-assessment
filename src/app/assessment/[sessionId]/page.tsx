import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense, type ReactNode } from 'react';
import { AssessmentWorkspace } from '@/components/assessment/assessment-workspace';
import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createPolicyRepository } from '@/db/repositories/policy-repository';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { SESSION_STATUS } from '@/domain/constants';
import { getEffectiveStatus } from '@/domain/session';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_CONFIGS,
} from '@/lib/assessment/languages';
import { legacyCandidateQuestion } from '@/lib/questions/default-question';
import {
  countTabDepartures,
  toProctoringPolicyView,
} from '@/lib/proctoring/tab-policy';
import { verifyCandidateToken } from '@/lib/server/candidate-token';
import { CANDIDATE_TOKEN_COOKIE } from '@/lib/server/session-cookie';

export const metadata: Metadata = {
  title: 'Assessment | NewJaisa',
  robots: { index: false, follow: false },
};

interface AssessmentPageProps {
  readonly params: Promise<{ sessionId: string }>;
}

function formatUtcTime(isoTime: string): string {
  const parsed = new Date(isoTime);

  if (Number.isNaN(parsed.getTime())) {
    return isoTime;
  }

  return `${new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed)} UTC`;
}

function PageShell({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white"
            >
              NJ
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">NewJaisa</p>
              <p className="text-xs text-slate-500">Proctored Assessment</p>
            </div>
          </div>
          <Link
            href="/"
            className="text-xs font-medium text-slate-500 underline-offset-4 hover:text-slate-800 hover:underline"
          >
            Back to start
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>
    </div>
  );
}

function LoadingPlaceholder() {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading your assessment…</span>
      <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        <div className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      </div>
    </div>
  );
}

function AccessDenied() {
  return (
    <div className="mx-auto mt-12 max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
      <h1 className="text-xl font-semibold text-slate-900">
        This assessment is not open in this browser
      </h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">
        The candidate access cookie for this session is missing or does not
        match. Start the assessment from the onboarding page in the same
        browser, or contact your assessment coordinator.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex items-center justify-center rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500"
      >
        Go to onboarding
      </Link>
    </div>
  );
}

function SubmittedNotice({
  candidateName,
}: {
  readonly candidateName: string;
}) {
  return (
    <div className="mx-auto mt-12 max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
      <h1 className="text-xl font-semibold text-slate-900">
        Assessment already submitted
      </h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">
        Thank you, {candidateName}. This session has a submission and cannot be
        opened again.
      </p>
    </div>
  );
}

async function AssessmentContent({ params }: AssessmentPageProps) {
  // The session lookup and the server clock must run per request.
  await connection();

  const { sessionId } = await params;

  const repository = createSessionRepository(db);
  const session = repository.findById(sessionId);

  if (session === null) {
    notFound();
  }

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(CANDIDATE_TOKEN_COOKIE)?.value;
  const tokenHash = repository.findTokenHashById(sessionId);

  const authorized =
    rawToken !== undefined &&
    tokenHash !== null &&
    verifyCandidateToken(rawToken, tokenHash);

  if (!authorized) {
    return <AccessDenied />;
  }

  const serverTime = new Date().toISOString();
  const status = getEffectiveStatus(session, serverTime);

  if (status === SESSION_STATUS.SUBMITTED) {
    return <SubmittedNotice candidateName={session.candidateName} />;
  }

  const draft = repository.findDraft(session.id);
  const questionRepository = createQuestionRepository(db);
  const question =
    questionRepository.findQuestionForSession(session.id) ??
    questionRepository.findAssignableQuestion() ??
    legacyCandidateQuestion();
  const initialLanguage =
    draft !== null && question.languages.includes(draft.language)
      ? draft.language
      : (question.languages[0] ?? DEFAULT_LANGUAGE);
  const policy = toProctoringPolicyView(createPolicyRepository(db).get());
  const departures = countTabDepartures(
    createEventRepository(db).findBySessionId(session.id)
  );

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Engineering &amp; QA Intern Assessment
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {session.candidateName} · {session.candidateEmail}
          </p>
        </div>
        <dl className="flex gap-6 text-xs text-slate-500">
          <div>
            <dt className="font-medium uppercase tracking-wide">Started</dt>
            <dd className="mt-0.5 font-mono text-slate-700">
              {formatUtcTime(session.startedAt)}
            </dd>
          </div>
          <div>
            <dt className="font-medium uppercase tracking-wide">Ends</dt>
            <dd className="mt-0.5 font-mono text-slate-700">
              {formatUtcTime(session.expiresAt)}
            </dd>
          </div>
        </dl>
      </div>

      <AssessmentWorkspace
        sessionId={session.id}
        expiresAt={session.expiresAt}
        serverTime={serverTime}
        initialCode={
          draft?.code ??
          question.starterCode[initialLanguage] ??
          LANGUAGE_CONFIGS[initialLanguage].starterCode
        }
        question={question}
        initialLanguage={initialLanguage}
        initialSavedAt={draft?.updatedAt ?? null}
        initialStatus={
          status === SESSION_STATUS.EXPIRED ? 'expired' : 'in_progress'
        }
        initialDepartures={departures}
        policy={policy}
      />
    </>
  );
}

export default function AssessmentPage({ params }: AssessmentPageProps) {
  return (
    <PageShell>
      <Suspense fallback={<LoadingPlaceholder />}>
        <AssessmentContent params={params} />
      </Suspense>
    </PageShell>
  );
}
