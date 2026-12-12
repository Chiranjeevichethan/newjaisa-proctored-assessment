import { describe, it, expect } from 'vitest';
import { PROGRAMMING_LANGUAGES } from '@/domain/constants';
import {
  LANGUAGE_CONFIGS,
  LANGUAGE_OPTIONS,
  programmingLanguageSchema,
  starterCodeForLanguageSwitch,
} from '../assessment/languages';

describe('language configurations', () => {
  it('supports the six required languages including sql', () => {
    expect(PROGRAMMING_LANGUAGES).toEqual([
      'javascript',
      'python',
      'java',
      'c',
      'cpp',
      'sql',
    ]);
    expect(LANGUAGE_OPTIONS).toHaveLength(6);
  });

  it('has a label, file name and starter for every language', () => {
    for (const language of PROGRAMMING_LANGUAGES) {
      const config = LANGUAGE_CONFIGS[language];

      expect(config.label.length).toBeGreaterThan(0);
      expect(config.fileName).toMatch(/^solution|Solution/);
      expect(config.starterCode.trim().length).toBeGreaterThan(0);
    }
  });

  it('uses a different file name and starter for each language', () => {
    const fileNames = PROGRAMMING_LANGUAGES.map(
      (language) => LANGUAGE_CONFIGS[language].fileName
    );
    const starters = PROGRAMMING_LANGUAGES.map(
      (language) => LANGUAGE_CONFIGS[language].starterCode
    );

    expect(new Set(fileNames).size).toBe(PROGRAMMING_LANGUAGES.length);
    expect(new Set(starters).size).toBe(PROGRAMMING_LANGUAGES.length);
  });

  it('accepts every supported language in the API schema', () => {
    for (const language of PROGRAMMING_LANGUAGES) {
      expect(programmingLanguageSchema.safeParse(language).success).toBe(true);
    }
  });

  it('rejects unsupported language values', () => {
    for (const value of ['ruby', 'typescript', 'C++', '', 42, null]) {
      expect(programmingLanguageSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe('starterCodeForLanguageSwitch', () => {
  it('replaces an empty editor with the new starter', () => {
    expect(
      starterCodeForLanguageSwitch('', 'javascript', 'python')
    ).toBe(LANGUAGE_CONFIGS.python.starterCode);
    expect(
      starterCodeForLanguageSwitch('   \n', 'javascript', 'java')
    ).toBe(LANGUAGE_CONFIGS.java.starterCode);
  });

  it('replaces an untouched previous template', () => {
    expect(
      starterCodeForLanguageSwitch(
        LANGUAGE_CONFIGS.javascript.starterCode,
        'javascript',
        'cpp'
      )
    ).toBe(LANGUAGE_CONFIGS.cpp.starterCode);
  });

  it('never overwrites edited code', () => {
    expect(
      starterCodeForLanguageSwitch(
        'print("my own answer")',
        'python',
        'javascript'
      )
    ).toBeNull();
  });
});
