import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { initializeDatabase } from '../schema';
import {
  createQuestionRepository,
  type QuestionRepository,
} from '../repositories/question-repository';
import { DEFAULT_QUESTION_VERSION_ID } from '@/lib/questions/default-question';
import type { QuestionInput } from '@/lib/questions/validation';

function makeInput(overrides: Partial<QuestionInput> = {}): QuestionInput {
  return {
    title: 'Two sum',
    description: 'Read numbers and print their sum.',
    difficulty: 'easy',
    constraints: ['Use standard input.', 'Print one integer.'],
    timeLimitSeconds: 600,
    languages: ['python', 'javascript'],
    starterCode: { python: 'a, b = map(int, input().split())' },
    examples: [{ input: '1 2', output: '3' }],
    hiddenTestCases: [
      { input: '2 3', expectedOutput: '5' },
      { input: '10 20', expectedOutput: '30' },
    ],
    ...overrides,
  };
}

describe('question repository', () => {
  let database: Database.Database;
  let repository: QuestionRepository;

  beforeEach(() => {
    database = new Database(':memory:');
    initializeDatabase(database);
    repository = createQuestionRepository(database);
  });

  afterEach(() => {
    database.close();
  });

  it('seeds one published question', () => {
    const questions = repository.list();

    expect(questions).toHaveLength(1);
    expect(questions[0]?.status).toBe('published');
    expect(repository.findAssignableQuestion()?.versionId).toBe(
      DEFAULT_QUESTION_VERSION_ID
    );
  });

  it('creates a draft question with version 1', () => {
    const created = repository.create(makeInput(), '2026-12-12T10:00:00.000Z');

    expect(created.summary.status).toBe('draft');
    expect(created.summary.versionNumber).toBe(1);
    expect(created.currentVersion.title).toBe('Two sum');
    expect(created.currentVersion.hiddenTestCases).toHaveLength(2);
    expect(created.currentVersion.examples).toEqual([
      { input: '1 2', output: '3' },
    ]);
  });

  it('edits a draft in place without a new version', () => {
    const created = repository.create(makeInput());

    const updated = repository.update(
      created.summary.id,
      makeInput({ title: 'Two sum (draft)' }),
      '2026-12-12T11:00:00.000Z'
    );

    expect(updated?.summary.versionNumber).toBe(1);
    expect(updated?.summary.versionCount).toBe(1);
    expect(updated?.currentVersion.title).toBe('Two sum (draft)');
  });

  it('creates a new version when a published question is edited', () => {
    const created = repository.create(makeInput());
    repository.setPublished(created.summary.id, true);

    const updated = repository.update(
      created.summary.id,
      makeInput({ title: 'Two sum v2' })
    );

    expect(updated?.summary.versionNumber).toBe(2);
    expect(updated?.summary.versionCount).toBe(2);
    expect(updated?.currentVersion.title).toBe('Two sum v2');

    const original = repository.findVersionById(created.currentVersion.id);

    expect(original?.title).toBe('Two sum');
  });

  it('keeps a version that a session uses unchanged', () => {
    const created = repository.create(makeInput());

    database
      .prepare(
        `INSERT INTO sessions (
           id, candidate_name, candidate_email, started_at, expires_at,
           question_version_id
         ) VALUES (?, 'Asha Rao', 'asha@example.com', ?, ?, ?)`
      )
      .run(
        randomUUID(),
        '2026-12-12T10:00:00.000Z',
        '2026-12-12T10:10:00.000Z',
        created.currentVersion.id
      );

    const updated = repository.update(
      created.summary.id,
      makeInput({ title: 'Changed after assignment' })
    );

    expect(updated?.summary.versionNumber).toBe(2);
    expect(repository.findVersionById(created.currentVersion.id)?.title).toBe(
      'Two sum'
    );
    expect(updated?.summary.assignedSessionCount).toBe(0);
  });

  it('returns the exact assigned question version for a session', () => {
    const created = repository.create(makeInput());
    repository.setPublished(created.summary.id, true);
    const sessionId = randomUUID();

    database
      .prepare(
        `INSERT INTO sessions (
           id, candidate_name, candidate_email, started_at, expires_at,
           question_version_id
         ) VALUES (?, 'Asha Rao', 'asha@example.com', ?, ?, ?)`
      )
      .run(
        sessionId,
        '2026-12-12T10:00:00.000Z',
        '2026-12-12T10:10:00.000Z',
        created.currentVersion.id
      );

    repository.update(
      created.summary.id,
      makeInput({ title: 'Newer version' })
    );

    const assigned = repository.findQuestionForSession(sessionId);

    expect(assigned?.title).toBe('Two sum');
    expect(assigned?.versionId).toBe(created.currentVersion.id);
  });

  it('never puts hidden tests on a candidate question', () => {
    const created = repository.create(makeInput());
    repository.setPublished(created.summary.id, true);

    const assignable = repository.findAssignableQuestion();

    expect(assignable).not.toBeNull();
    expect(assignable).not.toHaveProperty('hiddenTestCases');
    expect(JSON.stringify(assignable)).not.toContain('expectedOutput');
    expect(JSON.stringify(assignable)).not.toContain('2 3');
  });

  it('unpublishing removes the question from new assignments', () => {
    const created = repository.create(makeInput());
    repository.setPublished(created.summary.id, true);
    repository.setPublished(created.summary.id, false);

    const assignable = repository.findAssignableQuestion();

    expect(assignable?.questionId).not.toBe(created.summary.id);
    expect(repository.findById(created.summary.id)?.summary.status).toBe(
      'unpublished'
    );
  });

  it('returns null for unknown questions and versions', () => {
    expect(repository.findById('missing')).toBeNull();
    expect(repository.update('missing', makeInput())).toBeNull();
    expect(repository.setPublished('missing', true)).toBeNull();
    expect(repository.findVersionById('missing')).toBeNull();
  });
});
