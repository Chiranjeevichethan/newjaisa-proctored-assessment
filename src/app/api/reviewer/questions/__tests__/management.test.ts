import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';

vi.mock('@/db', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { initializeDatabase } = await import('@/db/schema');
  const database = new Database(':memory:');
  initializeDatabase(database);
  return { db: database };
});

import { db } from '@/db';
import { createQuestionRepository } from '@/db/repositories/question-repository';
import { createSessionRepository } from '@/db/repositories/session-repository';
import { createSubmissionRepository } from '@/db/repositories/submission-repository';
import { evaluateStoredSubmission } from '@/lib/evaluation/evaluate-submission';
import { hashCandidateToken } from '@/lib/server/candidate-token';
import {
  createReviewerSessionToken,
  REVIEWER_SESSION_COOKIE,
} from '@/lib/server/reviewer-auth';
import { CANDIDATE_TOKEN_COOKIE } from '@/lib/server/session-cookie';
import { POST as createQuestion } from '../route';
import {
  DELETE as deleteQuestion,
  GET as getQuestion,
  PUT as updateQuestion,
} from '../[questionId]/route';
import { POST as assignQuestion } from '../[questionId]/assign/route';
import { GET as getCandidateSession } from '@/app/api/sessions/[sessionId]/route';
import { POST as runCandidateCode } from '@/app/api/sessions/run/route';

const SECRET = 'question-mgmt-secret-0123456789';

function reviewerCookie(): string {
  return `${REVIEWER_SESSION_COOKIE}=${createReviewerSessionToken(SECRET).token}`;
}

const SQL_QUESTION_PAYLOAD = {
  title: 'Department Salary Totals',
  description: 'Return total salary per department ordered descending.',
  difficulty: 'medium',
  topic: 'SQL Aggregation',
  inputFormat: 'Tables: departments, employees',
  outputFormat: 'Columns: department, total_salary',
  sqlSchema:
    'CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE employees (id INTEGER PRIMARY KEY, department_id INTEGER, salary INTEGER);',
  sqlSampleData:
    "INSERT INTO departments VALUES (1, 'Eng'), (2, 'QA'); INSERT INTO employees VALUES (1, 1, 100), (2, 2, 60);",
  constraints: ['Order by total_salary DESC'],
  timeLimitSeconds: 900,
  languages: ['sql'],
  starterCode: {
    sql: 'SELECT d.name AS department, SUM(e.salary) AS total_salary FROM departments d JOIN employees e ON e.department_id = d.id GROUP BY d.id, d.name ORDER BY total_salary DESC;',
  },
  examples: [
    {
      input:
        "INSERT INTO departments VALUES (1, 'Eng'), (2, 'QA'); INSERT INTO employees VALUES (1, 1, 100), (2, 2, 60);",
      output: 'department | total_salary\nEng | 100\nQA | 60',
    },
  ],
  hiddenTestCases: [
    {
      input:
        "INSERT INTO departments VALUES (1, 'Sales'), (2, 'Ops'); INSERT INTO employees VALUES (1, 1, 300), (2, 1, 200), (3, 2, 150);",
      expectedOutput: JSON.stringify([
        { department: 'Sales', total_salary: 500 },
        { department: 'Ops', total_salary: 150 },
      ]),
    },
  ],
};

describe('Question management, SQL support & hidden test security', () => {
  beforeAll(() => {
    process.env.REVIEWER_ACCESS_SECRET = SECRET;
  });

  afterAll(() => {
    delete process.env.REVIEWER_ACCESS_SECRET;
  });

  beforeEach(() => {
    db.exec(
      'DELETE FROM evaluation_cases; DELETE FROM evaluations; DELETE FROM submissions; DELETE FROM sessions; DELETE FROM question_test_cases; DELETE FROM question_examples; DELETE FROM question_versions; DELETE FROM questions;'
    );
  });

  it('creates, updates, assigns and deletes unassigned questions with role-based auth', async () => {
    const candidateCookie = `${CANDIDATE_TOKEN_COOKIE}=not-a-reviewer`;

    // Candidate cookie cannot create or read reviewer questions
    const unauthCreate = await createQuestion(
      new Request('http://localhost/api/reviewer/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: candidateCookie },
        body: JSON.stringify(SQL_QUESTION_PAYLOAD),
      })
    );
    expect(unauthCreate.status).toBe(401);

    // Reviewer creates SQL question
    const createRes = await createQuestion(
      new Request('http://localhost/api/reviewer/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: reviewerCookie() },
        body: JSON.stringify(SQL_QUESTION_PAYLOAD),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    const qId = created.summary.id as string;
    expect(created.summary.topic).toBe('SQL Aggregation');
    expect(created.summary.exampleCount).toBe(1);
    expect(created.summary.hiddenTestCount).toBe(1);
    expect(created.currentVersion.hiddenTestCases).toHaveLength(1);

    // Update topic & assign to assessment
    const updateRes = await updateQuestion(
      new Request(`http://localhost/api/reviewer/questions/${qId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', cookie: reviewerCookie() },
        body: JSON.stringify({
          ...SQL_QUESTION_PAYLOAD,
          topic: 'SQL Joins & Grouping',
        }),
      }),
      { params: Promise.resolve({ questionId: qId }) }
    );
    expect(updateRes.status).toBe(200);
    expect((await updateRes.json()).currentVersion.topic).toBe(
      'SQL Joins & Grouping'
    );

    const assignRes = await assignQuestion(
      new Request(`http://localhost/api/reviewer/questions/${qId}/assign`, {
        method: 'POST',
        headers: { cookie: reviewerCookie() },
      }),
      { params: Promise.resolve({ questionId: qId }) }
    );
    expect(assignRes.status).toBe(200);
    expect((await assignRes.json()).summary.status).toBe('published');

    // Delete unassigned question succeeds
    const deleteRes = await deleteQuestion(
      new Request(`http://localhost/api/reviewer/questions/${qId}`, {
        method: 'DELETE',
        headers: { cookie: reviewerCookie() },
      }),
      { params: Promise.resolve({ questionId: qId }) }
    );
    expect(deleteRes.status).toBe(200);

    const afterDelete = await getQuestion(
      new Request(`http://localhost/api/reviewer/questions/${qId}`, {
        headers: { cookie: reviewerCookie() },
      }),
      { params: Promise.resolve({ questionId: qId }) }
    );
    expect(afterDelete.status).toBe(404);
  });

  it('hides test cases from candidate APIs, blocks deletion of assigned questions, and evaluates SQL in isolation', async () => {
    const repo = createQuestionRepository(db);
    const detail = repo.create(
      SQL_QUESTION_PAYLOAD as Parameters<typeof repo.create>[0]
    );
    repo.assignToAssessment(detail.summary.id);

    const sessionId = randomUUID();
    const candidateToken = 'candidate-sql-token';
    createSessionRepository(db).create({
      id: sessionId,
      candidateName: 'SQL Candidate',
      candidateEmail: 'sql@example.com',
      candidateTokenHash: hashCandidateToken(candidateToken),
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      questionVersionId: detail.summary.versionId,
    });

    // Candidate session response must NEVER contain hiddenTestCases or hidden expected values
    const sessionRes = await getCandidateSession(
      new Request(`http://localhost/api/sessions/${sessionId}`, {
        headers: {
          cookie: `${CANDIDATE_TOKEN_COOKIE}=${candidateToken}`,
        },
      }),
      { params: Promise.resolve({ sessionId }) }
    );
    expect(sessionRes.status).toBe(200);
    const sessionBody = await sessionRes.json();
    expect(sessionBody.question.hiddenTestCases).toBeUndefined();
    expect(JSON.stringify(sessionBody)).not.toContain('Sales');
    expect(sessionBody.question.sqlSchema).toContain('CREATE TABLE departments');

    // Assigned question cannot be deleted (409)
    const blockedDelete = await deleteQuestion(
      new Request(
        `http://localhost/api/reviewer/questions/${detail.summary.id}`,
        {
          method: 'DELETE',
          headers: { cookie: reviewerCookie() },
        }
      ),
      { params: Promise.resolve({ questionId: detail.summary.id }) }
    );
    expect(blockedDelete.status).toBe(409);

    // Candidate can run SQL sample query securely without Judge0
    const runRes = await runCandidateCode(
      new Request('http://localhost/api/sessions/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${CANDIDATE_TOKEN_COOKIE}=${candidateToken}`,
        },
        body: JSON.stringify({
          sessionId,
          language: 'sql',
          code: SQL_QUESTION_PAYLOAD.starterCode.sql,
          stdin: '',
        }),
      })
    );
    expect(runRes.status).toBe(200);
    const runBody = await runRes.json();
    expect(runBody.result.status).toBe('accepted');
    expect(runBody.result.stdout).toContain('Eng | 100');

    // Hidden SQL evaluation passes against hiddenTestCases without leaking expected output
    const submission = createSubmissionRepository(db).createForSession({
      id: randomUUID(),
      sessionId,
      code: SQL_QUESTION_PAYLOAD.starterCode.sql,
      language: 'sql',
      reason: 'manual',
      submittedAt: new Date().toISOString(),
    });
    const evaluation = await evaluateStoredSubmission({
      database: db,
      submission,
    });
    expect(evaluation.status).toBe('completed');
    expect(evaluation.verdict).toBe('passed');
    expect(evaluation.passedCount).toBe(1);
    expect(JSON.stringify(evaluation)).not.toContain('Sales');
  });
});
