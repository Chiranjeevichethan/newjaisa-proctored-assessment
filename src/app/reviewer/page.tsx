import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { ReviewerDashboard } from '@/components/reviewer/reviewer-dashboard';
import { ReviewerShell } from '@/components/reviewer/reviewer-shell';
import { db } from '@/db';
import { createEventRepository } from '@/db/repositories/event-repository';
import { createReviewerRepository } from '@/db/repositories/reviewer-repository';
import { isReviewerPageAuthorized } from '@/lib/server/reviewer-page-auth';
import {
  buildRoster,
  groupEventsBySession,
} from '@/lib/reviewer/roster';

export const metadata: Metadata = {
  title: 'Reviewer dashboard | NewJaisa',
  robots: { index: false, follow: false },
};

function DashboardFallback() {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading the reviewer dashboard…</span>
      <div className="h-12 w-72 animate-pulse rounded-lg bg-slate-200" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <div
            key={index}
            className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white"
          />
        ))}
      </div>
      <div className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white" />
    </div>
  );
}

async function DashboardContent() {
  await connection();

  if (!(await isReviewerPageAuthorized())) {
    redirect('/reviewer/login');
  }

  const now = new Date().toISOString();
  const records = createReviewerRepository(db).listSessions();
  const eventsBySession = groupEventsBySession(
    createEventRepository(db).findAll()
  );
  const entries = buildRoster(records, eventsBySession, now);

  return (
    <ReviewerDashboard
      initialEntries={entries}
      initialServerTime={now}
    />
  );
}

export default function ReviewerDashboardPage() {
  return (
    <ReviewerShell>
      <Suspense fallback={<DashboardFallback />}>
        <DashboardContent />
      </Suspense>
    </ReviewerShell>
  );
}
