import { z } from 'zod';
import { MAX_CODE_LENGTH, PROGRAMMING_LANGUAGES } from '@/domain/constants';
import { QUESTION_DIFFICULTIES } from '@/domain/questions';
import { programmingLanguageSchema } from '@/lib/assessment/languages';

export const MAX_EXAMPLES = 5;
export const MAX_HIDDEN_TEST_CASES = 10;
export const MAX_QUESTION_TITLE_LENGTH = 200;
export const MAX_QUESTION_DESCRIPTION_LENGTH = 5_000;
export const MAX_TOPIC_LENGTH = 100;
export const MAX_FORMAT_LENGTH = 2_000;
export const MAX_SQL_SCHEMA_LENGTH = 20_000;
export const MAX_SQL_SAMPLE_DATA_LENGTH = 20_000;
export const MAX_CONSTRAINT_LENGTH = 500;
export const MAX_CONSTRAINTS = 20;
export const MAX_EXAMPLE_INPUT_LENGTH = 4_000;
export const MAX_EXAMPLE_OUTPUT_LENGTH = 4_000;
export const MAX_TEST_INPUT_LENGTH = 4_000;
export const MAX_EXPECTED_OUTPUT_LENGTH = 4_000;
export const MIN_TIME_LIMIT_SECONDS = 60;
export const MAX_TIME_LIMIT_SECONDS = 7_200;

const exampleSchema = z
  .object({
    input: z.string().max(MAX_EXAMPLE_INPUT_LENGTH),
    output: z.string().max(MAX_EXAMPLE_OUTPUT_LENGTH),
  })
  .strict();

const hiddenTestCaseSchema = z
  .object({
    input: z.string().max(MAX_TEST_INPUT_LENGTH),
    expectedOutput: z
      .string()
      .min(1, 'A hidden test needs an expected output')
      .max(MAX_EXPECTED_OUTPUT_LENGTH),
  })
  .strict();

/** Keys in `starterCode` must be supported languages. */
const starterCodeSchema = z
  .record(
    z.string().max(20),
    z.string().max(MAX_CODE_LENGTH, 'Starter code is too long')
  )
  .refine(
    (value) =>
      Object.keys(value).every((key) =>
        (PROGRAMMING_LANGUAGES as readonly string[]).includes(key)
      ),
    'Starter code contains an unsupported language'
  );

/**
 * A recruiter question input. Hidden test cases are accepted here only; no
 * candidate API accepts or returns them.
 */
export const questionInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Title must be at least 3 characters')
      .max(MAX_QUESTION_TITLE_LENGTH),
    description: z
      .string()
      .trim()
      .min(1, 'Description is required')
      .max(MAX_QUESTION_DESCRIPTION_LENGTH),
    difficulty: z.enum(QUESTION_DIFFICULTIES),
    topic: z.string().trim().max(MAX_TOPIC_LENGTH).default(''),
    inputFormat: z.string().trim().max(MAX_FORMAT_LENGTH).default(''),
    outputFormat: z.string().trim().max(MAX_FORMAT_LENGTH).default(''),
    sqlSchema: z.string().trim().max(MAX_SQL_SCHEMA_LENGTH).default(''),
    sqlSampleData: z.string().trim().max(MAX_SQL_SAMPLE_DATA_LENGTH).default(''),
    constraints: z
      .array(z.string().trim().min(1).max(MAX_CONSTRAINT_LENGTH))
      .max(MAX_CONSTRAINTS)
      .default([]),
    timeLimitSeconds: z
      .number()
      .int()
      .min(MIN_TIME_LIMIT_SECONDS)
      .max(MAX_TIME_LIMIT_SECONDS),
    languages: z
      .array(programmingLanguageSchema)
      .min(1, 'Choose at least one language')
      .max(PROGRAMMING_LANGUAGES.length)
      .refine(
        (values) => new Set(values).size === values.length,
        'A language is listed twice'
      ),
    starterCode: starterCodeSchema.default({}),
    examples: z.array(exampleSchema).max(MAX_EXAMPLES).default([]),
    hiddenTestCases: z
      .array(hiddenTestCaseSchema)
      .min(1, 'Add at least one hidden test case')
      .max(MAX_HIDDEN_TEST_CASES),
  })
  .strict();

type ParsedQuestionInput = z.infer<typeof questionInputSchema>;

export type QuestionInput = Omit<
  ParsedQuestionInput,
  'topic' | 'inputFormat' | 'outputFormat' | 'sqlSchema' | 'sqlSampleData'
> & {
  topic?: string;
  inputFormat?: string;
  outputFormat?: string;
  sqlSchema?: string;
  sqlSampleData?: string;
};

export const publishQuestionSchema = z
  .object({
    published: z.boolean(),
  })
  .strict();
