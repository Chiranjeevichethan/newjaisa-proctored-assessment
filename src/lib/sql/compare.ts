export type SqlCell = string | number | boolean | null;

export interface SqlTableResult {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly SqlCell[])[];
}

function normalizeCell(value: unknown): SqlCell {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return String(value);
    }
    return Object.is(value, -0) ? 0 : value;
  }

  if (typeof value === 'bigint') {
    return Number(value);
  }

  return String(value).trim();
}

function parsePipeCell(raw: string): SqlCell {
  const trimmed = raw.trim();

  if (trimmed.length === 0 || trimmed.toUpperCase() === 'NULL') {
    return null;
  }

  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) {
      return num;
    }
  }

  return trimmed;
}

/**
 * Parses expected SQL output in any of three canonical formats:
 * 1. JSON array of row objects: `[{"id":1,"name":"Asha"}]`
 * 2. JSON object: `{"columns":["id","name"],"rows":[[1,"Asha"]]}`
 * 3. Pipe-delimited table with header row:
 *    `id | name\n1 | Asha`
 */
export function parseExpectedSqlResult(raw: string): SqlTableResult | null {
  const trimmed = raw.trim();

  if (trimmed.length === 0) {
    return null;
  }

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;

      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          return { columns: [], rows: [] };
        }

        const first = parsed[0];
        if (
          typeof first === 'object' &&
          first !== null &&
          !Array.isArray(first)
        ) {
          const columns = Object.keys(first);
          const rows = parsed.map((row) => {
            const obj =
              typeof row === 'object' && row !== null
                ? (row as Record<string, unknown>)
                : {};
            return columns.map((col) => normalizeCell(obj[col]));
          });
          return { columns, rows };
        }
      }

      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        const obj = parsed as { columns?: unknown; rows?: unknown };
        if (Array.isArray(obj.columns) && Array.isArray(obj.rows)) {
          const columns = obj.columns.map((c) => String(c).trim());
          const rows = obj.rows.map((r) =>
            Array.isArray(r) ? r.map(normalizeCell) : []
          );
          return { columns, rows };
        }
      }
    } catch {
      return null;
    }
  }

  const lines = trimmed
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^[-\s|+]+$/.test(line));

  if (lines.length === 0) {
    return null;
  }

  const splitRow = (line: string): string[] => {
    const cleaned = line.replace(/^\|/, '').replace(/\|$/, '');
    return cleaned.split('|').map((cell) => cell.trim());
  };

  const columns = splitRow(lines[0]);
  const rows = lines
    .slice(1)
    .map((line) => splitRow(line).map(parsePipeCell));

  return { columns, rows };
}

export function compareSqlResults(
  actual: SqlTableResult,
  expectedRaw: string
): boolean {
  const expected = parseExpectedSqlResult(expectedRaw);

  if (expected === null) {
    return false;
  }

  if (expected.columns.length === 0 && expected.rows.length === 0) {
    return actual.rows.length === 0;
  }

  if (actual.columns.length !== expected.columns.length) {
    return false;
  }

  for (let i = 0; i < actual.columns.length; i += 1) {
    if (
      actual.columns[i].trim().toLowerCase() !==
      expected.columns[i].trim().toLowerCase()
    ) {
      return false;
    }
  }

  if (actual.rows.length !== expected.rows.length) {
    return false;
  }

  for (let r = 0; r < actual.rows.length; r += 1) {
    const actualRow = actual.rows[r];
    const expectedRow = expected.rows[r];

    if (actualRow.length !== expectedRow.length) {
      return false;
    }

    for (let c = 0; c < actualRow.length; c += 1) {
      if (normalizeCell(actualRow[c]) !== normalizeCell(expectedRow[c])) {
        return false;
      }
    }
  }

  return true;
}

export function formatSqlTable(result: SqlTableResult): string {
  if (result.columns.length === 0) {
    return '(0 columns)';
  }

  const header = result.columns.join(' | ');
  const separator = result.columns.map((c) => '-'.repeat(Math.max(3, c.length))).join('-|-');
  const body = result.rows.map((row) =>
    row.map((cell) => (cell === null ? 'NULL' : String(cell))).join(' | ')
  );

  return [header, separator, ...body].join('\n');
}
