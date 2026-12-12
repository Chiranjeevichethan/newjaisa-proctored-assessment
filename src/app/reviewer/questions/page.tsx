import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { ReviewerShell } from '@/components/reviewer/reviewer-shell';
import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import type { QuestionStatus } from '@/domain/questions';
import { formatUtcDateTime } from '@/lib/reviewer/format';
import { isReviewerPageAuthorized } from '@/lib/server/reviewer-page-auth';

export const metadata: Metadata = {
  title: 'Question bank | NewJaisa',
  robots: { index: false, follow: false },
};

const STATUS_STYLES: Record<QuestionStatus, string> = {
  draft: 'bg-slate-100 text-slate-600',
  published: 'bg-emerald-50 text-emerald-700',
  unpublished: 'bg-amber-50 text-amber-700',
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

      {questions.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-800">
            No questions yet
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Create the first question and publish it before starting a
            candidate.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Question</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Difficulty</th>
                <th className="px-4 py-3 font-medium">Version</th>
                <th className="px-4 py-3 font-medium">Assigned</th>
                <th className="px-4 py-3 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {questions.map((question) => (
                <tr key={question.id}>
                  <td className="px-4 py-3">
                    <Link
                      href={`/reviewer/questions/${question.id}`}
                      className="font-medium text-indigo-700 underline-offset-4 hover:underline"
                    >
                      {question.title}
                    </Link>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {question.languages.length} language
                      {question.languages.length === 1 ? '' : 's'} ·{' '}
                      {question.hiddenTestCount} hidden test
                      {question.hiddenTestCount === 1 ? '' : 's'}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[question.status]}`}
                    >
                      {question.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 capitalize text-slate-700">
                    {question.difficulty}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    v{question.versionNumber} of {question.versionCount}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {question.assignedSessionCount}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {formatUtcDateTime(question.updatedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
