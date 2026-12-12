import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { QuestionEditor } from '@/components/reviewer/question-editor';
import { ReviewerShell } from '@/components/reviewer/reviewer-shell';
import { isReviewerPageAuthorized } from '@/lib/server/reviewer-page-auth';

export const metadata: Metadata = {
  title: 'New question | NewJaisa',
  robots: { index: false, follow: false },
};

async function NewQuestionContent() {
  await connection();

  if (!(await isReviewerPageAuthorized())) {
    redirect('/reviewer/login');
  }

  return <QuestionEditor initial={null} />;
}

export default function NewQuestionPage() {
  return (
    <ReviewerShell>
      <Suspense fallback={null}>
        <NewQuestionContent />
      </Suspense>
    </ReviewerShell>
  );
}
