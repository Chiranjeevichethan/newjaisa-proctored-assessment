import type { ActivityTimelineEntry } from '@/lib/reviewer/types';
import {
  formatIstTime,
  formatOffsetSeconds,
} from '@/lib/reviewer/format';

const KIND_STYLES: Record<
  ActivityTimelineEntry['kind'],
  { readonly dot: string; readonly label: string }
> = {
  tab_blur: { dot: 'bg-amber-400', label: 'Tab left' },
  tab_focus: { dot: 'bg-emerald-400', label: 'Tab focus' },
  paste: { dot: 'bg-orange-400', label: 'Paste' },
  snapshot: { dot: 'bg-slate-300', label: 'Snapshot' },
  submission: { dot: 'bg-indigo-500', label: 'Submission' },
  fullscreen_exit: { dot: 'bg-amber-500', label: 'Fullscreen exit' },
  fullscreen_enter: { dot: 'bg-emerald-500', label: 'Fullscreen' },
  screen_share_interrupted: { dot: 'bg-red-500', label: 'Screen stopped' },
  screen_share_restored: { dot: 'bg-emerald-500', label: 'Screen restored' },
  camera_interrupted: { dot: 'bg-red-500', label: 'Camera stopped' },
  camera_restored: { dot: 'bg-emerald-500', label: 'Camera restored' },
  multiple_faces: { dot: 'bg-rose-500', label: 'Multiple faces' },
  face_absent: { dot: 'bg-amber-500', label: 'Face absent' },
  phone_detected: { dot: 'bg-rose-600', label: 'Phone alert' },
};

export function ActivityTimeline({
  entries,
}: {
  readonly entries: readonly ActivityTimelineEntry[];
}) {
  if (entries.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
        <p className="text-sm font-medium text-slate-700">
          No activity was recorded
        </p>
        <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-500">
          The database has no telemetry events for this session.
        </p>
      </div>
    );
  }

  return (
    <ol className="divide-y divide-slate-100">
      {entries.map((entry) => {
        const style = KIND_STYLES[entry.kind];

        return (
          <li
            key={entry.id}
            className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4"
          >
            <div className="flex items-center gap-3 sm:w-48 sm:shrink-0">
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`}
              />
              <div>
                <p className="font-mono text-xs text-slate-700">
                  {formatIstTime(entry.timestamp)}
                </p>
                <p className="font-mono text-[11px] text-slate-400">
                  {formatOffsetSeconds(entry.secondsFromStart)} from start
                </p>
              </div>
            </div>
            <div className="min-w-0 sm:flex-1">
              <p className="text-sm font-medium text-slate-900">
                {entry.label}
              </p>
              <p className="mt-0.5 text-xs leading-5 text-slate-500">
                {entry.detail}
              </p>
            </div>
            <span className="self-start rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">
              {style.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
