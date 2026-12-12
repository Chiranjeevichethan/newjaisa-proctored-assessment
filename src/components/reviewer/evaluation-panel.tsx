import {
  EVALUATION_CASE_STATUSES,
  type Evaluation,
  type EvaluationCaseStatus,
  type EvaluationVerdict,
} from '@/domain/questions';
import { formatIstDateTime } from '@/lib/reviewer/format';

const VERDICT_LABELS: Record<EvaluationVerdict, string> = {
  passed: 'All hidden tests passed',
  failed: 'Wrong answer',
  compile_error: 'Compilation error',
  runtime_error: 'Runtime error',
  timeout: 'Time limit exceeded',
  provider_error: 'Provider error',
};

const CASE_LABELS: Record<EvaluationCaseStatus, string> = {
  passed: 'Passed',
  wrong_answer: 'Wrong answer',
  compile_error: 'Compilation error',
  runtime_error: 'Runtime error',
  timeout: 'Timeout',
  provider_error: 'Provider error',
  skipped: 'Skipped',
};

const CASE_STYLES: Record<EvaluationCaseStatus, string> = {
  passed: 'bg-emerald-50 text-emerald-700',
  wrong_answer: 'bg-red-50 text-red-700',
  compile_error: 'bg-red-50 text-red-700',
  runtime_error: 'bg-red-50 text-red-700',
  timeout: 'bg-amber-50 text-amber-700',
  provider_error: 'bg-slate-100 text-slate-600',
  skipped: 'bg-slate-100 text-slate-500',
};

const CASE_STATUS_SET = new Set<string>(EVALUATION_CASE_STATUSES);

/**
 * Reviewer-only evaluation result. Hidden inputs and expected outputs are not
 * stored as text here, so they cannot leak through this page.
 */
export function EvaluationPanel({
  evaluation,
}: {
  readonly evaluation: Evaluation | null;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6">
      <h2 className="text-base font-semibold text-slate-900">Code evaluation</h2>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        The stored code was run against the hidden tests. A missing or incomplete
        evaluation never means the solution is correct.
      </p>

      {evaluation === null ? (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          No evaluation is stored for this submission.
        </p>
      ) : (
        <div className="mt-3 space-y-3" data-testid="evaluation-panel">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                evaluation.verdict === 'passed'
                  ? 'bg-emerald-50 text-emerald-700'
                  : evaluation.verdict === null
                    ? 'bg-slate-100 text-slate-600'
                    : 'bg-amber-50 text-amber-800'
              }`}
            >
              {evaluation.verdict === null
                ? 'Not evaluated'
                : VERDICT_LABELS[evaluation.verdict]}
            </span>
            <span className="text-xs text-slate-600">
              {evaluation.passedCount}/{evaluation.totalCount} hidden tests
              passed
            </span>
            {evaluation.status === 'incomplete' ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                Incomplete
              </span>
            ) : null}
          </div>

          {evaluation.message === null ? null : (
            <p className="text-xs leading-5 text-slate-600">
              {evaluation.message}
            </p>
          )}

          {evaluation.cases.length === 0 ? null : (
            <ol className="space-y-1.5">
              {evaluation.cases.map((entry) => {
                const status = CASE_STATUS_SET.has(entry.status)
                  ? entry.status
                  : 'skipped';

                return (
                  <li
                    key={entry.position}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span className="text-slate-600">
                      Test {entry.position}
                    </span>
                    <span className="flex items-center gap-2">
                      {entry.runtimeMs === null ? null : (
                        <span className="text-slate-500">
                          {entry.runtimeMs} ms
                        </span>
                      )}
                      {entry.memoryKb === null ? null : (
                        <span className="text-slate-500">
                          {entry.memoryKb} KB
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 font-medium ${CASE_STYLES[status]}`}
                      >
                        {CASE_LABELS[status]}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}

          <p className="text-[11px] text-slate-400">
            Evaluated {formatIstDateTime(evaluation.createdAt)}. Hidden test
            inputs and expected outputs are never shown here.
          </p>
        </div>
      )}
    </section>
  );
}
