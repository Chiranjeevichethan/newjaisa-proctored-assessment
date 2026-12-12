'use client';

import { CodeEditor } from '@/components/assessment/code-editor';
import type { SubmissionLanguage } from '@/domain/types';

const ignore = () => {};

/**
 * Read-only CodeMirror view of the candidate's submitted code. The code is
 * displayed as text and is never executed.
 */
export function ReviewerCodeViewer({
  code,
  language,
}: {
  readonly code: string;
  readonly language: SubmissionLanguage;
}) {
  return (
    <CodeEditor
      initialValue={code}
      language={language}
      onChange={ignore}
      onPaste={ignore}
      readOnly
      ariaLabel="Submitted candidate code, read only"
    />
  );
}
