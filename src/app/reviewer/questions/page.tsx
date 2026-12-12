import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { QuestionBankList } from '@/components/reviewer/question-bank-list';
import { ReviewerShell } from '@/components/reviewer/reviewer-shell';
import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { isReviewerPageAuthorized } from '@/lib/server/reviewer-page-auth';

export const metadata: Metadata = {
  title: 'Question bank | NewJaisa',
  robots: { index: false, follow: false },
};

function QuestionsFallback() {
  return (
    <div
      aria-busy="true"
      aria-live="polite"
      className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white"
    />
  );
}

async function QuestionsContent() {
  await connection();

  if (!(await isReviewerPageAuthorized())) {
    redirect('/reviewer/login');
  }

  const questions = createQuestionRepository(db).list();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Question bank
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Published questions are given to new candidates. Edits to a
            published or assigned question create a new version.
          </p>
        </div>
        <Link
          href="/reviewer/questions/new"
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
        >
          New question
        </Link>
      </div>

      <QuestionBankList initialQuestions={questions} />
    </div>
  );
}

export default function ReviewerQuestionsPage() {
  return (
    <ReviewerShell>
      <Suspense fallback={<QuestionsFallback />}>
        <QuestionsContent />
      </Suspense>
    </ReviewerShell>
  );
}
