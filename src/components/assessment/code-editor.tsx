'use client';

import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { sql, SQLite } from '@codemirror/lang-sql';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import { useEffect, useRef } from 'react';
import type { SubmissionLanguage } from '@/domain/types';

function getLanguageExtension(language: SubmissionLanguage): Extension {
  switch (language) {
    case 'python':
      return python();
    case 'java':
      return java();
    case 'c':
    case 'cpp':
      return cpp();
    case 'sql':
      return sql({ dialect: SQLite });
    case 'javascript':
      return javascript();
  }
}

interface CodeEditorProps {
  readonly initialValue: string;
  /** Optional external text, for example a new starter template. */
  readonly value?: string;
  readonly language: SubmissionLanguage;
  readonly onChange: (value: string) => void;
  readonly readOnly: boolean;
  readonly ariaLabel: string;
  /** Receives the pasted text length only. The text is never stored. */
  readonly onPaste: (length: number) => void;
}

/** Dark CodeMirror editor, mounted on the client only. */
export function CodeEditor({
  initialValue,
  value,
  language,
  onChange,
  readOnly,
  ariaLabel,
  onPaste,
}: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const editableCompartment = useRef(new Compartment());
  const languageCompartment = useRef(new Compartment());
  const initialReadOnly = useRef(readOnly);
  const initialLanguage = useRef(language);
  const initialValueRef = useRef(initialValue);
  const ariaLabelRef = useRef(ariaLabel);
  const onChangeRef = useRef(onChange);
  const onPasteRef = useRef(onPaste);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onPasteRef.current = onPaste;
  }, [onPaste]);

  // The clipboard text is measured here and thrown away. Only the length is
  // sent to the assessment server.
  useEffect(() => {
    const element = containerRef.current;

    if (element === null) {
      return;
    }

    const handlePaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';

      onPasteRef.current(text.length);
    };

    element.addEventListener('paste', handlePaste);

    return () => element.removeEventListener('paste', handlePaste);
  }, []);

  useEffect(() => {
    if (containerRef.current === null) {
      return;
    }

    const view = new EditorView({
      parent: containerRef.current,
      state: EditorState.create({
        doc: initialValueRef.current,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          drawSelection(),
          dropCursor(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          autocompletion(),
          rectangularSelection(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...completionKeymap,
            indentWithTab,
          ]),
          languageCompartment.current.of(
            getLanguageExtension(initialLanguage.current)
          ),
          oneDark,
          EditorView.lineWrapping,
          editableCompartment.current.of(
            EditorView.editable.of(!initialReadOnly.current)
          ),
          EditorView.contentAttributes.of({
            'aria-label': ariaLabelRef.current,
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
          EditorView.theme({
            '&': {
              fontSize: '14px',
              backgroundColor: 'transparent',
            },
            '.cm-scroller': {
              fontFamily: 'var(--font-geist-mono), monospace',
              lineHeight: '1.6',
            },
            '.cm-content': {
              padding: '16px 0',
              minHeight: '360px',
            },
            '.cm-gutters': {
              backgroundColor: 'transparent',
              border: 'none',
            },
            '&.cm-focused': {
              outline: 'none',
            },
          }),
        ],
      }),
    });

    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Keeps the accessible name current when the language label changes.
  useEffect(() => {
    containerRef.current
      ?.querySelector('.cm-content')
      ?.setAttribute('aria-label', ariaLabel);
  }, [ariaLabel]);

  // An external text change (for example a new starter template) replaces the
  // document. Normal typing already matches, so the cursor is left alone.
  useEffect(() => {
    if (value === undefined) {
      return;
    }

    const view = viewRef.current;

    if (view === null) {
      return;
    }

    const current = view.state.doc.toString();

    if (current === value) {
      return;
    }

    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    });
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: editableCompartment.current.reconfigure(
        EditorView.editable.of(!readOnly)
      ),
    });
  }, [readOnly]);

  // The document is not touched here, so the candidate's code stays.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: languageCompartment.current.reconfigure(
        getLanguageExtension(language)
      ),
    });
  }, [language]);

  return (
    <div
      ref={containerRef}
      className="min-h-[360px] w-full overflow-hidden bg-[#282c34] text-left"
    />
  );
}
