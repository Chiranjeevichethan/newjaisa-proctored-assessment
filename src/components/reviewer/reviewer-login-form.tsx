'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

export function ReviewerLoginForm() {
  const router = useRouter();
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting || secret.length === 0) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const response = await fetch('/api/reviewer/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret }),
        cache: 'no-store',
        credentials: 'same-origin',
      });

      if (response.ok) {
        setSecret('');
        router.replace('/reviewer');
        router.refresh();
        return;
      }

      const body = (await response.json().catch(() => null)) as {
        message?: unknown;
      } | null;

      setError(
        typeof body?.message === 'string'
          ? body.message
          : 'Sign-in failed. Try again.'
      );
      setIsSubmitting(false);
    } catch {
      setError('Network problem. Check your connection and try again.');
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
      <div>
        <label
          htmlFor="reviewer-secret"
          className="block text-sm font-medium text-slate-700"
        >
          Reviewer secret
        </label>
        <input
          id="reviewer-secret"
          name="secret"
          type="password"
          required
          autoFocus
          autoComplete="current-password"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
        />
        <p className="mt-2 text-xs leading-5 text-slate-500">
          The secret comes from the server variable{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-700">
            REVIEWER_ACCESS_SECRET
          </code>
          . It is never stored in the browser.
        </p>
      </div>

      {error === null ? null : (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={isSubmitting || secret.length === 0}
        className="inline-flex w-full items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:bg-indigo-300"
      >
        {isSubmitting ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
