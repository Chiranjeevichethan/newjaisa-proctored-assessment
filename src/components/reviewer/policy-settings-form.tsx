'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { ProctoringPolicyView } from '@/lib/proctoring/tab-policy';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export function PolicySettingsForm({
  initialPolicy,
}: {
  readonly initialPolicy: ProctoringPolicyView;
}) {
  const router = useRouter();
  const [warningThreshold, setWarningThreshold] = useState(
    String(initialPolicy.warningThreshold)
  );
  const [autoSubmitThreshold, setAutoSubmitThreshold] = useState(
    String(initialPolicy.autoSubmitThreshold)
  );
  const [autoSubmitEnabled, setAutoSubmitEnabled] = useState(
    initialPolicy.autoSubmitEnabled
  );
  const [policy, setPolicy] = useState<ProctoringPolicyView>(initialPolicy);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (saveState === 'saving') {
      return;
    }

    const warning = Number(warningThreshold);
    const automatic = Number(autoSubmitThreshold);

    if (!Number.isInteger(warning) || warning < 1 || warning > 25) {
      setSaveState('error');
      setMessage('The warning threshold must be a whole number from 1 to 25.');
      return;
    }

    if (!Number.isInteger(automatic) || automatic < 2 || automatic > 25) {
      setSaveState('error');
      setMessage(
        'The automatic submission threshold must be a whole number from 2 to 25.'
      );
      return;
    }

    if (automatic <= warning) {
      setSaveState('error');
      setMessage(
        'The automatic submission threshold must be higher than the warning threshold.'
      );
      return;
    }

    setSaveState('saving');
    setMessage(null);

    try {
      const response = await fetch('/api/reviewer/policy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          warningThreshold: warning,
          autoSubmitThreshold: automatic,
          autoSubmitEnabled,
        }),
        cache: 'no-store',
        credentials: 'same-origin',
      });

      if (response.status === 401) {
        router.replace('/reviewer/login');
        return;
      }

      const body = (await response.json().catch(() => null)) as {
        policy?: ProctoringPolicyView;
        message?: unknown;
      } | null;

      if (!response.ok || body?.policy === undefined) {
        setSaveState('error');
        setMessage(
          typeof body?.message === 'string'
            ? body.message
            : 'The policy was not saved.'
        );
        return;
      }

      setPolicy(body.policy);
      setWarningThreshold(String(body.policy.warningThreshold));
      setAutoSubmitThreshold(String(body.policy.autoSubmitThreshold));
      setAutoSubmitEnabled(body.policy.autoSubmitEnabled);
      setSaveState('saved');
      setMessage('Policy saved.');
    } catch {
      setSaveState('error');
      setMessage('Network problem. The policy was not saved.');
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="rounded-2xl border border-slate-200 bg-white"
      >
        <div className="border-b border-slate-200 p-6">
          <h1 className="text-xl font-semibold text-slate-900">
            Tab-switch policy
          </h1>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            The server counts genuine tab departures from telemetry. A repeated
            blur while the candidate is already away does not count again.
            Thresholds apply to every session.
          </p>
        </div>

        <div className="space-y-5 p-6">
          <div>
            <label
              htmlFor="policy-warning-threshold"
              className="block text-sm font-medium text-slate-700"
            >
              Warning threshold
            </label>
            <input
              id="policy-warning-threshold"
              type="number"
              min={1}
              max={25}
              step={1}
              required
              value={warningThreshold}
              onChange={(event) => {
                setWarningThreshold(event.target.value);
                setSaveState('idle');
              }}
              data-testid="policy-warning-threshold"
              className="mt-1 block w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
            />
            <p className="mt-1 text-xs text-slate-500">
              At this many departures the candidate sees a warning in the
              assessment.
            </p>
          </div>

          <div>
            <label
              htmlFor="policy-auto-threshold"
              className="block text-sm font-medium text-slate-700"
            >
              Automatic submission threshold
            </label>
            <input
              id="policy-auto-threshold"
              type="number"
              min={2}
              max={25}
              step={1}
              required
              value={autoSubmitThreshold}
              onChange={(event) => {
                setAutoSubmitThreshold(event.target.value);
                setSaveState('idle');
              }}
              data-testid="policy-auto-threshold"
              className="mt-1 block w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200"
            />
            <p className="mt-1 text-xs text-slate-500">
              At this many departures the server submits the latest saved draft.
              It must be higher than the warning threshold.
            </p>
          </div>

          <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <input
              type="checkbox"
              checked={autoSubmitEnabled}
              onChange={(event) => {
                setAutoSubmitEnabled(event.target.checked);
                setSaveState('idle');
              }}
              data-testid="policy-auto-enabled"
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>
              <span className="block text-sm font-medium text-slate-800">
                Automatically submit on tab departures
              </span>
              <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                When disabled, departures are still recorded and shown to
                reviewers. Expiry-time submission is not affected.
              </span>
            </span>
          </label>

          {message === null ? null : (
            <p
              role={saveState === 'error' ? 'alert' : 'status'}
              data-testid="policy-status"
              className={`rounded-lg border px-3 py-2 text-sm ${
                saveState === 'error'
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700'
              }`}
            >
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={saveState === 'saving'}
            data-testid="policy-save"
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:bg-indigo-300"
          >
            {saveState === 'saving' ? 'Saving…' : 'Save policy'}
          </button>
        </div>
      </form>

      <section
        aria-labelledby="active-policy-heading"
        className="h-fit rounded-2xl border border-slate-200 bg-white p-6"
      >
        <h2
          id="active-policy-heading"
          className="text-base font-semibold text-slate-900"
        >
          Active policy
        </h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          This is the policy saved in the database.
        </p>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <dt className="text-slate-600">Warning at</dt>
            <dd className="font-semibold text-slate-900">
              {policy.warningThreshold} departures
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <dt className="text-slate-600">Automatic submission</dt>
            <dd className="font-semibold text-slate-900">
              {policy.autoSubmitEnabled
                ? `At ${policy.autoSubmitThreshold} departures`
                : 'Disabled'}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-xs leading-5 text-slate-500">
          Expiry-time automatic submission always stays active, even when tab
          automatic submission is disabled.
        </p>
      </section>
    </div>
  );
}
