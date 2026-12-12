import type Database from 'better-sqlite3';
import type {
  ISODateString,
  TelemetryEvent,
  TelemetryEventType,
} from '@/domain/types';

export interface CreateEventRecord {
  readonly id: string;
  readonly sessionId: string;
  readonly type: TelemetryEventType;
  readonly timestamp: ISODateString;
  readonly metadata: Record<string, unknown>;
}

export interface CreatedEvent {
  readonly event: TelemetryEvent;
  /** True when an event with this id was already stored. */
  readonly duplicate: boolean;
}

export interface EventRepository {
  create(record: CreateEventRecord): CreatedEvent;
  findBySessionId(sessionId: string): TelemetryEvent[];
  /** Every event, oldest first. Used by the reviewer roster. */
  findAll(): TelemetryEvent[];
}

interface EventRow {
  readonly id: string;
  readonly session_id: string;
  readonly event_type: string;
  readonly event_timestamp: string;
  readonly metadata: string;
}

function toEvent(row: EventRow): TelemetryEvent {
  return {
    id: row.id,
    sessionId: row.session_id,
    type: row.event_type as TelemetryEventType,
    timestamp: row.event_timestamp,
    metadata: JSON.parse(row.metadata) as Record<string, unknown>,
  } as TelemetryEvent;
}

/**
 * SQL access for telemetry events. Event ids are composite
 * (`sessionId:clientEventId`), so a client retry with the same id is ignored
 * and can never land in another candidate's session.
 */
export function createEventRepository(
  database: Database.Database
): EventRepository {
  const insertEvent = database.prepare(`
    INSERT OR IGNORE INTO events (
      id,
      session_id,
      event_type,
      event_timestamp,
      metadata
    ) VALUES (
      @id,
      @sessionId,
      @type,
      @timestamp,
      @metadata
    )
  `);

  const selectEventById = database.prepare(`
    SELECT id, session_id, event_type, event_timestamp, metadata
    FROM events
    WHERE id = ?
  `);

  const selectEventsBySession = database.prepare(`
    SELECT id, session_id, event_type, event_timestamp, metadata
    FROM events
    WHERE session_id = ?
    ORDER BY event_timestamp ASC, rowid ASC
  `);

  const selectAllEvents = database.prepare(`
    SELECT id, session_id, event_type, event_timestamp, metadata
    FROM events
    ORDER BY event_timestamp ASC, rowid ASC
  `);

  return {
    create(record) {
      const result = insertEvent.run({
        id: record.id,
        sessionId: record.sessionId,
        type: record.type,
        timestamp: record.timestamp,
        metadata: JSON.stringify(record.metadata),
      });

      const row = selectEventById.get(record.id) as EventRow | undefined;

      if (row === undefined) {
        throw new Error('Event was not found after insert');
      }

      return { event: toEvent(row), duplicate: result.changes === 0 };
    },

    findBySessionId(sessionId) {
      const rows = selectEventsBySession.all(sessionId) as EventRow[];

      return rows.map(toEvent);
    },

    findAll() {
      const rows = selectAllEvents.all() as EventRow[];

      return rows.map(toEvent);
    },
  };
}
