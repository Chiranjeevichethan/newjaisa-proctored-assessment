'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PROGRAMMING_LANGUAGES } from '@/domain/constants';
import type { QuestionDifficulty, QuestionStatus } from '@/domain/questions';
import { LANGUAGE_CONFIGS } from '@/lib/assessment/languages';
import {
  MAX_HIDDEN_TEST_CASES,
  MAX_EXAMPLES,
} from '@/lib/questions/validation';
import type { ReviewerQuestionDetail } from '@/db/repositories/question-repository';

interface ExampleField {
  readonly input: string;
  readonly output: string;
}

interface TestCaseField {
  readonly input: string;
  readonly expectedOutput: string;
}

interface QuestionEditorProps {
  readonly initial: ReviewerQuestionDetail | null;
}

const LANGUAGE_LABELS = Object.fromEntries(
  PROGRAMMING_LANGUAGES.map((language) => [
    language,
    LANGUAGE_CONFIGS[language].label,
  ])
) as Record<(typeof PROGRAMMING_LANGUAGES)[number], string>;

const STATUS_LABELS: Record<QuestionStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  unpublished: 'Unpublished',
};

export function QuestionEditor({ initial }: QuestionEditorProps) {
  const router = useRouter();
  const version = initial?.currentVersion ?? null;

  const [title, setTitle] = useState(version?.title ?? '');
  const [description, setDescription] = useState(version?.description ?? '');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>(
    version?.difficulty ?? 'medium'
  );
  const [topic, setTopic] = useState(version?.topic ?? '');
  const [inputFormat, setInputFormat] = useState(version?.inputFormat ?? '');
  const [outputFormat, setOutputFormat] = useState(version?.outputFormat ?? '');
  const [sqlSchema, setSqlSchema] = useState(version?.sqlSchema ?? '');
  const [sqlSampleData, setSqlSampleData] = useState(
    version?.sqlSampleData ?? ''
  );
  const [constraints, setConstraints] = useState(
    version?.constraints.join('\n') ?? ''
  );
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(
    Math.round((version?.timeLimitSeconds ?? 900) / 60)
  );
  const [languages, setLanguages] = useState<string[]>(
    version === null ? [...PROGRAMMING_LANGUAGES] : [...version.languages]
  );
  const [starterCode, setStarterCode] = useState<Record<string, string>>(
    version === null ? {} : { ...version.starterCode }
  );
  const [examples, setExamples] = useState<ExampleField[]>(
    version === null || version.examples.length === 0
      ? [{ input: '', output: '' }]
      : version.examples.map((example) => ({ ...example }))
  );
  const [testCases, setTestCases] = useState<TestCaseField[]>(
    version === null || version.hiddenTestCases.length === 0
      ? [{ input: '', expectedOutput: '' }]
      : version.hiddenTestCases.map((testCase) => ({
          input: testCase.input,
          expectedOutput: testCase.expectedOutput,
        }))
  );

  const [questionId, setQuestionId] = useState(initial?.summary.id ?? null);
  const [status, setStatus] = useState<QuestionStatus>(
    initial?.summary.status ?? 'draft'
  );
  const [savedVersionNumber, setSavedVersionNumber] = useState(
    initial?.summary.versionNumber ?? null
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const constraintList = useMemo(
    () =>
      constraints
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    [constraints]
  );

  function toggleLanguage(language: string): void {
    setLanguages((current) =>
      current.includes(language)
        ? current.filter((entry) => entry !== language)
        : [...current, language]
    );
  }

  function updateExample(
    index: number,
    field: keyof ExampleField,
    value: string
  ): void {
    setExamples((current) =>
      current.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, [field]: value } : entry
      )
    );
  }

  function updateTestCase(
    index: number,
    field: keyof TestCaseField,
    value: string
  ): void {
    setTestCases((current) =>
      current.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, [field]: value } : entry
      )
    );
  }

  function buildPayload() {
    const filteredStarterCode = Object.fromEntries(
      Object.entries(starterCode).filter(([, value]) => value.trim().length > 0)
    );

    return {
      title: title.trim(),
      description: description.trim(),
      difficulty,
      topic: topic.trim(),
      inputFormat: inputFormat.trim(),
      outputFormat: outputFormat.trim(),
      sqlSchema: sqlSchema.trim(),
      sqlSampleData: sqlSampleData.trim(),
      constraints: constraintList,
      timeLimitSeconds: Math.round(timeLimitMinutes * 60),
      languages,
      starterCode: filteredStarterCode,
      examples: examples.map((example) => ({
        input: example.input,
        output: example.output,
      })),
      hiddenTestCases: testCases.map((testCase) => ({
        input: testCase.input,
        expectedOutput: testCase.expectedOutput,
      })),
    };
  }

  async function handleSave(): Promise<void> {
    if (isSaving) {
      return;
    }

    setIsSaving(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch(
        questionId === null
          ? '/api/reviewer/questions'
          : `/api/reviewer/questions/${questionId}`,
        {
          method: questionId === null ? 'POST' : 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildPayload()),
        }
      );
      const body = (await response.json()) as {
        error?: string;
        message?: string;
        issues?: Array<{ path: string; message: string }>;
        summary?: {
          id: string;
          status: QuestionStatus;
          versionNumber: number;
        };
      };

      if (!response.ok || body.summary === undefined) {
        setError(
          body.issues !== undefined && body.issues.length > 0
            ? body.issues
                .map((issue) => `${issue.path}: ${issue.message}`)
                .join(' · ')
            : (body.message ?? 'The question could not be saved.')
        );
        return;
      }

      const previousVersion = savedVersionNumber;

      if (questionId === null) {
        setQuestionId(body.summary.id);
        router.replace(`/reviewer/questions/${body.summary.id}`);
      }

      setStatus(body.summary.status);
      setSavedVersionNumber(body.summary.versionNumber);
      setMessage(
        previousVersion !== null &&
          body.summary.versionNumber > previousVersion
          ? `A new version (v${body.summary.versionNumber}) was created. The old version stays assigned to existing sessions.`
          : 'Question saved.'
      );
    } catch {
      setError('Network problem. The question was not saved.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handlePublish(): Promise<void> {
    if (questionId === null || isPublishing) {
      return;
    }

    const nextPublished = status !== 'published';

    setIsPublishing(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch(
        `/api/reviewer/questions/${questionId}/publish`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ published: nextPublished }),
        }
      );
      const body = (await response.json()) as {
        message?: string;
        summary?: { status: QuestionStatus };
      };

      if (!response.ok || body.summary === undefined) {
        setError(body.message ?? 'The status could not be changed.');
        return;
      }

      setStatus(body.summary.status);
      setMessage(
        nextPublished
          ? 'Question published. New candidates receive this version.'
          : 'Question unpublished. Existing sessions keep their version.'
      );
    } catch {
      setError('Network problem. The status was not changed.');
    } finally {
      setIsPublishing(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (questionId === null || isDeleting) {
      return;
    }

    setIsDeleting(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch(`/api/reviewer/questions/${questionId}`, {
        method: 'DELETE',
      });
      const body = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;

      if (!response.ok) {
        setError(body?.message ?? 'The question could not be deleted.');
        setConfirmDelete(false);
        return;
      }

      router.push('/reviewer/questions');
      router.refresh();
    } catch {
      setError('Network problem. The question was not deleted.');
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            {questionId === null ? 'New question' : 'Edit question'}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span
              data-testid="question-status"
              className={`rounded-full px-2.5 py-0.5 font-medium ${
                status === 'published'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {STATUS_LABELS[status]}
            </span>
            {savedVersionNumber === null ? null : (
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-medium text-indigo-700">
                Version {savedVersionNumber}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowPreview((current) => !current)}
            data-testid="preview-question"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {showPreview ? 'Hide preview' : 'Preview'}
          </button>
          {questionId === null ? null : (
            <button
              type="button"
              onClick={() => void handlePublish()}
              disabled={isPublishing}
              data-testid="publish-question"
              className="rounded-lg border border-indigo-300 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
            >
              {isPublishing
                ? 'Saving…'
                : status === 'published'
                  ? 'Unpublish'
                  : 'Publish & Assign'}
            </button>
          )}
          {questionId === null ? null : confirmDelete ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={isDeleting}
                data-testid="confirm-delete-question"
                className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-60"
              >
                {isDeleting ? 'Deleting…' : 'Confirm delete'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              data-testid="delete-question"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
            >
              Delete
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            data-testid="save-question"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:bg-indigo-300"
          >
            {isSaving ? 'Saving…' : 'Save question'}
          </button>
        </div>
      </div>

      {message === null ? null : (
        <p
          data-testid="question-message"
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {message}
        </p>
      )}

      {error === null ? null : (
        <p
          data-testid="question-error"
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <div className="space-y-6">
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
            <div>
              <label htmlFor="question-title" className="text-sm font-medium text-slate-700">
                Title
              </label>
              <input
                id="question-title"
                data-testid="question-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </div>

            <div>
              <label
                htmlFor="question-description"
                className="text-sm font-medium text-slate-700"
              >
                Description
              </label>
              <textarea
                id="question-description"
                data-testid="question-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={5}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="question-topic"
                  className="text-sm font-medium text-slate-700"
                >
                  Topic
                </label>
                <input
                  id="question-topic"
                  data-testid="question-topic"
                  placeholder="e.g. Arrays, SQL Joins"
                  value={topic}
                  onChange={(event) => setTopic(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400"
                />
              </div>
              <div>
                <label
                  htmlFor="question-difficulty"
                  className="text-sm font-medium text-slate-700"
                >
                  Difficulty
                </label>
                <select
                  id="question-difficulty"
                  data-testid="question-difficulty"
                  value={difficulty}
                  onChange={(event) =>
                    setDifficulty(event.target.value as QuestionDifficulty)
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="question-time-limit"
                  className="text-sm font-medium text-slate-700"
                >
                  Time limit (minutes)
                </label>
                <input
                  id="question-time-limit"
                  data-testid="question-time-limit"
                  type="number"
                  min={1}
                  max={120}
                  value={timeLimitMinutes}
                  onChange={(event) =>
                    setTimeLimitMinutes(Number(event.target.value))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="question-input-format"
                  className="text-sm font-medium text-slate-700"
                >
                  Input format (optional)
                </label>
                <textarea
                  id="question-input-format"
                  data-testid="question-input-format"
                  placeholder="Describe input structure or stdin format"
                  value={inputFormat}
                  onChange={(event) => setInputFormat(event.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400"
                />
              </div>
              <div>
                <label
                  htmlFor="question-output-format"
                  className="text-sm font-medium text-slate-700"
                >
                  Output format (optional)
                </label>
                <textarea
                  id="question-output-format"
                  data-testid="question-output-format"
                  placeholder="Describe expected output or result columns"
                  value={outputFormat}
                  onChange={(event) => setOutputFormat(event.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="question-constraints"
                className="text-sm font-medium text-slate-700"
              >
                Constraints (one per line)
              </label>
              <textarea
                id="question-constraints"
                data-testid="question-constraints"
                value={constraints}
                onChange={(event) => setConstraints(event.target.value)}
                rows={4}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400"
              />
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Languages</h2>
            <div className="flex flex-wrap gap-4">
              {PROGRAMMING_LANGUAGES.map((language) => (
                <label
                  key={language}
                  className="flex items-center gap-2 text-sm text-slate-700"
                >
                  <input
                    type="checkbox"
                    data-testid={`question-language-${language}`}
                    checked={languages.includes(language)}
                    onChange={() => toggleLanguage(language)}
                  />
                  {LANGUAGE_LABELS[language]}
                </label>
              ))}
            </div>

            <details className="pt-2">
              <summary className="cursor-pointer text-sm font-medium text-slate-700">
                Starter code (optional)
              </summary>
              <div className="mt-3 space-y-3">
                {languages.map((language) => (
                  <div key={language}>
                    <label
                      htmlFor={`starter-${language}`}
                      className="text-xs font-medium text-slate-600"
                    >
                      {LANGUAGE_LABELS[language as keyof typeof LANGUAGE_LABELS]}
                    </label>
                    <textarea
                      id={`starter-${language}`}
                      value={starterCode[language] ?? ''}
                      onChange={(event) =>
                        setStarterCode((current) => ({
                          ...current,
                          [language]: event.target.value,
                        }))
                      }
                      rows={4}
                      spellCheck={false}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:ring-2 focus:ring-indigo-400"
                    />
                  </div>
                ))}
              </div>
            </details>
          </section>

          {languages.includes('sql') ? (
            <section
              data-testid="sql-question-settings"
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6"
            >
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  SQL Schema &amp; Sample Dataset
                </h2>
                <p className="text-xs text-slate-500">
                  Candidates see this schema and sample dataset. Queries run
                  against an isolated in-memory SQLite database. For SQL test
                  cases below, put optional per-test seed INSERT statements in
                  Input and JSON rows (or pipe-separated table) in Expected
                  output.
                </p>
              </div>
              <div>
                <label
                  htmlFor="sql-schema"
                  className="text-sm font-medium text-slate-700"
                >
                  Table definitions (DDL)
                </label>
                <textarea
                  id="sql-schema"
                  data-testid="sql-schema"
                  placeholder="CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT, department TEXT, salary INTEGER);"
                  value={sqlSchema}
                  onChange={(event) => setSqlSchema(event.target.value)}
                  rows={4}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:ring-2 focus:ring-indigo-400"
                />
              </div>
              <div>
                <label
                  htmlFor="sql-sample-data"
                  className="text-sm font-medium text-slate-700"
                >
                  Sample dataset (INSERT statements)
                </label>
                <textarea
                  id="sql-sample-data"
                  data-testid="sql-sample-data"
                  placeholder="INSERT INTO employees VALUES (1, 'Asha', 'Engineering', 90000);"
                  value={sqlSampleData}
                  onChange={(event) => setSqlSampleData(event.target.value)}
                  rows={4}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:ring-2 focus:ring-indigo-400"
                />
              </div>
            </section>
          ) : null}

          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Public / sample test cases ({examples.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Visible to candidates alongside the problem statement.
                </p>
              </div>
              <button
                type="button"
                data-testid="add-example"
                onClick={() =>
                  setExamples((current) =>
                    current.length >= MAX_EXAMPLES
                      ? current
                      : [...current, { input: '', output: '' }]
                  )
                }
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Add example
              </button>
            </div>
            {examples.map((example, index) => (
              <div key={index} className="space-y-2 rounded-lg bg-slate-50 p-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <textarea
                    data-testid={`example-input-${index}`}
                    aria-label={`Example ${index + 1} input`}
                    placeholder="Input"
                    value={example.input}
                    onChange={(event) =>
                      updateExample(index, 'input', event.target.value)
                    }
                    rows={3}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                  <textarea
                    data-testid={`example-output-${index}`}
                    aria-label={`Example ${index + 1} output`}
                    placeholder="Expected output"
                    value={example.output}
                    onChange={(event) =>
                      updateExample(index, 'output', event.target.value)
                    }
                    rows={3}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                {examples.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExamples((current) =>
                        current.filter((_, entryIndex) => entryIndex !== index)
                      )
                    }
                    className="text-xs font-medium text-red-600 hover:underline"
                  >
                    Remove example
                  </button>
                ) : null}
              </div>
            ))}
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Hidden test cases ({testCases.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Reviewers see results only. Candidates never receive the input
                  or the expected output.
                </p>
              </div>
              <button
                type="button"
                data-testid="add-hidden-test"
                onClick={() =>
                  setTestCases((current) =>
                    current.length >= MAX_HIDDEN_TEST_CASES
                      ? current
                      : [...current, { input: '', expectedOutput: '' }]
                  )
                }
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Add test
              </button>
            </div>
            {testCases.map((testCase, index) => (
              <div key={index} className="space-y-2 rounded-lg bg-slate-50 p-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <textarea
                    data-testid={`hidden-input-${index}`}
                    aria-label={`Hidden test ${index + 1} input`}
                    placeholder="Input"
                    value={testCase.input}
                    onChange={(event) =>
                      updateTestCase(index, 'input', event.target.value)
                    }
                    rows={3}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                  <textarea
                    data-testid={`hidden-expected-${index}`}
                    aria-label={`Hidden test ${index + 1} expected output`}
                    placeholder="Expected output"
                    value={testCase.expectedOutput}
                    onChange={(event) =>
                      updateTestCase(index, 'expectedOutput', event.target.value)
                    }
                    rows={3}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                {testCases.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setTestCases((current) =>
                        current.filter((_, entryIndex) => entryIndex !== index)
                      )
                    }
                    className="text-xs font-medium text-red-600 hover:underline"
                  >
                    Remove test
                  </button>
                ) : null}
              </div>
            ))}
          </section>
        </div>

        <aside className="space-y-4">
          {showPreview ? (
            <section
              data-testid="question-preview"
              className="rounded-2xl border border-slate-200 bg-white p-6"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                Candidate preview
              </p>
              <h2 className="mt-2 text-xl font-semibold text-slate-900">
                {title.trim().length === 0 ? 'Untitled question' : title}
              </h2>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                {description.trim().length === 0
                  ? 'The description appears here.'
                  : description}
              </p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium capitalize text-slate-600">
                  {difficulty}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
                  {timeLimitMinutes} minute limit
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
                  {languages.length} language{languages.length === 1 ? '' : 's'}
                </span>
              </div>
              {constraintList.length === 0 ? null : (
                <ul className="mt-4 space-y-1.5 text-sm text-slate-600">
                  {constraintList.map((constraint) => (
                    <li key={constraint}>• {constraint}</li>
                  ))}
                </ul>
              )}
              {examples.map((example, index) =>
                example.input.trim().length === 0 &&
                example.output.trim().length === 0 ? null : (
                  <div key={index} className="mt-4 space-y-2">
                    <p className="text-xs font-medium text-slate-500">
                      Example {index + 1}
                    </p>
                    <pre className="overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100">
                      {example.input}
                    </pre>
                    <pre className="overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100">
                      {example.output}
                    </pre>
                  </div>
                )
              )}
            </section>
          ) : (
            <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
              Use Preview to see the candidate question. Hidden tests never
              appear in the preview.
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
