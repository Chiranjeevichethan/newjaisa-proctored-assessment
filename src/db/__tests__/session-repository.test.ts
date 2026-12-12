import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { isIsoTimestamp } from '@/domain/timestamps';
import { initializeDatabase } from '../schema';
import {
  createSessionRepository,
  type CreateSessionRecord,
  type SessionRepository,
} from '../repositories/session-repository';

const STARTED_AT = '2026-12-12T10:00:00.000Z';
const EXPIRES_AT = '2026-12-12T10:15:00.000Z';
const TOKEN_HASH = 'a'.repeat(64);

function makeRecord(
  overrides: Partial<CreateSessionRecord> = {}
): CreateSessionRecord {
  return {
    id: 'session-1',
    candidateName: 'Asha Rao',
    candidateEmail: 'asha@example.com',
    candidateTokenHash: TOKEN_HASH,
    startedAt: STARTED_AT,
    expiresAt: EXPIRES_AT,
    ...overrides,
  };
}

describe('session repository', () => {
  let database: Database.Database;
  let repository: SessionRepository;

  beforeEach(() => {
    database = new Database(':memory:');
    initializeDatabase(database);
    repository = createSessionRepository(database);
  });

  afterEach(() => {
    database.close();
  });

  it('creates an in-progress session', () => {
    const session = repository.create(makeRecord());

    expect(session).toEqual({
      id: 'session-1',
      candidateName: 'Asha Rao',
      candidateEmail: 'asha@example.com',
      status: 'in_progress',
      startedAt: STARTED_AT,
      expiresAt: EXPIRES_AT,
      submittedAt: null,
      score: null,
      reviewerNote: null,
      flaggedCount: 0,
      createdAt: expect.any(String),
    });
  });

  it('stores the creation time as a strict ISO timestamp', () => {
    const session = repository.create(makeRecord());

    expect(isIsoTimestamp(session.createdAt)).toBe(true);
  });

  it('stores only the token hash', () => {
    repository.create(makeRecord({ candidateTokenHash: TOKEN_HASH }));

    const row = database
      .prepare('SELECT candidate_token_hash FROM sessions WHERE id = ?')
      .get('session-1') as { candidate_token_hash: string };

    expect(row.candidate_token_hash).toBe(TOKEN_HASH);
  });

  it('returns the stored token hash for authentication', () => {
    repository.create(makeRecord());

    expect(repository.findTokenHashById('session-1')).toBe(TOKEN_HASH);
  });

  it('returns null for an unknown token hash lookup', () => {
    expect(repository.findTokenHashById('missing')).toBeNull();
  });

  it('returns null when a row has no token hash', () => {
    database
      .prepare(
        `INSERT INTO sessions (id, candidate_name, candidate_email, started_at, expires_at)
         VALUES ('legacy', 'Old Row', 'old@example.com', ?, ?)`
      )
      .run(STARTED_AT, EXPIRES_AT);

    expect(repository.findTokenHashById('legacy')).toBeNull();
  });

  it('does not expose the token hash on the domain object', () => {
    const session = repository.create(makeRecord());

    expect(session).not.toHaveProperty('candidateTokenHash');
    expect(session).not.toHaveProperty('candidate_token_hash');
  });

  it('finds a session by id', () => {
    repository.create(makeRecord());

    expect(repository.findById('session-1')?.candidateEmail).toBe(
      'asha@example.com'
    );
  });

  it('returns null for an unknown id', () => {
    expect(repository.findById('missing')).toBeNull();
  });

  it('updates the session status', () => {
    repository.create(makeRecord());

    const updated = repository.updateStatus('session-1', 'submitted');

    expect(updated?.status).toBe('submitted');
    expect(repository.findById('session-1')?.status).toBe('submitted');
  });

  it('keeps the other fields when it updates the status', () => {
    repository.create(makeRecord());

    repository.updateStatus('session-1', 'expired');

    const session = repository.findById('session-1');

    expect(session?.startedAt).toBe(STARTED_AT);
    expect(session?.expiresAt).toBe(EXPIRES_AT);
    expect(session?.candidateName).toBe('Asha Rao');
  });

  it('returns null when it updates an unknown session', () => {
    expect(repository.updateStatus('missing', 'expired')).toBeNull();
  });

  it('returns null when a session has no draft', () => {
    repository.create(makeRecord());

    expect(repository.findDraft('session-1')).toBeNull();
    expect(repository.findDraft('missing')).toBeNull();
  });

  it('saves and reads the latest draft', () => {
    repository.create(makeRecord());

    const saved = repository.saveDraft(
      'session-1',
      'const answer = 42;',
      'python',
      '2026-12-12T10:05:00.000Z'
    );

    expect(saved?.expiresAt).toBe(EXPIRES_AT);
    expect(repository.findDraft('session-1')).toEqual({
      code: 'const answer = 42;',
      language: 'python',
      updatedAt: '2026-12-12T10:05:00.000Z',
    });
  });

  it('keeps the expiry unchanged when it saves a draft', () => {
    repository.create(makeRecord());

    repository.saveDraft(
      'session-1',
      'draft code',
      'javascript',
      '2026-12-12T10:05:00.000Z'
    );

    const row = database
      .prepare('SELECT expires_at, draft_code FROM sessions WHERE id = ?')
      .get('session-1') as { expires_at: string; draft_code: string };

    expect(row.expires_at).toBe(EXPIRES_AT);
    expect(row.draft_code).toBe('draft code');
  });

  it('stores an empty draft', () => {
    repository.create(makeRecord());

    expect(
      repository.saveDraft(
        'session-1',
        '',
        'cpp',
        '2026-12-12T10:05:00.000Z'
      )
    ).not.toBeNull();
    expect(repository.findDraft('session-1')?.code).toBe('');
  });

  it('returns null when it saves a draft for an unknown session', () => {
    expect(
      repository.saveDraft(
        'missing',
        'code',
        'javascript',
        '2026-12-12T10:05:00.000Z'
      )
    ).toBeNull();
  });

  it('does not save a draft for a submitted session', () => {
    repository.create(makeRecord());
    repository.updateStatus('session-1', 'submitted');

    expect(
      repository.saveDraft(
        'session-1',
        'late code',
        'javascript',
        '2026-12-12T10:05:00.000Z'
      )
    ).toBeNull();
    expect(repository.findDraft('session-1')).toBeNull();
  });

  it('keeps quotes and SQL text in the data', () => {
    const name = "Robert'); DROP TABLE sessions;--";

    repository.create(makeRecord({ candidateName: name }));

    expect(repository.findById('session-1')?.candidateName).toBe(name);

    const table = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sessions'"
      )
      .get();

    expect(table).toBeDefined();
  });

  it('rejects a duplicate session id', () => {
    repository.create(makeRecord());

    expect(() => repository.create(makeRecord())).toThrow();
  });

  it('rejects a duplicate token hash', () => {
    repository.create(makeRecord());

    expect(() =>
      repository.create(makeRecord({ id: 'session-2' }))
    ).toThrow();
  });
});

describe('session schema migration', () => {
  it('adds the token hash column to an older database', () => {
    const database = new Database(':memory:');

    database.exec(`
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        candidate_name TEXT NOT NULL,
        candidate_email TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'in_progress'
          CHECK (status IN ('in_progress', 'submitted', 'expired')),
        started_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        submitted_at TEXT,
        score INTEGER CHECK (score BETWEEN 0 AND 100),
        reviewer_note TEXT,
        flagged_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    initializeDatabase(database);

    const columns = database
      .prepare('PRAGMA table_info(sessions)')
      .all()
      .map((column) => (column as { name: string }).name);

    expect(columns).toContain('candidate_token_hash');
    expect(columns).toContain('draft_code');
    expect(columns).toContain('draft_updated_at');

    const repository = createSessionRepository(database);
    const session = repository.create(makeRecord({ id: 'migrated-session' }));

    expect(session.id).toBe('migrated-session');

    database.close();
  });
});
