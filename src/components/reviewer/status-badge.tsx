import type { SessionStatus } from '@/domain/types';

const STATUS_STYLES: Record<
  SessionStatus,
  { readonly label: string; readonly className: string }
> = {
  in_progress: {
    label: 'In progress',
    className: 'bg-amber-50 text-amber-700 ring-amber-200',
  },
  submitted: {
    label: 'Submitted',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  expired: {
    label: 'Expired',
    className: 'bg-slate-100 text-slate-600 ring-slate-200',
  },
};

export function StatusBadge({
  status,
}: {
  readonly status: SessionStatus;
}) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.expired;

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${style.className}`}
    >
      {style.label}
    </span>
  );
}
