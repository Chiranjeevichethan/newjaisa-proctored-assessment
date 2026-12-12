import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { initializeDatabase } from '../schema';
import { createSessionRepository } from '../repositories/session-repository';
import {
  createEventRepository,
  type CreateEventRecord,
  type EventRepository,
} from '../repositories/event-repository';

function makeRecord(
  overrides: Partial<CreateEventRecord> = {}
): CreateEventRecord {
  return {
    id: 'session-1:event-1',
    sessionId: 'session-1',
    type: 'paste',
    timestamp: '2026-12-12T10:01:00.000Z',
    metadata: { length: 12 },
    ...overrides,
  };
}

describe('event repository', () => {
  let database: Database.Database;
  let repository: EventRepository;

  beforeEach(() => {
    database = new Database(':memory:');
    initializeDatabase(database);
    repository = createEventRepository(database);

    const sessions = createSessionRepository(database);

    for (const sessionId of ['session-1', 'session-2']) {
      sessions.create({
        id: sessionId,
        candidateName: 'Asha Rao',
        candidateEmail: 'asha@example.com',
        candidateTokenHash: `${sessionId}-hash`,
        startedAt: '2026-12-12T10:00:00.000Z',
        expiresAt: '2026-12-12T10:15:00.000Z',
      });
    }
  });

  afterEach(() => {
    database.close();
  });

  it('stores an event and returns it', () => {
    const created = repository.create(makeRecord());

    expect(created.duplicate).toBe(false);
    expect(created.event).toEqual({
      id: 'session-1:event-1',
      sessionId: 'session-1',
      type: 'paste',
      timestamp: '2026-12-12T10:01:00.000Z',
      metadata: { length: 12 },
    });
  });

  it('ignores a duplicate event id', () => {
    repository.create(makeRecord());

    const second = repository.create(
      makeRecord({ metadata: { length: 999 } })
    );

    expect(second.duplicate).toBe(true);
    expect(second.event.metadata).toEqual({ length: 12 });
    expect(repository.findBySessionId('session-1')).toHaveLength(1);
  });

  it('keeps event ids apart across sessions', () => {
    repository.create(makeRecord({ id: 'session-1:event-1' }));
    repository.create(
      makeRecord({ id: 'session-2:event-1', sessionId: 'session-2' })
    );

    expect(repository.findBySessionId('session-1')).toHaveLength(1);
    expect(repository.findBySessionId('session-2')).toHaveLength(1);
  });

  it('returns events in time order', () => {
    repository.create(
      makeRecord({ id: 'later', timestamp: '2026-12-12T10:05:00.000Z' })
    );
    repository.create(
      makeRecord({ id: 'earlier', timestamp: '2026-12-12T10:01:00.000Z' })
    );

    expect(repository.findBySessionId('session-1').map((event) => event.id)).toEqual(
      ['earlier', 'later']
    );
  });

  it('returns an empty list for an unknown session', () => {
    expect(repository.findBySessionId('missing')).toEqual([]);
  });

  it('stores metadata as JSON and reads it back', () => {
    repository.create(
      makeRecord({ type: 'snapshot', metadata: { codeLength: 42 } })
    );

    const [event] = repository.findBySessionId('session-1');

    expect(event?.metadata).toEqual({ codeLength: 42 });
  });
});
