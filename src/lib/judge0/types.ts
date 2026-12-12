import type { SubmissionLanguage } from '@/domain/types';

/** The Judge0 result that this application understands. */
export type Judge0RunStatus =
  | 'accepted'
  | 'wrong_answer'
  | 'compile_error'
  | 'runtime_error'
  | 'timeout'
  | 'provider_error';

export interface Judge0RunInput {
  readonly sourceCode: string;
  readonly language: SubmissionLanguage;
  /** Resolved by the server from the configured provider map. */
  readonly languageId: number;
  readonly stdin: string;
}

export interface Judge0RunResult {
  readonly status: Judge0RunStatus;
  /** The provider status id, or null when the provider was not reached. */
  readonly statusId: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly compileOutput: string;
  readonly timeMs: number | null;
  readonly memoryKb: number | null;
  /** Safe text for the reviewer or candidate. Never includes credentials. */
  readonly message: string | null;
}

export interface Judge0Client {
  run(input: Judge0RunInput): Promise<Judge0RunResult>;
}
