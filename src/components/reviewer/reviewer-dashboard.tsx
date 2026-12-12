'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  formatIstCompact,
  formatIstDateTime,
  shortenSessionId,
} from '@/lib/reviewer/format';
import {
  computeRosterCounts,
  filterAndSortRoster,
} from '@/lib/reviewer/roster';
import type {
  ReviewerRosterEntry,
  RosterSort,
  RosterStatusFilter,
} from '@/lib/reviewer/types';
import { StatusBadge } from './status-badge';

interface ReviewerDashboardProps {
  readonly initialEntries: readonly ReviewerRosterEntry[];
  readonly initialServerTime: string;
}

const STATUS_FILTERS: ReadonlyArray<{
  readonly value: RosterStatusFilter;
  readonly label: string;
}> = [
  { value: 'all', label: 'All statuses' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'expired', label: 'Expired' },
];

const SORT_OPTIONS: ReadonlyArray<{
  readonly value: RosterSort;
  readonly label: string;
}> = [
  { value: 'submission_desc', label: 'Newest submission' },
  { value: 'submission_asc', label: 'Oldest submission' },
  { value: 'name_asc', label: 'Name A–Z' },
  { value: 'name_desc', label: 'Name Z–A' },
];

function ScoreCell({ score }: { readonly score: number | null }) {
  if (score === null) {
    return <span className="text-slate-400">—</span>;
  }

  return (
    <span className="font-medium tabular-nums text-slate-900">
      {score}
      <span className="text-xs text-slate-500">/100</span>
    </span>
  );
}

function FlagCount({ count }: { readonly count: number }) {
  if (count === 0) {
    return <span className="text-slate-400">0</span>;
  }

  return (
    <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700 ring-1 ring-inset ring-red-200">
      {count}
    </span>
  );
}

export function ReviewerDashboard({
  initialEntries,
  initialServerTime,
}: ReviewerDashboardProps) {
  const router = useRouter();
  const [entries, setEntries] = useState<ReviewerRosterEntry[]>([
    ...initialEntries,
  ]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<RosterStatusFilter>('all');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [sort, setSort] = useState<RosterSort>('submission_desc');
  const [lastUpdated, setLastUpdated] = useState(initialServerTime);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const counts = useMemo(() => computeRosterCounts(entries), [entries]);

  const visibleEntries = useMemo(
    () => filterAndSortRoster(entries, { query, status, flaggedOnly, sort }),
    [entries, query, status, flaggedOnly, sort]
  );

  const hasFilters =
    query.trim().length > 0 || status !== 'all' || flaggedOnly;

  async function refresh() {
    if (isRefreshing) {
      return;
    }

    setIsRefreshing(true);
    setRefreshError(null);

    try {
      const response = await fetch('/api/reviewer/sessions', {
        cache: 'no-store',
        credentials: 'same-origin',
      });

      if (response.status === 401) {
        router.replace('/reviewer/login');
        return;
      }

      if (!response.ok) {
        throw new Error('The sessions could not be refreshed.');
      }

      const body = (await response.json()) as {
        sessions: ReviewerRosterEntry[];
        serverTime: string;
      };

      setEntries(body.sessions);
      setLastUpdated(body.serverTime);
    } catch {
      setRefreshError('The sessions could not be refreshed. Try again.');
    } finally {
      setIsRefreshing(false);
    }
  }

  function clearFilters() {
    setQuery('');
    setStatus('all');
    setFlaggedOnly(false);
  }

  const metrics = [
    {
      label: 'Total candidates',
      value: counts.total,
      accent: 'text-slate-900',
    },
    {
      label: 'In progress',
      value: counts.inProgress,
      accent: 'text-amber-600',
    },
    {
      label: 'Submitted',
      value: counts.submitted,
      accent: 'text-emerald-600',
    },
    {
      label: 'Expired',
      value: counts.expired,
      accent: 'text-slate-600',
    },
    {
      label: 'Flagged',
      value: counts.flagged,
      accent: 'text-red-600',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Candidate assessments
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Every session comes from the assessment database. Signals are
            behavioural indicators, not proof of cheating.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <p className="hidden text-xs text-slate-500 sm:block">
            Updated {formatIstDateTime(lastUpdated)}
          </p>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={isRefreshing}
            data-testid="refresh-roster"
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {isRefreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {metric.label}
            </p>
            <p
              className={`mt-1 text-2xl font-semibold tabular-nums ${metric.accent}`}
            >
              {metric.value}
            </p>
          </div>
        ))}
      </div>

      {refreshError === null ? null : (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>{refreshError}</span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="text-left font-semibold underline underline-offset-4"
          >
            Retry
          </button>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-4 border-b border-slate-200 p-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="roster-search"
                className="block text-xs font-medium text-slate-600"
              >
                Search
              </label>
              <input
                id="roster-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name or email"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
              />
            </div>

            <div>
              <label
                htmlFor="roster-status"
                className="block text-xs font-medium text-slate-600"
              >
                Status
              </label>
              <select
                id="roster-status"
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as RosterStatusFilter)
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
              >
                {STATUS_FILTERS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="roster-sort"
                className="block text-xs font-medium text-slate-600"
              >
                Sort by
              </label>
              <select
                id="roster-sort"
                value={sort}
                onChange={(event) =>
                  setSort(event.target.value as RosterSort)
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={flaggedOnly}
                  onChange={(event) => setFlaggedOnly(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Flagged only
              </label>
            </div>
          </div>

          <p className="text-xs text-slate-500" aria-live="polite">
            Showing {visibleEntries.length} of {entries.length} sessions
          </p>
        </div>

        {entries.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <h2 className="text-base font-semibold text-slate-900">
              No assessment sessions yet
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-600">
              Sessions appear here when a candidate starts the assessment on
              the candidate site.
            </p>
          </div>
        ) : visibleEntries.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <h2 className="text-base font-semibold text-slate-900">
              No candidates match these filters
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-600">
              Change the search or status filters to see more sessions.
            </p>
            {hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Candidate
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Started / ends
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Submitted
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-center font-medium"
                    >
                      Tab switches
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-center font-medium"
                    >
                      Pastes
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-center font-medium"
                    >
                      Flags
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Score
                    </th>
                    <th scope="col" className="px-4 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleEntries.map((entry) => (
                    <tr
                      key={entry.sessionId}
                      className="hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-3">
                        <Link
                          href={`/reviewer/${entry.sessionId}`}
                          className="font-medium text-slate-900 underline-offset-4 hover:text-indigo-700 hover:underline"
                        >
                          {entry.candidateName}
                        </Link>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {entry.candidateEmail}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {shortenSessionId(entry.sessionId)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={entry.status} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        <p title={formatIstDateTime(entry.startedAt)}>
                          {formatIstCompact(entry.startedAt)}
                        </p>
                        <p
                          className="mt-0.5 text-slate-400"
                          title={formatIstDateTime(entry.expiresAt)}
                        >
                          {formatIstCompact(entry.expiresAt)}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        {entry.submittedAt === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span title={formatIstDateTime(entry.submittedAt)}>
                            {formatIstCompact(entry.submittedAt)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums text-slate-700">
                        {entry.tabSwitchCount}
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums text-slate-700">
                        {entry.pasteCount}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <FlagCount count={entry.flagCount} />
                      </td>
                      <td className="px-4 py-3">
                        <ScoreCell score={entry.score} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/reviewer/${entry.sessionId}`}
                          aria-label={`Review ${entry.candidateName}`}
                          className="text-xs font-semibold text-indigo-600 underline-offset-4 hover:underline"
                        >
                          Review
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-slate-100 md:hidden">
              {visibleEntries.map((entry) => (
                <li key={entry.sessionId} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link
                        href={`/reviewer/${entry.sessionId}`}
                        className="font-medium text-slate-900 underline-offset-4 hover:text-indigo-700 hover:underline"
                      >
                        {entry.candidateName}
                      </Link>
                      <p className="mt-0.5 break-all text-xs text-slate-500">
                        {entry.candidateEmail}
                      </p>
                    </div>
                    <StatusBadge status={entry.status} />
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <dt className="text-slate-500">Started</dt>
                      <dd className="mt-0.5 text-slate-700">
                        {formatIstCompact(entry.startedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Expires</dt>
                      <dd className="mt-0.5 text-slate-700">
                        {formatIstCompact(entry.expiresAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Submitted</dt>
                      <dd className="mt-0.5 text-slate-700">
                        {entry.submittedAt === null
                          ? '—'
                          : formatIstCompact(entry.submittedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Score</dt>
                      <dd className="mt-0.5 text-slate-700">
                        {entry.score === null ? '—' : `${entry.score}/100`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Tab switches</dt>
                      <dd className="mt-0.5 text-slate-700">
                        {entry.tabSwitchCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Pastes</dt>
                      <dd className="mt-0.5 text-slate-700">
                        {entry.pasteCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Flags</dt>
                      <dd className="mt-0.5 text-slate-700">
                        {entry.flagCount}
                      </dd>
                    </div>
                  </dl>

                  <Link
                    href={`/reviewer/${entry.sessionId}`}
                    aria-label={`Review ${entry.candidateName}`}
                    className="mt-3 inline-flex rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Review session
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
