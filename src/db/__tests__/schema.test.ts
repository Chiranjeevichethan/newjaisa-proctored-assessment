
import { describe, it, expect, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { initializeDatabase } from '../schema';

describe('Database schema', () => {
  let testDb: Database.Database;

  afterEach(() => {
    testDb?.close();
  });

  it('should create all required tables', () => {
    testDb = new Database(':memory:');

    initializeDatabase(testDb);

    const tables = testDb
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'table'
         ORDER BY name`
      )
      .all()
      .map((row) => (row as { name: string }).name);

    expect(tables).toContain('sessions');
    expect(tables).toContain('events');
    expect(tables).toContain('submissions');
    expect(tables).toContain('proctoring_policy');
  });

  it('should store a submission reason and allow NULL for older rows', () => {
    testDb = new Database(':memory:');

    initializeDatabase(testDb);

    const columns = testDb
      .prepare('PRAGMA table_info(submissions)')
      .all()
      .map((row) => (row as { name: string }).name);

    expect(columns).toContain('submission_reason');

    const tableSql = testDb
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'submissions'"
      )
      .get() as { sql: string };

    expect(tableSql.sql).toContain("'tab_policy'");
  });

  it('should migrate an older submissions table safely', () => {
    testDb = new Database(':memory:');
    initializeDatabase(testDb);

    testDb.exec('DROP TABLE submissions');
    testDb.exec(`
      CREATE TABLE submissions (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL UNIQUE,
        code TEXT NOT NULL,
        language TEXT NOT NULL DEFAULT 'javascript',
        submitted_at TEXT NOT NULL
      )
    `);
    testDb
      .prepare(
        `INSERT INTO submissions (id, session_id, code, submitted_at)
         VALUES ('old', 'session-old', 'legacy code', '2026-12-12T10:00:00.000Z')`
      )
      .run();

    initializeDatabase(testDb);
    initializeDatabase(testDb);

    const columns = testDb
      .prepare('PRAGMA table_info(submissions)')
      .all()
      .map((row) => (row as { name: string }).name);
    const legacy = testDb
      .prepare(
        `SELECT submission_reason FROM submissions WHERE id = 'old'`
      )
      .get() as { submission_reason: string | null };

    expect(columns).toContain('submission_reason');
    expect(legacy.submission_reason).toBeNull();
  });

  it('should store a draft language on sessions', () => {
    testDb = new Database(':memory:');

    initializeDatabase(testDb);

    const columns = testDb
      .prepare('PRAGMA table_info(sessions)')
      .all()
      .map((row) => (row as { name: string }).name);

    expect(columns).toContain('draft_language');
  });

  it('should create the required indexes', () => {
    testDb = new Database(':memory:');

    initializeDatabase(testDb);

    const indexes = testDb
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'index'
         ORDER BY name`
      )
      .all()
      .map((row) => (row as { name: string }).name);

    expect(indexes).toContain('idx_events_session_timestamp');
    expect(indexes).toContain('idx_sessions_status');
  });
});
