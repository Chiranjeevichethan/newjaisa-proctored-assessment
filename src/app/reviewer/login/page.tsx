import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { ReviewerLoginForm } from '@/components/reviewer/reviewer-login-form';
import {
  isReviewerAuthConfigured,
  isReviewerCookieAuthorized,
  REVIEWER_SESSION_COOKIE,
} from '@/lib/server/reviewer-auth';

export const metadata: Metadata = {
  title: 'Reviewer sign in | NewJaisa',
  robots: { index: false, follow: false },
};

function LoginFallback() {
  return (
    <div
      aria-busy="true"
      className="mx-auto mt-16 h-80 w-full max-w-md animate-pulse rounded-2xl border border-slate-200 bg-white"
    />
  );
}

async function LoginContent() {
  await connection();

  const cookieStore = await cookies();

  if (
    isReviewerCookieAuthorized(
      cookieStore.get(REVIEWER_SESSION_COOKIE)?.value
    )
  ) {
    redirect('/reviewer');
  }

  const configured = isReviewerAuthConfigured();

  return (
    <div className="mx-auto mt-12 w-full max-w-md">
      <div className="mb-6 flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white"
        >
          NJ
        </span>
        <div>
          <p className="text-sm font-semibold text-slate-900">NewJaisa</p>
          <p className="text-xs text-slate-500">Proctored Assessment</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          Reviewer sign in
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          This area shows candidate sessions, proctoring activity and review
          scores. Reviewer access only.
        </p>

        {configured ? (
          <div className="mt-6">
            <ReviewerLoginForm />
          </div>
        ) : (
          <div
            role="alert"
            className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm leading-6 text-amber-800"
          >
            Reviewer access is not configured on this server. Set the{' '}
            <code className="font-mono text-xs">REVIEWER_ACCESS_SECRET</code>{' '}
            environment variable, then restart the app.
          </div>
        )}
      </div>

      <p className="mt-6 text-center text-xs text-slate-500">
        <Link
          href="/"
          className="underline-offset-4 hover:text-slate-700 hover:underline"
        >
          Back to the candidate site
        </Link>
      </p>
    </div>
  );
}

export default function ReviewerLoginPage() {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-slate-50 px-4 py-10">
      <Suspense fallback={<LoginFallback />}>
        <LoginContent />
      </Suspense>
    </div>
  );
}
