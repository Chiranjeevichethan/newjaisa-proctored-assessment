import Database from 'better-sqlite3';
import type { Judge0RunResult } from '@/lib/judge0/types';
import {
  formatSqlTable,
  type SqlCell,
  type SqlTableResult,
} from './compare';

export const MAX_SQL_ROWS = 500;

const FORBIDDEN_SQL_PATTERNS: readonly {
  readonly pattern: RegExp;
  readonly label: string;
}[] = [
  { pattern: /\bATTACH\b/i, label: 'ATTACH' },
  { pattern: /\bDETACH\b/i, label: 'DETACH' },
  { pattern: /\bPRAGMA\b/i, label: 'PRAGMA' },
  { pattern: /\bVACUUM\b/i, label: 'VACUUM' },
  { pattern: /\bLOAD_EXTENSION\b/i, label: 'load_extension' },
];

/**
 * Strips SQL comments and string literals before scanning for disallowed
 * engine-level statements like ATTACH or PRAGMA.
 */
function stripSqlLiteralsAndComments(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:""|[^"])*"/g, '""');
}

export function validateCandidateSql(sql: string): string | null {
  const trimmed = sql.trim();

  if (trimmed.length === 0) {
    return 'Write a SQL query first.';
  }

  const sanitized = stripSqlLiteralsAndComments(trimmed);

  for (const rule of FORBIDDEN_SQL_PATTERNS) {
    if (rule.pattern.test(sanitized)) {
      return `SQL statement "${rule.label}" is not allowed in the assessment sandbox.`;
    }
  }

  return null;
}

export interface SqlExecutionOutcome {
  readonly run: Judge0RunResult;
  readonly table: SqlTableResult | null;
}

function toSqlCell(value: unknown): SqlCell {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'number' || typeof value === 'string') {
    return value;
  }

  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }

  if (typeof value === 'bigint') {
    return Number(value);
  }

  return String(value);
}

/**
 * Executes candidate SQL inside a fresh, ephemeral in-memory SQLite database.
 * It never touches `data/assessment.db` or any filesystem path.
 */
export function executeIsolatedSql(input: {
  readonly schemaSql: string;
  readonly seedSql: string;
  readonly candidateSql: string;
}): SqlExecutionOutcome {
  const validationError = validateCandidateSql(input.candidateSql);

  if (validationError !== null) {
    return {
      table: null,
      run: {
        status: 'runtime_error',
        statusId: null,
        stdout: '',
        stderr: validationError,
        compileOutput: '',
        timeMs: 0,
        memoryKb: null,
        message: validationError,
      },
    };
  }

  const startedMs = performance.now();
  const memDb = new Database(':memory:');

  try {
    memDb.unsafeMode(false);
    memDb.pragma('trusted_schema = OFF');

    if (input.schemaSql.trim().length > 0) {
      memDb.exec(input.schemaSql);
    }

    if (input.seedSql.trim().length > 0) {
      memDb.exec(input.seedSql);
    }

    // Split multiple statements if a candidate ends with a semicolon or runs
    // setup + final SELECT; only the final statement's result set is captured.
    const statements = input.candidateSql
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);

    if (statements.length === 0) {
      const msg = 'Write a SQL query first.';
      return {
        table: null,
        run: {
          status: 'runtime_error',
          statusId: null,
          stdout: '',
          stderr: msg,
          compileOutput: '',
          timeMs: 0,
          memoryKb: null,
          message: msg,
        },
      };
    }

    for (let i = 0; i < statements.length - 1; i += 1) {
      memDb.exec(statements[i]);
    }

    const finalSql = statements[statements.length - 1];
    const stmt = memDb.prepare(finalSql);

    let table: SqlTableResult;

    if (stmt.reader) {
      const columns = stmt.columns().map((col) => col.name);
      const rawRows = stmt.raw(true).all() as unknown[][];
      const limitedRows = rawRows
        .slice(0, MAX_SQL_ROWS)
        .map((row) => row.map(toSqlCell));

      table = { columns, rows: limitedRows };
    } else {
      stmt.run();
      table = { columns: [], rows: [] };
    }

    const elapsedMs = Math.max(1, Math.round(performance.now() - startedMs));

    return {
      table,
      run: {
        status: 'accepted',
        statusId: 3,
        stdout: formatSqlTable(table),
        stderr: '',
        compileOutput: '',
        timeMs: elapsedMs,
        memoryKb: null,
        message: null,
      },
    };
  } catch (error) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - startedMs));
    const message =
      error instanceof Error ? error.message : 'SQL execution failed.';

    return {
      table: null,
      run: {
        status: 'runtime_error',
        statusId: 11,
        stdout: '',
        stderr: message,
        compileOutput: '',
        timeMs: elapsedMs,
        memoryKb: null,
        message,
      },
    };
  } finally {
    memDb.close();
  }
}
