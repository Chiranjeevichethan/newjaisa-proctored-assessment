import type { Metadata } from 'next';
import { StartSessionForm } from '@/components/start-session-form';
import { ASSESSMENT_DURATION_SECONDS } from '@/domain/constants';

export const metadata: Metadata = {
  title: 'Start your assessment | NewJaisa',
  description:
    'Candidate onboarding for the NewJaisa Technologies Engineering and QA internship assessment.',
};

const DURATION_MINUTES = ASSESSMENT_DURATION_SECONDS / 60;

const INSTRUCTIONS = [
  `The assessment lasts exactly ${DURATION_MINUTES} minutes. The timer starts only after proctoring permissions are granted and you click Start Assessment.`,
  'Grant webcam access and share your entire screen before starting. Browser telemetry and local AI checks monitor for multiple faces, absence, visible phones, and screen/camera interruptions.',
  'Answer one coding question in the built-in editor (JavaScript, Python, Java, C, or C++).',
  'Keep this tab in fullscreen and in focus. Tab switches, pastes (length only) and periodic code snapshots are recorded.',
  'Your submission uses one attempt. Check your work before you submit.',
  'The server controls the end time, so a reload or a clock change gives no extra time.',
];

const HIGHLIGHTS = [
  { label: 'Duration', value: `${DURATION_MINUTES} minutes` },
  { label: 'Proctoring', value: 'Camera + Full screen' },
  { label: 'Languages', value: 'JS, Py, Java, C, C++' },
];

export default function HomePage() {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white"
            >
              NJ
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">NewJaisa</p>
              <p className="text-xs text-slate-500">Technologies</p>
            </div>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600">
            Engineering &amp; QA Intern Assessment
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:py-14">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-14">
          <section>
            <p className="text-sm font-semibold uppercase tracking-wider text-indigo-600">
              Candidate onboarding
            </p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              NewJaisa Proctored Assessment
            </h1>
            <p className="mt-4 max-w-xl text-base leading-7 text-slate-600">
              Welcome. This short assessment checks how you write and explain
              code. Read the rules below, then enter your details to begin.
            </p>

            <dl className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {HIGHLIGHTS.map((highlight) => (
                <div
                  key={highlight.label}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-3"
                >
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    {highlight.label}
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-slate-900">
                    {highlight.value}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="text-lg font-semibold text-slate-900">
                Before you start
              </h2>
              <ol className="mt-4 space-y-3">
                {INSTRUCTIONS.map((instruction, index) => (
                  <li key={instruction} className="flex gap-3 text-sm text-slate-600">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700"
                    >
                      {index + 1}
                    </span>
                    <span className="leading-6">{instruction}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-5 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
                AI analysis runs locally in your browser. Still webcam snapshots
                are uploaded privately only when a confirmed alert or
                interruption occurs. Continuous video and full-screen recordings
                are never uploaded, and clipboard contents are never collected.
              </p>
            </div>
          </section>

          <section aria-label="Start assessment">
            <StartSessionForm />
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-6 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <p>NewJaisa Technologies · Engineering &amp; QA Intern assignment</p>
          <p>Need help? Contact your assessment coordinator.</p>
        </div>
      </footer>
    </div>
  );
}
