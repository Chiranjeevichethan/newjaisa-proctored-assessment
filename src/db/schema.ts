
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { DEFAULT_PROCTORING_POLICY } from '@/domain/constants';
import {
  DEFAULT_QUESTION_ID,
  DEFAULT_QUESTION_INPUT,
  DEFAULT_QUESTION_VERSION_ID,
} from '@/lib/questions/default-question';

/**
 * Adds columns that were introduced after the first release. Each column is
 * added only when it is missing, so the function is safe on every start and on
 * both new and older databases.
 */
const SESSION_COLUMNS_TO_MIGRATE = [
  // Only the SHA-256 hash of the candidate token is stored.
  { name: 'candidate_token_hash', definition: 'TEXT' },
  // The latest autosaved code, its language and when it was saved.
  { name: 'draft_code', definition: 'TEXT' },
  { name: 'draft_updated_at', definition: 'TEXT' },
  { name: 'draft_language', definition: 'TEXT' },
  // The exact question version that this candidate was given.
  { name: 'question_version_id', definition: 'TEXT' },
] as const;

function addMissingColumns(
  database: Database.Database,
  table: string,
  columnsToAdd: readonly { readonly name: string; readonly definition: string }[]
) {
  const columns = database
    .prepare(`PRAGMA table_info(${table})`)
    .all() as Array<{ name: string }>;

  for (const column of columnsToAdd) {
    const exists = columns.some((current) => current.name === column.name);

    if (!exists) {
      database.exec(
        `ALTER TABLE ${table} ADD COLUMN ${column.name} ${column.definition}`
      );
    }
  }
}

function migrateSessionsTable(database: Database.Database) {
  addMissingColumns(database, 'sessions', SESSION_COLUMNS_TO_MIGRATE);
}

/**
 * Older submissions have no reason. They keep NULL, which the UI shows as
 * "not recorded". A migration never invents a reason for them.
 */
const SUBMISSION_COLUMNS_TO_MIGRATE = [
  {
    name: 'submission_reason',
    definition:
      "TEXT CHECK (submission_reason IN ('manual', 'expired', 'tab_policy') OR submission_reason IS NULL)",
  },
] as const;

const CREATE_SUBMISSIONS_SQL = `
  CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'javascript',
    submission_reason TEXT
      CHECK (submission_reason IN ('manual', 'expired', 'tab_policy') OR submission_reason IS NULL),
    submitted_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES sessions(id)
      ON DELETE CASCADE
  )
`;

/**
 * SQLite cannot change a CHECK constraint in place. Older tables allowed only
 * `manual` and `expired`, so they are rebuilt once to accept `tab_policy`.
 * The whole rebuild is one transaction, and it runs only when needed.
 */
function migrateSubmissionsTable(database: Database.Database) {
  addMissingColumns(
    database,
    'submissions',
    SUBMISSION_COLUMNS_TO_MIGRATE
  );

  const table = database
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'submissions'"
    )
    .get() as { sql: string } | undefined;

  if (table === undefined || table.sql.includes("'tab_policy'")) {
    return;
  }

  database.transaction(() => {
    database.exec('ALTER TABLE submissions RENAME TO submissions_legacy');
    database.exec(CREATE_SUBMISSIONS_SQL);
    database.exec(`
      INSERT INTO submissions (
        id, session_id, code, language, submission_reason, submitted_at
      )
      SELECT id, session_id, code, language, submission_reason, submitted_at
      FROM submissions_legacy
    `);
    database.exec('DROP TABLE submissions_legacy');
  })();
}

/**
 * Question bank tables. A question points at its current version. Versions are
 * immutable once a session references them, so a candidate always keeps the
 * question that was assigned at the start.
 */
const CREATE_QUESTION_TABLES_SQL = `
  CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'draft'
      CHECK (status IN ('draft', 'published', 'unpublished')),
    current_version_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS question_versions (
    id TEXT PRIMARY KEY,
    question_id TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    difficulty TEXT NOT NULL
      CHECK (difficulty IN ('easy', 'medium', 'hard')),
    constraints TEXT NOT NULL DEFAULT '[]',
    time_limit_seconds INTEGER NOT NULL,
    languages TEXT NOT NULL,
    starter_code TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (question_id) REFERENCES questions(id)
      ON DELETE CASCADE,
    UNIQUE (question_id, version_number)
  );

  CREATE TABLE IF NOT EXISTS question_examples (
    id TEXT PRIMARY KEY,
    version_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    input TEXT NOT NULL,
    output TEXT NOT NULL,
    FOREIGN KEY (version_id) REFERENCES question_versions(id)
      ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS question_test_cases (
    id TEXT PRIMARY KEY,
    version_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    input TEXT NOT NULL,
    expected_output TEXT NOT NULL,
    FOREIGN KEY (version_id) REFERENCES question_versions(id)
      ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS evaluations (
    id TEXT PRIMARY KEY,
    submission_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('completed', 'incomplete')),
    verdict TEXT,
    passed_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    total_count INTEGER NOT NULL DEFAULT 0,
    message TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    FOREIGN KEY (submission_id) REFERENCES submissions(id)
      ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS evaluation_cases (
    id TEXT PRIMARY KEY,
    evaluation_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    status TEXT NOT NULL,
    runtime_ms INTEGER,
    memory_kb INTEGER,
    FOREIGN KEY (evaluation_id) REFERENCES evaluations(id)
      ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_question_versions_question
    ON question_versions(question_id, version_number);

  CREATE INDEX IF NOT EXISTS idx_sessions_question_version
    ON sessions(question_version_id);
`;

const CREATE_PROCTORING_EVIDENCE_SQL = `
  CREATE TABLE IF NOT EXISTS proctoring_evidence (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (
      event_type IN (
        'multiple_faces',
        'phone_detected',
        'face_absent',
        'screen_share_interrupted',
        'camera_interrupted'
      )
    ),
    captured_at TEXT NOT NULL,
    face_count INTEGER,
    confidence REAL,
    mime_type TEXT NOT NULL CHECK (
      mime_type IN ('image/jpeg', 'image/png', 'image/webp')
    ),
    byte_size INTEGER NOT NULL,
    storage_key TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}',
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES sessions(id)
      ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_proctoring_evidence_session_time
    ON proctoring_evidence(session_id, captured_at);

  CREATE INDEX IF NOT EXISTS idx_proctoring_evidence_expires
    ON proctoring_evidence(expires_at);
`;

function seedDefaultQuestion(database: Database.Database) {
  const row = database
    .prepare('SELECT COUNT(*) AS total FROM questions')
    .get() as { total: number };

  if (row.total > 0) {
    return;
  }

  const now = new Date().toISOString();

  database.transaction(() => {
    database
      .prepare(
        `INSERT INTO questions (
           id, status, current_version_id, created_at, updated_at
         ) VALUES (?, 'published', ?, ?, ?)`
      )
      .run(DEFAULT_QUESTION_ID, DEFAULT_QUESTION_VERSION_ID, now, now);

    database
      .prepare(
        `INSERT INTO question_versions (
           id, question_id, version_number, title, description, difficulty,
           constraints, time_limit_seconds, languages, starter_code, created_at
         ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        DEFAULT_QUESTION_VERSION_ID,
        DEFAULT_QUESTION_ID,
        DEFAULT_QUESTION_INPUT.title,
        DEFAULT_QUESTION_INPUT.description,
        DEFAULT_QUESTION_INPUT.difficulty,
        JSON.stringify(DEFAULT_QUESTION_INPUT.constraints),
        DEFAULT_QUESTION_INPUT.timeLimitSeconds,
        JSON.stringify(DEFAULT_QUESTION_INPUT.languages),
        JSON.stringify(DEFAULT_QUESTION_INPUT.starterCode),
        now
      );

    const insertExample = database.prepare(
      `INSERT INTO question_examples (id, version_id, position, input, output)
       VALUES (?, ?, ?, ?, ?)`
    );

    DEFAULT_QUESTION_INPUT.examples.forEach((example, index) => {
      insertExample.run(
        randomUUID(),
        DEFAULT_QUESTION_VERSION_ID,
        index + 1,
        example.input,
        example.output
      );
    });

    const insertTestCase = database.prepare(
      `INSERT INTO question_test_cases (
         id, version_id, position, input, expected_output
       ) VALUES (?, ?, ?, ?, ?)`
    );

    DEFAULT_QUESTION_INPUT.hiddenTestCases.forEach((testCase, index) => {
      insertTestCase.run(
        randomUUID(),
        DEFAULT_QUESTION_VERSION_ID,
        index + 1,
        testCase.input,
        testCase.expectedOutput
      );
    });
  })();
}

export function initializeDatabase(database: Database.Database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      candidate_name TEXT NOT NULL,
      candidate_email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'in_progress'
        CHECK (status IN ('in_progress', 'submitted', 'expired')),
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      candidate_token_hash TEXT,
      draft_code TEXT,
      draft_updated_at TEXT,
      draft_language TEXT,
      submitted_at TEXT,
      score INTEGER CHECK (score BETWEEN 0 AND 100),
      reviewer_note TEXT,
      flagged_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      event_timestamp TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}',
      FOREIGN KEY (session_id) REFERENCES sessions(id)
        ON DELETE CASCADE
    );

    ${CREATE_SUBMISSIONS_SQL};

    CREATE TABLE IF NOT EXISTS proctoring_policy (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      warning_threshold INTEGER NOT NULL,
      auto_submit_threshold INTEGER NOT NULL,
      auto_submit_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_events_session_timestamp
      ON events(session_id, event_timestamp);

    CREATE INDEX IF NOT EXISTS idx_sessions_status
      ON sessions(status);
  `);

  migrateSessionsTable(database);
  migrateSubmissionsTable(database);

  database
    .prepare(
      `INSERT OR IGNORE INTO proctoring_policy (
         id, warning_threshold, auto_submit_threshold,
         auto_submit_enabled, updated_at
       ) VALUES (1, @warningThreshold, @autoSubmitThreshold,
         @autoSubmitEnabled, @updatedAt)`
    )
    .run({
      warningThreshold: DEFAULT_PROCTORING_POLICY.warningThreshold,
      autoSubmitThreshold: DEFAULT_PROCTORING_POLICY.autoSubmitThreshold,
      autoSubmitEnabled: DEFAULT_PROCTORING_POLICY.autoSubmitEnabled ? 1 : 0,
      updatedAt: new Date().toISOString(),
    });

  database.exec(CREATE_QUESTION_TABLES_SQL);
  database.exec(CREATE_PROCTORING_EVIDENCE_SQL);
  seedDefaultQuestion(database);

  database.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_token_hash
      ON sessions(candidate_token_hash);
  `);
}
