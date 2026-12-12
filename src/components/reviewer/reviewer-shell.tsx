import Link from 'next/link';
import type { ReactNode } from 'react';
import { SignOutButton } from './sign-out-button';

export function ReviewerShell({
  children,
}: {
  readonly children: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white"
            >
              NJ
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">NewJaisa</p>
              <p className="text-xs text-slate-500">
                Assessment review dashboard
              </p>
            </div>
          </div>
          <nav
            aria-label="Reviewer"
            className="flex items-center gap-4 text-sm"
          >
            <Link
              href="/reviewer"
              className="font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
            >
              Dashboard
            </Link>
            <Link
              href="/reviewer/questions"
              className="font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
            >
              Questions
            </Link>
            <Link
              href="/reviewer/settings"
              className="font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
            >
              Policy
            </Link>
            <SignOutButton />
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>
    </div>
  );
}
