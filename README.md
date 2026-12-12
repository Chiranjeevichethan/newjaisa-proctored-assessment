# NewJaisa Proctored Assessment

A proctored coding assessment platform built with **Next.js App Router**, **TypeScript**, **CodeMirror 6**, **MediaPipe Tasks Vision**, and **SQLite** (`better-sqlite3`).

- **Candidate workspace** (`/` and `/assessment/[sessionId]`): candidate onboarding, mandatory webcam and entire-screen sharing setup, a server-controlled 15-minute timed assessment, a multi-language code editor, autosave, optional Judge0 sample execution, browser-side AI proctoring, and final submission.
- **Reviewer dashboard** (`/reviewer`): authenticated candidate roster, activity signals and timeline, AI proctoring evidence gallery with private snapshots, hidden-test evaluation results, manual scoring and notes, question bank management, and configurable tab-switch policy settings.

---

## Technology Stack

| Layer | Technology |
| ----- | ---------- |
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript |
| Styling | Tailwind CSS v4 |
| Code Editor | CodeMirror 6 (`javascript`, `python`, `java`, `c`, `cpp`) |
| Browser AI Proctoring | `@mediapipe/tasks-vision` (local WASM + `blaze_face_short_range.tflite` + `efficientdet_lite0.tflite`) |
| Database & Storage | SQLite (`better-sqlite3`) + private local disk storage (`data/evidence/`) |
| Validation | Zod |
| Code Execution (Optional) | External Judge0 CE API |
| Testing & Linting | Vitest, Playwright, ESLint |

---

## Screenshots

### Candidate Onboarding & Mandatory Proctoring Setup
![Candidate onboarding and proctoring setup](docs/screenshots/onboarding-proctoring.png)

### Timed Assessment Workspace & AI Monitoring
![Assessment workspace with CodeMirror and proctoring indicators](docs/screenshots/assessment-workspace.png)

### Reviewer Session Detail & AI Proctoring Evidence
![Reviewer detail page with AI proctoring evidence](docs/screenshots/reviewer-dashboard.png)

---

## 1. Project Overview & Architecture

```text
src/
├── app/
│   ├── page.tsx                              # Candidate onboarding & mandatory proctoring setup
│   ├── assessment/[sessionId]/page.tsx       # Server-authenticated assessment workspace
│   ├── reviewer/                             # Authenticated reviewer dashboard, detail, questions, policy
│   └── api/                                  # Candidate & reviewer Route Handlers
├── components/
│   ├── start-session-form.tsx                # Onboarding form, webcam/screen setup, consent
│   ├── assessment/                           # CodeMirror editor & timed workspace
│   ├── proctoring/                           # MediaProvider & MediaPipe AI proctoring hook
│   └── reviewer/                             # Roster, timeline, evaluation, question editor, AI evidence panel
├── domain/                                   # Pure session rules, telemetry validation, types, constants
├── db/
│   ├── schema.ts                             # Idempotent SQLite schema & migrations
│   └── repositories/                         # Parameterized SQLite repositories
└── lib/
    ├── assessment/                           # Candidate API client, countdown, language templates, submission policy
    ├── evaluation/                           # Hidden test case runner & evaluation persistence
    ├── judge0/                               # Judge0 configuration, language map & HTTP polling client
    ├── proctoring/                           # Tab-switch policy, AI frame debouncer & detection parsers
    ├── reviewer/                             # Roster aggregation, activity timeline & evidence summary
    └── server/                               # Auth cookies, HMAC/SHA-256 helpers, rate limiters & private evidence storage
public/
├── mediapipe/wasm/                           # Local MediaPipe Vision WASM runtime
└── models/
    ├── blaze_face_short_range.tflite         # MediaPipe FaceDetector model
    └── efficientdet_lite0.tflite             # MediaPipe ObjectDetector (COCO) model
data/
├── assessment.db                             # SQLite database (created on first start)
└── evidence/                                 # Private webcam snapshot storage (never publicly served)
```

---

## 2. Candidate Onboarding & 15-Minute Timed Assessment

1. On `/`, the candidate enters their full name and email address, grants **webcam** and **entire-screen sharing** permissions, and accepts the monitoring and retention consent notice.
2. Only after both permissions are granted and the candidate explicitly clicks **Start Assessment** does `POST /api/sessions/start` create the session and start the server clock.
3. The server sets `started_at` and `expires_at` (15 minutes by default, or the assigned question's `time_limit_seconds`) and issues an `HttpOnly` candidate cookie (`nj_candidate_token`).
4. The client countdown synchronizes with server time and automatically submits the latest saved draft (`reason: 'expired'`) when time runs out.

---

## 3. Programming Language Support

The editor uses **CodeMirror 6** (`@codemirror/view`, `@codemirror/state`, and language packages) and supports:

- **JavaScript**
- **Python**
- **Java**
- **C**
- **C++**

Features:
- Starter templates are provided per language. Switching languages replaces the editor contents **only** when the editor is empty or still holds an untouched starter template; edited candidate code is never overwritten.
- The selected language is persisted with every autosaved draft and with the final submission, and is restored on page refresh.
- Unsupported language values are rejected by the server API with HTTP `400`.

---

## 4. Autosave, Submission & Tab-Switch Policy

- **Autosave**: Code and language changes debounce (`1.5s`) to `PUT /api/sessions/[sessionId]/draft` with automatic retry on transient failures. Reloading `/assessment/[sessionId]` restores the saved draft and remaining server time.
- **Final Submission**: Submissions (`POST /api/sessions/submit`) are final and idempotent (`already_submitted` returns `409`). Submission reasons recorded in `submissions.submission_reason` are `'manual'`, `'expired'`, or `'tab_policy'` (legacy rows without a reason keep `NULL` and display as `"Reason not recorded"`).
- **Tab-Switch Policy**:
  - The browser reports `tab_blur` and `tab_focus` events via `POST /api/sessions/events`.
  - The server counts genuine departures in `countTabDepartures()` (`src/lib/proctoring/tab-policy.ts`): repeated `tab_blur` events while already away do not inflate the count.
  - Defaults (configurable by reviewers via `/reviewer/settings` or `PATCH /api/reviewer/policy`):
    - **Warning threshold**: `3` departures
    - **Auto-submit threshold**: `6` departures
    - **Auto-submit enabled**: `true`
  - Thresholds are enforced exclusively on the server; the client cannot supply or override them.
- **Fullscreen Monitoring**: Fullscreen is requested on explicit candidate action (`Start Assessment` or `Enter fullscreen`). `fullscreenchange` transitions log `fullscreen_exit` and `fullscreen_enter` events without duplicating `tab_blur` departure counts. A page refresh is never treated as proven cheating.

---

## 5. Webcam & Screen-Sharing Permission Workflow

Both permissions require explicit user approval in the browser before the assessment begins:

- **Webcam (`navigator.mediaDevices.getUserMedia`)**:
  - Requests video permission and renders a live preview during setup and a persistent `Camera active` indicator with a compact preview in the assessment header.
  - Handles denied permission (`NotAllowedError`), missing camera (`NotFoundError`), and hardware/in-use errors (`NotReadableError`) with actionable messages.
  - Detects unexpected `track.ended` disconnections, logs `camera_interrupted` (uploading a buffered frame if available), and prompts recovery.
- **Entire-Screen Sharing (`navigator.mediaDevices.getDisplayMedia`)**:
  - Requests screen sharing with `{ video: { displaySurface: 'monitor' } }` and checks `track.getSettings().displaySurface` where supported by the browser.
  - If the browser reports `'browser'` (tab) or `'window'`, sharing is rejected with an explanation and the candidate is asked to select **Entire Screen**. Because browser APIs cannot force the native OS/browser picker to list only monitors ahead of time, `displaySurface` is verified immediately after selection where supported.
  - Detects when screen sharing stops (`track.ended`), logs `screen_share_interrupted`, captures a webcam snapshot if the camera is active, and displays a recovery banner (`Re-share entire screen`).
- **Session End Cleanup**: Submitting or expiring the session immediately stops all active camera and screen-sharing media tracks and exits fullscreen if active.

---

## 6. Browser-Based AI Proctoring (MediaPipe)

`useAiProctoring` (`src/components/proctoring/use-ai-proctoring.ts`) loads `@mediapipe/tasks-vision` locally from `public/mediapipe/wasm/` and runs inference on live `<video>` frames every `700ms` (paused when `document.hidden` is true):

- **Face Detection** (`public/models/blaze_face_short_range.tflite`, `minDetectionConfidence: 0.5`):
  - `1` face: normal state (clears active alert episodes).
  - `> 1` face: triggers a `multiple_faces` alert after **3 consecutive detections**.
  - `0` faces: triggers a `face_absent` alert after **4 consecutive detections**.
- **Visible Mobile-Phone Detection** (`public/models/efficientdet_lite0.tflite`, `scoreThreshold: 0.35`, `categoryAllowlist: ['cell phone']`):
  - Parses COCO `'cell phone'` detections with valid bounding boxes (`>= 8px`) and triggers a `phone_detected` alert after **3 consecutive detections**.
- **Anti-Spam & Fallback**:
  - `AiProctoringMonitor` (`src/lib/proctoring/ai-monitor.ts`) suppresses duplicate alerts/snapshots during a continuous episode, requires 2 normal frames to reset an episode, and enforces a `20s` per-type cooldown and `3s` global minimum interval.
  - If WASM or either `.tflite` model fails to load, the hook switches gracefully to fallback status and continues standard webcam/telemetry monitoring without generating placeholder or random detections.

---

## 7. Snapshot Capture, Private Evidence Storage & Reviewer Gallery

- **Event-Driven Still Snapshots**: Only confirmed AI alerts (`multiple_faces`, `face_absent`, `phone_detected`) and interruptions (`screen_share_interrupted`, `camera_interrupted`) capture a single JPEG frame (`canvas.toBlob('image/jpeg', 0.82)`) from the active `<video>` element and upload it via `POST /api/sessions/evidence`. Continuous video and full-screen recordings are never captured or uploaded.
- **Private Storage & Validation**:
  - Images are validated for allowed MIME types (`image/jpeg`, `image/png`, `image/webp`), matching file magic bytes, and maximum size (`512 KB`).
  - Files are stored privately under `data/evidence/<sessionId>/<evidenceId>.<ext>` outside `public/`, with path-traversal protection (`src/lib/server/evidence-storage.ts`).
  - Metadata (`event_type`, `captured_at`, `face_count`, `confidence`, `mime_type`, `byte_size`, `storage_key`, `details`, `expires_at`) is stored in SQLite (`proctoring_evidence`).
- **Reviewer Evidence Panel** (`/reviewer/[sessionId]`):
  - Displays summary counts (**Total alerts**, **Multiple-person**, **Phone detections**, **Face absences**, **Screen interruptions**, **Camera interruptions**), chronological timeline, confidence scores, UTC timestamps, object labels, snapshot thumbnails, an expandable full-size modal, manual refresh, and 5-second auto-refresh while a session is `in_progress`.
  - Clearly labels all items as **possible alerts, not confirmed misconduct**.
  - Includes retention and deletion controls: single-snapshot delete, delete all session snapshots, and purge expired evidence (`EVIDENCE_RETENTION_DAYS`, default `30` days).

---

## 8. Reviewer Authentication, Roster, Scoring & Question Bank

- **Authentication**: `/reviewer/login` checks the submitted secret against `REVIEWER_ACCESS_SECRET` using SHA-256 digests and `crypto.timingSafeEqual`, issuing an HMAC-SHA256 signed `HttpOnly` cookie (`nj_reviewer_session`, `SameSite=Strict`, 8-hour lifetime). Missing configuration returns `503` (fail closed); unauthenticated requests return `401` or redirect to `/reviewer/login`.
- **Roster (`/reviewer`)**: Search by name/email, filter by status or flagged sessions, sort by submission time or name, and view summary counts.
- **Scoring & Notes (`/reviewer/[sessionId]`)**: Reviewers record a whole-number score (`0`–`100`) and notes (up to `2000` characters) via `PATCH /api/reviewer/sessions/[sessionId]/review`. Scoring updates session review columns only and cannot alter stored submissions.
- **Question Bank (`/reviewer/questions`)**: Create, edit, and publish versioned coding questions with constraints, visible examples, hidden test cases, language allowlists, and starter code. Sessions pin `question_version_id` at start so candidates always keep the version assigned to them.

---

## 9. Judge0 Code Execution Integration

Candidate code is **never** executed inside the Next.js server process. Both the candidate **Run code** button (`POST /api/sessions/run`) and automatic hidden-test evaluation (`src/lib/evaluation/evaluate-submission.ts`) delegate execution to an external **Judge0** instance configured via `readJudge0Config()` in `src/lib/judge0/client.ts`.

- **When `JUDGE0_API_URL` is not configured**:
  - **Code execution is unavailable.**
  - `POST /api/sessions/run` returns HTTP `503` with `"Code execution is not configured on this server."`
  - Post-submission evaluation records status `'incomplete'` with `"Code execution is not configured on the server."` without blocking or failing the candidate's submission.
- **Default Judge0 CE Language IDs** (`src/lib/judge0/languages.ts`): C (`50`), C++ (`54`), Java (`62`), JavaScript (`63`), Python (`71`), overridable via `JUDGE0_LANGUAGE_IDS`.

---

## 10. Installation & Setup

### Prerequisites

- Node.js 20+ and npm
- Chromium browser (installed via Playwright if running E2E tests: `npx playwright install chromium`)

### Steps

```bash
npm install
cp .env.example .env.local
```

Generate a strong `REVIEWER_ACCESS_SECRET` (16+ characters):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Edit `.env.local` with your generated secret (and Judge0 settings if you have a Judge0 instance), then start the development server:

```bash
npm run dev
```

- Candidate onboarding: `http://localhost:3000/`
- Reviewer sign-in: `http://localhost:3000/reviewer/login`

---

## 11. Environment Variables

All secrets are read on the server only. See `.env.example` for a template:

| Variable | Required | Default | Description |
| -------- | -------- | ------- | ----------- |
| `REVIEWER_ACCESS_SECRET` | Yes | — | Secret (16+ chars) for reviewer login and session signing |
| `JUDGE0_API_URL` | No | — | Base HTTP/HTTPS URL of Judge0 CE (e.g. `http://localhost:2358` or `https://judge0-ce.p.rapidapi.com`). Required for Run Code & auto-evaluation |
| `JUDGE0_API_KEY` | No | — | API key / auth token for Judge0 |
| `JUDGE0_AUTH_HEADER` | No | `X-Auth-Token` | Auth header name (e.g. `X-RapidAPI-Key` for RapidAPI) |
| `JUDGE0_API_HOST` | No | — | RapidAPI host header (`X-RapidAPI-Host`) if applicable |
| `JUDGE0_LANGUAGE_IDS` | No | CE defaults | JSON map overriding Judge0 language IDs |
| `JUDGE0_POLL_INTERVAL_MS` | No | `700` | Poll interval in ms (max `5000`) |
| `JUDGE0_POLL_TIMEOUT_MS` | No | `15000` | Max poll timeout in ms (max `60000`) |
| `JUDGE0_REQUEST_TIMEOUT_MS` | No | `10000` | Per-request timeout in ms (max `30000`) |
| `JUDGE0_CPU_TIME_LIMIT_SECONDS` | No | `5` | CPU time limit sent to Judge0 (max `30`) |
| `JUDGE0_MEMORY_LIMIT_KB` | No | `128000` | Memory limit in KB sent to Judge0 (max `512000`) |
| `EVIDENCE_RETENTION_DAYS` | No | `30` | Retention window in days (`1`–`365`) for private snapshots |
| `EVIDENCE_STORAGE_DIR` | No | `data/evidence` | Override directory for private snapshot storage |

---

## 12. API Documentation

### Candidate APIs (`nj_candidate_token` HttpOnly cookie)

| Method | Path | Purpose |
| ------ | ---- | ------- |
| `POST` | `/api/sessions/start` | Create session, pin question version, set candidate cookie |
| `GET` | `/api/sessions/[sessionId]` | Resume active session, question, draft, policy & departures |
| `PUT` | `/api/sessions/[sessionId]/draft` | Autosave code and selected language |
| `POST` | `/api/sessions/events` | Record telemetry (`tab_blur`, `tab_focus`, `paste`, `snapshot`, `fullscreen_*`, interruptions, AI alerts) and run tab-switch policy |
| `POST` | `/api/sessions/evidence` | Upload multipart JPEG/PNG/WebP webcam snapshot for confirmed alerts/interruptions |
| `POST` | `/api/sessions/run` | Run candidate code with sample stdin via configured Judge0 (`503` if unconfigured) |
| `POST` | `/api/sessions/submit` | Final submission and hidden-test evaluation |

### Reviewer APIs (`nj_reviewer_session` HttpOnly cookie)

| Method | Path | Purpose |
| ------ | ---- | ------- |
| `POST` | `/api/reviewer/auth/login` | Authenticate reviewer and set signed session cookie |
| `POST` | `/api/reviewer/auth/logout` | Clear reviewer session cookie |
| `GET` | `/api/reviewer/sessions` | List candidate roster with live status and flag counts |
| `GET` | `/api/reviewer/sessions/[sessionId]` | Load session detail, submission, telemetry, evaluation & AI evidence summary |
| `PATCH` | `/api/reviewer/sessions/[sessionId]/review` | Save reviewer score (`0`–`100`) and notes |
| `GET` | `/api/reviewer/sessions/[sessionId]/evidence` | List session AI proctoring evidence metadata & counts |
| `DELETE` | `/api/reviewer/sessions/[sessionId]/evidence` | Delete all stored snapshots for a session |
| `GET` | `/api/reviewer/evidence/[evidenceId]` | Stream private snapshot image bytes (`Cache-Control: private, no-store`) |
| `DELETE` | `/api/reviewer/evidence/[evidenceId]` | Delete a single snapshot and its database row |
| `POST` | `/api/reviewer/evidence/purge` | Purge all expired snapshots past `expires_at` |
| `GET` | `/api/reviewer/policy` | Read active tab-switch proctoring policy |
| `PATCH` | `/api/reviewer/policy` | Update tab-switch proctoring policy |
| `GET` | `/api/reviewer/questions` | List questions in the question bank |
| `POST` | `/api/reviewer/questions` | Create a new question |
| `GET` | `/api/reviewer/questions/[questionId]` | Read question details & versions |
| `PATCH` | `/api/reviewer/questions/[questionId]` | Update question (creates a new immutable version) |
| `POST` | `/api/reviewer/questions/[questionId]/publish` | Publish or unpublish a question |

---

## 13. Database & Evidence Storage

`initializeDatabase` in `src/db/schema.ts` runs idempotently on startup with `journal_mode = WAL` and `foreign_keys = ON`.

Tables:
- `sessions`: candidate identity, status, server timestamps, `candidate_token_hash`, autosaved draft fields, `question_version_id`, and reviewer `score` / `reviewer_note`.
- `events`: chronological telemetry events (`tab_blur`, `tab_focus`, `paste`, `snapshot`, `fullscreen_*`, `screen_share_*`, `camera_*`, `multiple_faces`, `face_absent`, `phone_detected`).
- `submissions`: final submitted code, language, `submission_reason`, and `submitted_at`.
- `proctoring_policy`: single-row active tab-switch policy.
- `questions`, `question_versions`, `question_examples`, `question_test_cases`: versioned question bank and hidden test cases.
- `evaluations`, `evaluation_cases`: Judge0 hidden-test evaluation outcomes.
- `proctoring_evidence`: metadata for captured webcam snapshots (`event_type`, `captured_at`, `face_count`, `confidence`, `mime_type`, `byte_size`, `storage_key`, `details`, `expires_at`).

Private files live in `data/evidence/<sessionId>/<evidenceId>.<ext>` and are deleted from disk when individual snapshots, session snapshots, or expired evidence are deleted.

---

## 14. Testing & Verification Commands

```bash
npm test              # Vitest unit and API route tests
npm run lint          # ESLint checks
npm run build         # Next.js TypeScript check & production build
npx playwright test   # Playwright browser E2E suite
```

Notes on test coverage and environments:
- **Vitest** covers domain rules, repositories, reviewer auth, candidate token hashing, Judge0 client/evaluation, AI frame-debouncing (`AiProctoringMonitor`), detection parsing, private image storage validation, and API route handlers.
- **Playwright E2E** uses synthetic canvas `MediaDevices` mocks (`tests/e2e/helpers/proctoring-mock.ts`) for repeatable browser automation of camera/screen permissions, interruptions, autosave, tab-switch policy, and reviewer flows. Ensure no conflicting `next dev` server is running on port `3000` with a different `REVIEWER_ACCESS_SECRET` before running `npx playwright test`.
- **Photographic stream validation**: Local MediaPipe `FaceDetector` and `ObjectDetector` pipelines have also been verified in Chromium using photographic sample frames streamed via `HTMLCanvasElement.captureStream()` (single face, two faces, visible mobile phone, and empty frame). Live physical two-person and handheld-phone testing requires a human operator in front of a physical webcam.

---

## 15. Security & Privacy Considerations

- **HttpOnly cookies**: `nj_candidate_token` (stored as SHA-256 hash in SQLite) and `nj_reviewer_session` (HMAC-SHA256 signed) are never accessible to client JavaScript.
- **Private evidence isolation**: Candidates can upload snapshots only to their own authenticated active session and cannot read any evidence endpoints (`401`). Only authenticated reviewers can fetch snapshot bytes, served with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
- **Clipboard & code safety**: Paste telemetry stores character count only; clipboard text keys are rejected by validation. Candidate code is never executed inside Next.js.
- **Rate limiting**: In-memory per-session rate limiters protect `/api/sessions/run` (`8/min`) and `/api/sessions/evidence` (`20/min`).

---

## 16. Known Limitations & AI Detection Caveats

- **AI alerts are signals, not proof**: Automated face and object detection can produce false positives or false negatives due to lighting, camera angle, background posters, or occlusion. All AI events are labeled as *possible alerts* for human review.
- **Camera field-of-view limits**: `blaze_face_short_range.tflite` is tuned for standard webcam distances, and `efficientdet_lite0.tflite` can only detect mobile phones visibly inside the webcam frame. Neither model can detect out-of-frame devices or separate physical devices off-camera.
- **Browser screen-picker behavior**: Web browsers do not allow pages to lock the native `getDisplayMedia` picker to monitors only; `displaySurface` is checked after selection where supported by the browser.
- **Single shared reviewer secret**: Reviewer access uses one shared `REVIEWER_ACCESS_SECRET` with no per-reviewer accounts or sign-in rate limit.
- **Code execution requires Judge0**: Without `JUDGE0_API_URL`, `Run code` and automatic hidden-test evaluation remain unavailable by design.
- **On-demand expiry & global policy**: Sessions transition to `expired` when read or submitted after `expires_at` (no background cron), and `proctoring_policy` applies globally to open sessions. `sessions.flagged_count` is legacy and unused; flags are computed from stored events on read.

---

## 17. AI Tools & Development Disclosure

AI coding assistance was used during development to help implement, refactor, test, and document components of this platform (including proctoring UI workflows, MediaPipe integration, API routes, test suites, and this README). All generated code and documentation were verified against the repository's TypeScript compiler, ESLint, Vitest unit/API suite, Next.js production build, and Playwright browser tests.
