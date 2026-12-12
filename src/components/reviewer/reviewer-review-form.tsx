'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { MAX_REVIEWER_NOTE_LENGTH } from '@/lib/reviewer/limits';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

interface ReviewerReviewFormProps {
  readonly sessionId: string;
  readonly initialScore: number | null;
  readonly initialNotes: string | null;
}

export function ReviewerReviewForm({
  sessionId,
  initialScore,
  initialNotes,
}: ReviewerReviewFormProps) {
  const router = useRouter();
  const [score, setScore] = useState(
    initialScore === null ? '' : String(initialScore)
  );
  const [notes, setNotes] = useState(initialNotes ?? '');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (saveState === 'saving') {
      return;
    }

    const parsedScore = Number(score);

    if (!Number.isInteger(parsedScore) || parsedScore < 0 || parsedScore > 100) {
      setSaveState('error');
      setMessage('Enter a whole number from 0 to 100.');
      return;
    }

    if (notes.length > MAX_REVIEWER_NOTE_LENGTH) {
      setSaveState('error');
      setMessage(
        `Notes must be ${MAX_REVIEWER_NOTE_LENGTH} characters or less.`
      );
      return;
    }

    setSaveState('saving');
    setMessage(null);

    try {
      const response = await fetch(
        `/api/reviewer/sessions/${encodeURIComponent(sessionId)}/review`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            score: parsedScore,
            notes: notes.trim().length === 0 ? null : notes.trim(),
          }),
          cache: 'no-store',
          credentials: 'same-origin',
        }
      );

      if (response.status === 401) {
        router.replace('/reviewer/login');
        return;
      }

      const body = (await response.json().catch(() => null)) as {
        score?: unknown;
        notes?: unknown;
        message?: unknown;
      } | null;

      if (!response.ok) {
        setSaveState('error');
        setMessage(
          typeof body?.message === 'string'
            ? body.message
            : 'The review was not saved. Try again.'
        );
        return;
      }

      if (typeof body?.score === 'number') {
        setScore(String(body.score));
      }

      setNotes(typeof body?.notes === 'string' ? body.notes : '');
      setSaveState('saved');
      setMessage('Review saved.');
    } catch {
      setSaveState('error');
      setMessage('Network problem. The review was not saved.');
    }
  }

  return (
    <section
      aria-labelledby="review-form-heading"
      className="rounded-2xl border border-slate-200 bg-white"
    >
      <div className="border-b border-slate-200 p-6">
        <h2
          id="review-form-heading"
          className="text-base font-semibold text-slate-900"
        >
          Reviewer score
        </h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          The score and notes belong to the review. The candidate submission is
          never changed.
        </p>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="space-y-5 p-6"
      >
        <div>
          <label
            htmlFor="review-score"
            className="block text-sm font-medium text-slate-700"
          >
            Score (0 to 100)
          </label>
          <input
            id="review-score"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            step={1}
            required
            value={score}
            onChange={(event) => {
              setScore(event.target.value);
              setSaveState('idle');
            }}
            data-testid="review-score"
            className="mt-1 block w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="review-notes"
              className="block text-sm font-medium text-slate-700"
            >
              Reviewer notes
            </label>
            <span className="text-[11px] tabular-nums text-slate-400">
              {notes.length}/{MAX_REVIEWER_NOTE_LENGTH}
            </span>
          </div>
          <textarea
            id="review-notes"
            rows={6}
            maxLength={MAX_REVIEWER_NOTE_LENGTH}
            value={notes}
            onChange={(event) => {
              setNotes(event.target.value);
              setSaveState('idle');
            }}
            placeholder="Code quality, test approach, communication…"
            data-testid="review-notes"
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
          />
        </div>

        {message === null ? null : (
          <p
            role={saveState === 'error' ? 'alert' : 'status'}
            data-testid="review-status"
            className={`rounded-lg border px-3 py-2 text-sm ${
              saveState === 'error'
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }`}
          >
            {message}
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <p className="text-xs leading-5 text-slate-500">
            You can update the review at any time.
          </p>
          <button
            type="submit"
            disabled={saveState === 'saving'}
            data-testid="review-save"
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:bg-indigo-300"
          >
            {saveState === 'saving' ? 'Saving…' : 'Save review'}
          </button>
        </div>
      </form>
    </section>
  );
}
