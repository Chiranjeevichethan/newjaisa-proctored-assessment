'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { PROGRAMMING_LANGUAGES } from '@/domain/constants';
import {
  QUESTION_DIFFICULTIES,
  type QuestionDifficulty,
  type QuestionStatus,
  type QuestionSummary,
} from '@/domain/questions';
import type { SubmissionLanguage } from '@/domain/types';
import { LANGUAGE_CONFIGS } from '@/lib/assessment/languages';
import { formatIstDateTime } from '@/lib/reviewer/format';

interface QuestionBankListProps {
  readonly initialQuestions: readonly QuestionSummary[];
}

const STATUS_STYLES: Record<QuestionStatus, string> = {
  draft: 'bg-slate-100 text-slate-600',
  published: 'bg-emerald-50 text-emerald-700',
  unpublished: 'bg-amber-50 text-amber-700',
};

export function QuestionBankList({
  initialQuestions,
}: QuestionBankListProps) {
  const [questions, setQuestions] = useState<QuestionSummary[]>([
    ...initialQuestions,
  ]);
  const [query, setQuery] = useState('');
  const [languageFilter, setLanguageFilter] = useState<
    'all' | SubmissionLanguage
  >('all');
  const [difficultyFilter, setDifficultyFilter] = useState<
    'all' | QuestionDifficulty
  >('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const visibleQuestions = useMemo(() => {
    const trimmedQuery = query.trim().toLowerCase();

    return questions.filter((q) => {
      if (
        languageFilter !== 'all' &&
        !q.languages.includes(languageFilter)
      ) {
        return false;
      }

      if (difficultyFilter !== 'all' && q.difficulty !== difficultyFilter) {
        return false;
      }

      if (trimmedQuery.length > 0) {
        const matchesTitle = q.title.toLowerCase().includes(trimmedQuery);
        const matchesTopic = (q.topic ?? '').toLowerCase().includes(trimmedQuery);
        if (!matchesTitle && !matchesTopic) {
          return false;
        }
      }

      return true;
    });
  }, [questions, query, languageFilter, difficultyFilter]);

  async function refreshList() {
    const response = await fetch('/api/reviewer/questions', {
      cache: 'no-store',
      credentials: 'same-origin',
    });

    if (response.ok) {
      const body = (await response.json()) as {
        questions: QuestionSummary[];
      };
      setQuestions(body.questions);
    }
  }

  async function handleAssign(questionId: string) {
    if (busyId !== null) {
      return;
    }

    setBusyId(questionId);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/api/reviewer/questions/${encodeURIComponent(questionId)}/assign`,
        {
          method: 'POST',
          credentials: 'same-origin',
        }
      );

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          message?: string;
        } | null;
        setErrorMessage(body?.message ?? 'Could not assign question.');
        return;
      }

      await refreshList();
      setStatusMessage(
        'Question published and assigned as the active assessment question.'
      );
    } catch {
      setErrorMessage('Network error while assigning question.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(questionId: string) {
    if (busyId !== null) {
      return;
    }

    setBusyId(questionId);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/api/reviewer/questions/${encodeURIComponent(questionId)}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
        }
      );

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          message?: string;
        } | null;
        setErrorMessage(body?.message ?? 'Could not delete question.');
        return;
      }

      setQuestions((current) => current.filter((q) => q.id !== questionId));
      setStatusMessage('Question deleted.');
    } catch {
      setErrorMessage('Network error while deleting question.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="grid flex-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="question-filter-search"
              className="block text-xs font-medium text-slate-600"
            >
              Search
            </label>
            <input
              id="question-filter-search"
              type="search"
              data-testid="question-filter-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Title or topic"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
            />
          </div>

          <div>
            <label
              htmlFor="question-filter-language"
              className="block text-xs font-medium text-slate-600"
            >
              Language
            </label>
            <select
              id="question-filter-language"
              data-testid="question-filter-language"
              value={languageFilter}
              onChange={(event) =>
                setLanguageFilter(
                  event.target.value as 'all' | SubmissionLanguage
                )
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
            >
              <option value="all">All languages</option>
              {PROGRAMMING_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {LANGUAGE_CONFIGS[lang].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="question-filter-difficulty"
              className="block text-xs font-medium text-slate-600"
            >
              Difficulty
            </label>
            <select
              id="question-filter-difficulty"
              data-testid="question-filter-difficulty"
              value={difficultyFilter}
              onChange={(event) =>
                setDifficultyFilter(
                  event.target.value as 'all' | QuestionDifficulty
                )
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
            >
              <option value="all">All difficulties</option>
              {QUESTION_DIFFICULTIES.map((diff) => (
                <option key={diff} value={diff}>
                  {diff.charAt(0).toUpperCase() + diff.slice(1)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Showing {visibleQuestions.length} of {questions.length}
        </p>
      </div>

      {statusMessage ? (
        <p
          role="status"
          data-testid="question-bank-status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800"
        >
          {statusMessage}
        </p>
      ) : null}

      {errorMessage ? (
        <p
          role="alert"
          data-testid="question-bank-error"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700"
        >
          {errorMessage}
        </p>
      ) : null}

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
      ) : visibleQuestions.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-800">
            No questions match your filters
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Question</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Difficulty</th>
                <th className="px-4 py-3 font-medium">Test cases</th>
                <th className="px-4 py-3 font-medium">Version</th>
                <th className="px-4 py-3 font-medium">Assigned</th>
                <th className="px-4 py-3 font-medium">Updated</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleQuestions.map((question) => (
                <tr key={question.id} data-testid={`question-row-${question.id}`}>
                  <td className="px-4 py-3">
                    <Link
                      href={`/reviewer/questions/${question.id}`}
                      className="font-medium text-indigo-700 underline-offset-4 hover:underline"
                    >
                      {question.title}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      {question.topic ? (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                          {question.topic}
                        </span>
                      ) : null}
                      <span>
                        {question.languages
                          .map((l) => LANGUAGE_CONFIGS[l]?.label ?? l)
                          .join(', ')}
                      </span>
                    </div>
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
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <span className="font-medium text-slate-800">
                      {question.exampleCount}
                    </span>{' '}
                    public ·{' '}
                    <span className="font-medium text-slate-800">
                      {question.hiddenTestCount}
                    </span>{' '}
                    hidden
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    v{question.versionNumber} of {question.versionCount}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {question.assignedSessionCount}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {formatIstDateTime(question.updatedAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => void handleAssign(question.id)}
                        data-testid={`assign-question-${question.id}`}
                        className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                      >
                        {question.status === 'published'
                          ? 'Set active'
                          : 'Publish & assign'}
                      </button>
                      <button
                        type="button"
                        disabled={
                          busyId !== null || question.assignedSessionCount > 0
                        }
                        title={
                          question.assignedSessionCount > 0
                            ? 'Assigned to existing candidate sessions'
                            : 'Delete question'
                        }
                        onClick={() => void handleDelete(question.id)}
                        data-testid={`delete-question-${question.id}`}
                        className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Delete
                      </button>
                    </div>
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
