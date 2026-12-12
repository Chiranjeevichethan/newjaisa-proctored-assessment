import { describe, it, expect } from 'vitest';
import {
  compareSqlResults,
  formatSqlTable,
  parseExpectedSqlResult,
} from '@/lib/sql/compare';
import { executeIsolatedSql, validateCandidateSql } from '@/lib/sql/executor';

const SCHEMA = `
  CREATE TABLE departments (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL
  );
  CREATE TABLE employees (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    department_id INTEGER NOT NULL,
    salary INTEGER NOT NULL
  );
`;

const SEED = `
  INSERT INTO departments VALUES (1, 'Engineering'), (2, 'QA');
  INSERT INTO employees VALUES
    (1, 'Asha', 1, 90000),
    (2, 'Ravi', 1, 80000),
    (3, 'Meera', 2, 75000);
`;

describe('isolated SQL execution & comparison', () => {
  it('executes real SQL queries against ephemeral in-memory schema and seed data', () => {
    const outcome = executeIsolatedSql({
      schemaSql: SCHEMA,
      seedSql: SEED,
      candidateSql: `
        SELECT d.name AS department, SUM(e.salary) AS total_salary
        FROM departments d
        JOIN employees e ON e.department_id = d.id
        GROUP BY d.id, d.name
        ORDER BY total_salary DESC;
      `,
    });

    expect(outcome.run.status).toBe('accepted');
    expect(outcome.table).toEqual({
      columns: ['department', 'total_salary'],
      rows: [
        ['Engineering', 170000],
        ['QA', 75000],
      ],
    });
    expect(outcome.run.stdout).toContain('Engineering | 170000');
  });

  it('compares query results against JSON and pipe-delimited expected formats', () => {
    const table = {
      columns: ['name', 'salary'],
      rows: [
        ['Asha', 90000],
        ['Meera', 75000],
      ],
    };

    expect(
      compareSqlResults(
        table,
        JSON.stringify([
          { name: 'Asha', salary: 90000 },
          { name: 'Meera', salary: 75000 },
        ])
      )
    ).toBe(true);

    expect(
      compareSqlResults(
        table,
        'name | salary\nAsha | 90000\nMeera | 75000'
      )
    ).toBe(true);

    expect(
      compareSqlResults(
        table,
        'name | salary\nAsha | 90000\nRavi | 80000'
      )
    ).toBe(false);

    expect(parseExpectedSqlResult('')).toBeNull();
    expect(formatSqlTable(table)).toContain('Asha | 90000');
  });

  it('reports SQL syntax and execution errors cleanly', () => {
    const syntax = executeIsolatedSql({
      schemaSql: SCHEMA,
      seedSql: SEED,
      candidateSql: 'SELEC * FROM employees;',
    });
    expect(syntax.run.status).toBe('runtime_error');
    expect(syntax.run.message).toContain('syntax error');

    const missingTable = executeIsolatedSql({
      schemaSql: SCHEMA,
      seedSql: SEED,
      candidateSql: 'SELECT * FROM sessions;',
    });
    expect(missingTable.run.status).toBe('runtime_error');
    expect(missingTable.run.message).toContain('no such table');
  });

  it('blocks ATTACH, PRAGMA, VACUUM and load_extension while keeping runs isolated', () => {
    expect(validateCandidateSql("ATTACH DATABASE 'data/assessment.db' AS prod;")).toContain('ATTACH');
    expect(validateCandidateSql('PRAGMA table_info(sessions);')).toContain('PRAGMA');
    expect(validateCandidateSql('SELECT load_extension("evil");')).toContain('load_extension');

    const blocked = executeIsolatedSql({
      schemaSql: SCHEMA,
      seedSql: SEED,
      candidateSql: "ATTACH DATABASE 'data/assessment.db' AS prod;",
    });
    expect(blocked.run.status).toBe('runtime_error');
    expect(blocked.run.message).toContain('not allowed');

    // Destructive DDL inside an ephemeral DB does not persist to subsequent runs
    executeIsolatedSql({
      schemaSql: SCHEMA,
      seedSql: SEED,
      candidateSql: 'DROP TABLE employees;',
    });
    const nextRun = executeIsolatedSql({
      schemaSql: SCHEMA,
      seedSql: SEED,
      candidateSql: 'SELECT COUNT(*) AS cnt FROM employees;',
    });
    expect(nextRun.run.status).toBe('accepted');
    expect(nextRun.table?.rows).toEqual([[3]]);
  });
});
