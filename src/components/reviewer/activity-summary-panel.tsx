import { formatDuration } from '@/lib/reviewer/format';
import type { ActivityWarning } from '@/lib/reviewer/types';

export interface ActivitySummaryCounts {
  /** Genuine departures, not raw blur events. */
  readonly departures: number;
  readonly blurCount: number;
  readonly focusCount: number;
  readonly pasteCount: number;
  readonly totalPastedLength: number;
  readonly snapshotCount: number;
  readonly eventCount: number;
  readonly totalBlurredMs: number;
}

export function ActivitySummaryPanel({
  summary,
  warnings,
  flagCount,
}: {
  readonly summary: ActivitySummaryCounts;
  readonly warnings: readonly ActivityWarning[];
  readonly flagCount: number;
}) {
  const facts = [
    { label: 'Tab departures', value: summary.departures },
    { label: 'Tab returns', value: summary.focusCount },
    { label: 'Paste events', value: summary.pasteCount },
    { label: 'Pasted characters', value: summary.totalPastedLength },
    { label: 'Snapshots', value: summary.snapshotCount },
    { label: 'Events recorded', value: summary.eventCount },
  ];

  return (
    <section
      aria-labelledby="activity-signals-heading"
      className="rounded-2xl border border-slate-200 bg-white"
    >
      <div className="border-b border-slate-200 p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="activity-signals-heading"
              className="text-base font-semibold text-slate-900"
            >
              Activity signals
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Counts are observed telemetry. Signals are possible indicators,
              not proof of cheating.
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
              flagCount > 0
                ? 'bg-red-50 text-red-700 ring-red-200'
                : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
            }`}
          >
            {flagCount} {flagCount === 1 ? 'flag' : 'flags'}
          </span>
        </div>

        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Observed activity
          </h3>
          <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {facts.map((fact) => (
              <div
                key={fact.label}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  {fact.label}
                </dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-slate-500">
            Time away from the tab:{' '}
            <span className="font-mono text-slate-700">
              {formatDuration(summary.totalBlurredMs / 1000)}
            </span>{' '}
            (paired blur and focus events only). Raw blur events recorded:{' '}
            {summary.blurCount}. Repeated blurs while away are not new
            departures.
          </p>
        </div>
      </div>

      <div className="p-6">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Possible signals
        </h3>

        {warnings.length === 0 ? (
          <p className="mt-2 text-sm leading-6 text-slate-600">
            No warning signals were found in the stored events.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {warnings.map((warning) => (
              <li
                key={warning.code}
                className={`rounded-lg border px-3 py-2.5 ${
                  warning.severity === 'warning'
                    ? 'border-amber-200 bg-amber-50'
                    : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900">
                    {warning.label}
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      warning.severity === 'warning'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {warning.severity === 'warning' ? 'Flag' : 'Notice'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  {warning.detail}
                </p>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-4 text-xs leading-5 text-slate-500">
          Browser telemetry cannot prove misconduct and cannot detect a second
          physical device. Use these signals together with the submitted code
          and the candidate conversation.
        </p>
      </div>
    </section>
  );
}
