import type Database from 'better-sqlite3';
import type {
  EvidenceMimeType,
  ISODateString,
  ProctoringEvidenceEventType,
  ProctoringEvidenceRecord,
} from '@/domain/types';

export interface CreateEvidenceRecord {
  readonly id: string;
  readonly sessionId: string;
  readonly eventType: ProctoringEvidenceEventType;
  readonly capturedAt: ISODateString;
  readonly faceCount: number | null;
  readonly confidence: number | null;
  readonly mimeType: EvidenceMimeType;
  readonly byteSize: number;
  readonly storageKey: string;
  readonly details: Record<string, unknown>;
  readonly expiresAt: ISODateString;
  readonly createdAt: ISODateString;
}

export interface EvidenceRepository {
  create(record: CreateEvidenceRecord): ProctoringEvidenceRecord;
  findById(id: string): ProctoringEvidenceRecord | null;
  findBySessionId(sessionId: string): ProctoringEvidenceRecord[];
  findExpired(nowIso: ISODateString): ProctoringEvidenceRecord[];
  deleteById(id: string): ProctoringEvidenceRecord | null;
  deleteBySessionId(sessionId: string): ProctoringEvidenceRecord[];
  deleteByIds(ids: readonly string[]): number;
}

interface EvidenceRow {
  readonly id: string;
  readonly session_id: string;
  readonly event_type: string;
  readonly captured_at: string;
  readonly face_count: number | null;
  readonly confidence: number | null;
  readonly mime_type: string;
  readonly byte_size: number;
  readonly storage_key: string;
  readonly details: string;
  readonly expires_at: string;
  readonly created_at: string;
}

function toRecord(row: EvidenceRow): ProctoringEvidenceRecord {
  let parsedDetails: Record<string, unknown> = {};

  try {
    const parsed = JSON.parse(row.details) as unknown;

    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      parsedDetails = parsed as Record<string, unknown>;
    }
  } catch {
    parsedDetails = {};
  }

  return {
    id: row.id,
    sessionId: row.session_id,
    eventType: row.event_type as ProctoringEvidenceEventType,
    capturedAt: row.captured_at,
    faceCount: row.face_count,
    confidence: row.confidence,
    mimeType: row.mime_type as EvidenceMimeType,
    byteSize: row.byte_size,
    storageKey: row.storage_key,
    details: parsedDetails,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

export function createEvidenceRepository(
  database: Database.Database
): EvidenceRepository {
  const insertStmt = database.prepare(`
    INSERT INTO proctoring_evidence (
      id,
      session_id,
      event_type,
      captured_at,
      face_count,
      confidence,
      mime_type,
      byte_size,
      storage_key,
      details,
      expires_at,
      created_at
    ) VALUES (
      @id,
      @sessionId,
      @eventType,
      @capturedAt,
      @faceCount,
      @confidence,
      @mimeType,
      @byteSize,
      @storageKey,
      @details,
      @expiresAt,
      @createdAt
    )
  `);

  const selectByIdStmt = database.prepare(`
    SELECT id, session_id, event_type, captured_at, face_count, confidence,
           mime_type, byte_size, storage_key, details, expires_at, created_at
    FROM proctoring_evidence
    WHERE id = ?
  `);

  const selectBySessionStmt = database.prepare(`
    SELECT id, session_id, event_type, captured_at, face_count, confidence,
           mime_type, byte_size, storage_key, details, expires_at, created_at
    FROM proctoring_evidence
    WHERE session_id = ?
    ORDER BY captured_at ASC, rowid ASC
  `);

  const selectExpiredStmt = database.prepare(`
    SELECT id, session_id, event_type, captured_at, face_count, confidence,
           mime_type, byte_size, storage_key, details, expires_at, created_at
    FROM proctoring_evidence
    WHERE expires_at <= ?
    ORDER BY expires_at ASC
  `);

  const deleteByIdStmt = database.prepare(`
    DELETE FROM proctoring_evidence
    WHERE id = ?
  `);

  const deleteBySessionStmt = database.prepare(`
    DELETE FROM proctoring_evidence
    WHERE session_id = ?
  `);

  return {
    create(record) {
      insertStmt.run({
        id: record.id,
        sessionId: record.sessionId,
        eventType: record.eventType,
        capturedAt: record.capturedAt,
        faceCount: record.faceCount,
        confidence: record.confidence,
        mimeType: record.mimeType,
        byteSize: record.byteSize,
        storageKey: record.storageKey,
        details: JSON.stringify(record.details),
        expiresAt: record.expiresAt,
        createdAt: record.createdAt,
      });

      const created = selectByIdStmt.get(record.id) as EvidenceRow | undefined;

      if (created === undefined) {
        throw new Error('Evidence row was not found after insert');
      }

      return toRecord(created);
    },

    findById(id) {
      const row = selectByIdStmt.get(id) as EvidenceRow | undefined;

      return row === undefined ? null : toRecord(row);
    },

    findBySessionId(sessionId) {
      const rows = selectBySessionStmt.all(sessionId) as EvidenceRow[];

      return rows.map(toRecord);
    },

    findExpired(nowIso) {
      const rows = selectExpiredStmt.all(nowIso) as EvidenceRow[];

      return rows.map(toRecord);
    },

    deleteById(id) {
      const existing = this.findById(id);

      if (existing === null) {
        return null;
      }

      deleteByIdStmt.run(id);
      return existing;
    },

    deleteBySessionId(sessionId) {
      const existing = this.findBySessionId(sessionId);

      if (existing.length === 0) {
        return [];
      }

      deleteBySessionStmt.run(sessionId);
      return existing;
    },

    deleteByIds(ids) {
      if (ids.length === 0) {
        return 0;
      }

      const deleteAll = database.transaction((targetIds: readonly string[]) => {
        let deleted = 0;

        for (const id of targetIds) {
          const result = deleteByIdStmt.run(id);
          deleted += result.changes;
        }

        return deleted;
      });

      return deleteAll(ids);
    },
  };
}
