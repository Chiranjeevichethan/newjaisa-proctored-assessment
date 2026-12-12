import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { QuestionEditor } from '@/components/reviewer/question-editor';
import { ReviewerShell } from '@/components/reviewer/reviewer-shell';
import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { isReviewerPageAuthorized } from '@/lib/server/reviewer-page-auth';

export const metadata: Metadata = {
  title: 'Edit question | NewJaisa',
  robots: { index: false, follow: false },
};

interface EditQuestionPageProps {
  readonly params: Promise<{ questionId: string }>;
}

async function EditQuestionContent({ params }: EditQuestionPageProps) {
  await connection();

  if (!(await isReviewerPageAuthorized())) {
    redirect('/reviewer/login');
  }

  const { questionId } = await params;
  const question = createQuestionRepository(db).findById(questionId);

  if (question === null) {
    notFound();
  }

  return (
    <div className="space-y-4">
      <Link
        href="/reviewer/questions"
        className="text-xs font-medium text-slate-500 underline-offset-4 hover:text-slate-800 hover:underline"
      >
        ← Back to question bank
      </Link>
      <QuestionEditor initial={question} />
    </div>
  );
}

export default function EditQuestionPage({ params }: EditQuestionPageProps) {
  return (
    <ReviewerShell>
      <Suspense fallback={null}>
        <EditQuestionContent params={params} />
      </Suspense>
    </ReviewerShell>
  );
}
