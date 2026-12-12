import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { PolicySettingsForm } from '@/components/reviewer/policy-settings-form';
import { ReviewerShell } from '@/components/reviewer/reviewer-shell';
import { db } from '@/db';
import { createPolicyRepository } from '@/db/repositories/policy-repository';
import { toProctoringPolicyView } from '@/lib/proctoring/tab-policy';
import { isReviewerPageAuthorized } from '@/lib/server/reviewer-page-auth';

export const metadata: Metadata = {
  title: 'Proctoring policy | NewJaisa',
  robots: { index: false, follow: false },
};

function SettingsFallback() {
  return (
    <div
      aria-busy="true"
      aria-live="polite"
      className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white"
    />
  );
}

async function SettingsContent() {
  await connection();

  if (!(await isReviewerPageAuthorized())) {
    redirect('/reviewer/login');
  }

  const policy = toProctoringPolicyView(createPolicyRepository(db).get());

  return <PolicySettingsForm initialPolicy={policy} />;
}

export default function ReviewerSettingsPage() {
  return (
    <ReviewerShell>
      <Suspense fallback={<SettingsFallback />}>
        <SettingsContent />
      </Suspense>
    </ReviewerShell>
  );
}
