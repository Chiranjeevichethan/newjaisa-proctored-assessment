import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { PROGRAMMING_LANGUAGES } from '@/domain/constants';
import type {
  CandidateQuestion,
  QuestionDifficulty,
  QuestionExample,
  QuestionStatus,
  QuestionSummary,
  QuestionTestCase,
  QuestionVersionContent,
  ReviewerQuestionVersion,
} from '@/domain/questions';
import type { SubmissionLanguage } from '@/domain/types';
import type { QuestionInput } from '@/lib/questions/validation';

const ANSWER_LANGUAGES = PROGRAMMING_LANGUAGES as readonly string[];

interface QuestionRow {
  readonly id: string;
  readonly status: string;
  readonly current_version_id: string;
  readonly created_at: string;
  readonly updated_at: string;
}

interface QuestionVersionRow {
  readonly id: string;
  readonly question_id: string;
  readonly version_number: number;
  readonly title: string;
  readonly description: string;
  readonly difficulty: string;
  readonly topic: string;
  readonly input_format: string;
  readonly output_format: string;
  readonly sql_schema: string;
  readonly sql_sample_data: string;
  readonly constraints: string;
  readonly time_limit_seconds: number;
  readonly languages: string;
  readonly starter_code: string;
  readonly created_at: string;
}

export type DeleteQuestionResult =
  | { readonly deleted: true }
  | { readonly deleted: false; readonly reason: 'not_found' | 'assigned' };

export interface ReviewerQuestionDetail {
  readonly summary: QuestionSummary;
  readonly currentVersion: ReviewerQuestionVersion;
}

export interface QuestionRepository {
  create(input: QuestionInput, now?: string): ReviewerQuestionDetail;
  findById(questionId: string): ReviewerQuestionDetail | null;
  list(): QuestionSummary[];
  /**
   * Saves an edit. A published question, or a version that a session already
   * uses, gets a new version. Any other edit changes the current version.
   */
  update(
    questionId: string,
    input: QuestionInput,
    now?: string
  ): ReviewerQuestionDetail | null;
  setPublished(
    questionId: string,
    published: boolean,
    now?: string
  ): ReviewerQuestionDetail | null;
  assignToAssessment(
    questionId: string,
    now?: string
  ): ReviewerQuestionDetail | null;
  delete(questionId: string): DeleteQuestionResult;
  /** The current version of the newest published question, if any. */
  findAssignableQuestion(): CandidateQuestion | null;
  findQuestionForSession(sessionId: string): CandidateQuestion | null;
  findVersionById(versionId: string): ReviewerQuestionVersion | null;
  countSessionsForVersion(versionId: string): number;
}

function parseStringArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;

    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function parseLanguages(value: string): SubmissionLanguage[] {
  const parsed = parseStringArray(value).filter((item) =>
    ANSWER_LANGUAGES.includes(item)
  ) as SubmissionLanguage[];

  return parsed.length > 0 ? parsed : ['javascript'];
}

function parseStarterCode(
  value: string
): Partial<Record<SubmissionLanguage, string>> {
  try {
    const parsed = JSON.parse(value) as unknown;

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }

    const starterCode: Partial<Record<SubmissionLanguage, string>> = {};

    for (const language of PROGRAMMING_LANGUAGES) {
      const entry = (parsed as Record<string, unknown>)[language];

      if (typeof entry === 'string') {
        starterCode[language] = entry;
      }
    }

    return starterCode;
  } catch {
    return {};
  }
}

function toVersionContent(row: QuestionVersionRow): QuestionVersionContent {
  return {
    title: row.title,
    description: row.description,
    difficulty: row.difficulty as QuestionDifficulty,
    topic: row.topic ?? '',
    inputFormat: row.input_format ?? '',
    outputFormat: row.output_format ?? '',
    sqlSchema: row.sql_schema ?? '',
    sqlSampleData: row.sql_sample_data ?? '',
    constraints: parseStringArray(row.constraints),
    timeLimitSeconds: row.time_limit_seconds,
    languages: parseLanguages(row.languages),
    starterCode: parseStarterCode(row.starter_code),
    examples: [],
  };
}

export function createQuestionRepository(
  database: Database.Database
): QuestionRepository {
  const insertQuestion = database.prepare(`
    INSERT INTO questions (id, status, current_version_id, created_at, updated_at)
    VALUES (@id, @status, @versionId, @now, @now)
  `);

  const insertVersion = database.prepare(`
    INSERT INTO question_versions (
      id, question_id, version_number, title, description, difficulty,
      topic, input_format, output_format, sql_schema, sql_sample_data,
      constraints, time_limit_seconds, languages, starter_code, created_at
    ) VALUES (
      @id, @questionId, @versionNumber, @title, @description, @difficulty,
      @topic, @inputFormat, @outputFormat, @sqlSchema, @sqlSampleData,
      @constraints, @timeLimitSeconds, @languages, @starterCode, @now
    )
  `);

  const updateVersion = database.prepare(`
    UPDATE question_versions
    SET title = @title,
        description = @description,
        difficulty = @difficulty,
        topic = @topic,
        input_format = @inputFormat,
        output_format = @outputFormat,
        sql_schema = @sqlSchema,
        sql_sample_data = @sqlSampleData,
        constraints = @constraints,
        time_limit_seconds = @timeLimitSeconds,
        languages = @languages,
        starter_code = @starterCode
    WHERE id = @id
  `);

  const insertExample = database.prepare(`
    INSERT INTO question_examples (id, version_id, position, input, output)
    VALUES (@id, @versionId, @position, @input, @output)
  `);

  const insertTestCase = database.prepare(`
    INSERT INTO question_test_cases (
      id, version_id, position, input, expected_output
    ) VALUES (@id, @versionId, @position, @input, @expectedOutput)
  `);

  const deleteExamples = database.prepare(
    'DELETE FROM question_examples WHERE version_id = ?'
  );
  const deleteTestCases = database.prepare(
    'DELETE FROM question_test_cases WHERE version_id = ?'
  );

  const selectQuestion = database.prepare(
    'SELECT id, status, current_version_id, created_at, updated_at FROM questions WHERE id = ?'
  );

  const selectVersion = database.prepare(`
    SELECT id, question_id, version_number, title, description, difficulty,
           topic, input_format, output_format, sql_schema, sql_sample_data,
           constraints, time_limit_seconds, languages, starter_code, created_at
    FROM question_versions
    WHERE id = ?
  `);

  const selectExamples = database.prepare(`
    SELECT position, input, output
    FROM question_examples
    WHERE version_id = ?
    ORDER BY position ASC
  `);

  const selectTestCases = database.prepare(`
    SELECT position, input, expected_output
    FROM question_test_cases
    WHERE version_id = ?
    ORDER BY position ASC
  `);

  const countVersions = database.prepare(
    'SELECT COUNT(*) AS total FROM question_versions WHERE question_id = ?'
  );

  const countSessionsForVersion = database.prepare(
    'SELECT COUNT(*) AS total FROM sessions WHERE question_version_id = ?'
  );

  const updateCurrentVersion = database.prepare(`
    UPDATE questions
    SET current_version_id = @versionId, updated_at = @now
    WHERE id = @questionId
  `);

  const updateStatus = database.prepare(`
    UPDATE questions
    SET status = @status, updated_at = @now
    WHERE id = @questionId
  `);

  function readExamples(versionId: string): QuestionExample[] {
    const rows = selectExamples.all(versionId) as Array<{
      input: string;
      output: string;
    }>;

    return rows.map((row) => ({ input: row.input, output: row.output }));
  }

  function readTestCases(versionId: string): QuestionTestCase[] {
    const rows = selectTestCases.all(versionId) as Array<{
      position: number;
      input: string;
      expected_output: string;
    }>;

    return rows.map((row) => ({
      position: row.position,
      input: row.input,
      expectedOutput: row.expected_output,
    }));
  }

  function readVersionRow(versionId: string): QuestionVersionRow | null {
    return (
      (selectVersion.get(versionId) as QuestionVersionRow | undefined) ?? null
    );
  }

  function toReviewerVersion(
    row: QuestionVersionRow
  ): ReviewerQuestionVersion {
    return {
      ...toVersionContent(row),
      id: row.id,
      questionId: row.question_id,
      versionNumber: row.version_number,
      createdAt: row.created_at,
      examples: readExamples(row.id),
      hiddenTestCases: readTestCases(row.id),
    };
  }

  function toCandidateQuestion(
    row: QuestionVersionRow
  ): CandidateQuestion {
    return {
      ...toVersionContent(row),
      questionId: row.question_id,
      versionId: row.id,
      versionNumber: row.version_number,
      examples: readExamples(row.id),
    };
  }

  function readSummary(row: QuestionRow): QuestionSummary | null {
    const version = readVersionRow(row.current_version_id);

    if (version === null) {
      return null;
    }

    const versionCount = (
      countVersions.get(row.id) as { total: number }
    ).total;

    return {
      id: row.id,
      status: row.status as QuestionStatus,
      versionId: version.id,
      versionNumber: version.version_number,
      title: version.title,
      difficulty: version.difficulty as QuestionDifficulty,
      topic: version.topic ?? '',
      languages: parseLanguages(version.languages),
      exampleCount: readExamples(version.id).length,
      hiddenTestCount: readTestCases(version.id).length,
      versionCount,
      assignedSessionCount: (
        countSessionsForVersion.get(version.id) as { total: number }
      ).total,
      updatedAt: row.updated_at,
    };
  }

  function readDetail(row: QuestionRow): ReviewerQuestionDetail | null {
    const summary = readSummary(row);
    const version = readVersionRow(row.current_version_id);

    if (summary === null || version === null) {
      return null;
    }

    return { summary, currentVersion: toReviewerVersion(version) };
  }

  function replaceChildren(versionId: string, input: QuestionInput): void {
    deleteExamples.run(versionId);
    deleteTestCases.run(versionId);

    input.examples.forEach((example, index) => {
      insertExample.run({
        id: randomUUID(),
        versionId,
        position: index + 1,
        input: example.input,
        output: example.output,
      });
    });

    input.hiddenTestCases.forEach((testCase, index) => {
      insertTestCase.run({
        id: randomUUID(),
        versionId,
        position: index + 1,
        input: testCase.input,
        expectedOutput: testCase.expectedOutput,
      });
    });
  }

  function insertVersionRecord(
    questionId: string,
    versionNumber: number,
    input: QuestionInput,
    now: string
  ): string {
    const versionId = randomUUID();

    insertVersion.run({
      id: versionId,
      questionId,
      versionNumber,
      title: input.title,
      description: input.description,
      difficulty: input.difficulty,
      topic: input.topic ?? '',
      inputFormat: input.inputFormat ?? '',
      outputFormat: input.outputFormat ?? '',
      sqlSchema: input.sqlSchema ?? '',
      sqlSampleData: input.sqlSampleData ?? '',
      constraints: JSON.stringify(input.constraints),
      timeLimitSeconds: input.timeLimitSeconds,
      languages: JSON.stringify(input.languages),
      starterCode: JSON.stringify(input.starterCode),
      now,
    });

    replaceChildren(versionId, input);

    return versionId;
  }

  function updateVersionRecord(
    versionId: string,
    input: QuestionInput
  ): void {
    updateVersion.run({
      id: versionId,
      title: input.title,
      description: input.description,
      difficulty: input.difficulty,
      topic: input.topic ?? '',
      inputFormat: input.inputFormat ?? '',
      outputFormat: input.outputFormat ?? '',
      sqlSchema: input.sqlSchema ?? '',
      sqlSampleData: input.sqlSampleData ?? '',
      constraints: JSON.stringify(input.constraints),
      timeLimitSeconds: input.timeLimitSeconds,
      languages: JSON.stringify(input.languages),
      starterCode: JSON.stringify(input.starterCode),
    });

    replaceChildren(versionId, input);
  }

  function loadDetail(questionId: string): ReviewerQuestionDetail | null {
    const row = selectQuestion.get(questionId) as QuestionRow | undefined;

    return row === undefined ? null : readDetail(row);
  }

  const saveQuestionEdit = database.transaction(
    (questionId: string, input: QuestionInput, now: string) => {
      const row = selectQuestion.get(questionId) as QuestionRow | undefined;

      if (row === undefined) {
        return null;
      }

      const assigned = (
        countSessionsForVersion.get(row.current_version_id) as {
          total: number;
        }
      ).total;

      // A published question or an assigned version is never edited in place.
      if (row.status === 'published' || assigned > 0) {
        const nextVersionNumber =
          (countVersions.get(questionId) as { total: number }).total + 1;
        const versionId = insertVersionRecord(
          questionId,
          nextVersionNumber,
          input,
          now
        );

        updateCurrentVersion.run({ questionId, versionId, now });
      } else {
        updateVersionRecord(row.current_version_id, input);
        updateCurrentVersion.run({
          questionId,
          versionId: row.current_version_id,
          now,
        });
      }

      return loadDetail(questionId);
    }
  );

  return {
    create(input, now = new Date().toISOString()) {
      const questionId = randomUUID();

      const createQuestion = database.transaction(() => {
        // The version row needs the question row first. `current_version_id`
        // has no foreign key, so it is filled in after the version insert.
        insertQuestion.run({
          id: questionId,
          status: 'draft',
          versionId: '',
          now,
        });

        const versionId = insertVersionRecord(questionId, 1, input, now);

        updateCurrentVersion.run({ questionId, versionId, now });

        return questionId;
      });

      const createdId = createQuestion();

      const detail = loadDetail(createdId);

      if (detail === null) {
        throw new Error('Question was not found after insert');
      }

      return detail;
    },

    findById(questionId) {
      return loadDetail(questionId);
    },

    list() {
      const rows = database
        .prepare(
          `SELECT id, status, current_version_id, created_at, updated_at
           FROM questions
           ORDER BY updated_at DESC, id ASC`
        )
        .all() as QuestionRow[];

      return rows
        .map((row) => readSummary(row))
        .filter((summary): summary is QuestionSummary => summary !== null);
    },

    update(questionId, input, now = new Date().toISOString()) {
      return saveQuestionEdit(questionId, input, now);
    },

    setPublished(questionId, published, now = new Date().toISOString()) {
      const row = selectQuestion.get(questionId) as QuestionRow | undefined;

      if (row === undefined) {
        return null;
      }

      const status: QuestionStatus = published ? 'published' : 'unpublished';

      updateStatus.run({ questionId, status, now });

      return loadDetail(questionId);
    },

    assignToAssessment(questionId, now = new Date().toISOString()) {
      const row = selectQuestion.get(questionId) as QuestionRow | undefined;

      if (row === undefined) {
        return null;
      }

      updateStatus.run({ questionId, status: 'published', now });

      return loadDetail(questionId);
    },

    delete(questionId) {
      const row = selectQuestion.get(questionId) as QuestionRow | undefined;

      if (row === undefined) {
        return { deleted: false, reason: 'not_found' };
      }

      const assignedCount = (
        database
          .prepare(
            `SELECT COUNT(*) AS total
             FROM sessions s
             INNER JOIN question_versions qv ON qv.id = s.question_version_id
             WHERE qv.question_id = ?`
          )
          .get(questionId) as { total: number }
      ).total;

      if (assignedCount > 0) {
        return { deleted: false, reason: 'assigned' };
      }

      database.prepare('DELETE FROM questions WHERE id = ?').run(questionId);
      return { deleted: true };
    },

    findAssignableQuestion() {
      const row = database
        .prepare(
          `SELECT q.current_version_id
           FROM questions q
           WHERE q.status = 'published'
           ORDER BY q.updated_at DESC, q.id ASC
           LIMIT 1`
        )
        .get() as { current_version_id: string } | undefined;

      if (row === undefined) {
        return null;
      }

      const version = readVersionRow(row.current_version_id);

      return version === null ? null : toCandidateQuestion(version);
    },

    findQuestionForSession(sessionId) {
      const row = database
        .prepare(
          `SELECT question_version_id FROM sessions WHERE id = ?`
        )
        .get(sessionId) as { question_version_id: string | null } | undefined;

      if (row?.question_version_id == null) {
        return null;
      }

      const version = readVersionRow(row.question_version_id);

      return version === null ? null : toCandidateQuestion(version);
    },

    findVersionById(versionId) {
      const version = readVersionRow(versionId);

      return version === null ? null : toReviewerVersion(version);
    },

    countSessionsForVersion(versionId) {
      return (
        countSessionsForVersion.get(versionId) as { total: number }
      ).total;
    },
  };
}
