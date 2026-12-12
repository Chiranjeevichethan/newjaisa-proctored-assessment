import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { MAX_EVIDENCE_BYTES } from '@/domain/constants';
import {
  buildEvidenceStorageKey,
  calculateEvidenceExpiry,
  deleteEvidenceFile,
  getEvidenceRetentionDays,
  readEvidenceFile,
  validateEvidenceImage,
  writeEvidenceFile,
} from '@/lib/server/evidence-storage';

const tempDirs: string[] = [];

function makeTempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nj-evidence-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('evidence-storage', () => {
  it('validates real JPEG, PNG and WebP signatures and rejects spoofed bytes', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
      0x57, 0x45, 0x42, 0x50,
    ]);
    const textBytes = new TextEncoder().encode('not-an-image');

    expect(validateEvidenceImage(jpeg, 'image/jpeg').valid).toBe(true);
    expect(validateEvidenceImage(png, 'image/png').valid).toBe(true);
    expect(validateEvidenceImage(webp, 'image/webp').valid).toBe(true);
    expect(validateEvidenceImage(textBytes, 'image/jpeg').valid).toBe(false);
    expect(validateEvidenceImage(jpeg, 'image/svg+xml').valid).toBe(false);

    const oversized = new Uint8Array(MAX_EVIDENCE_BYTES + 1);
    oversized.set([0xff, 0xd8, 0xff], 0);
    expect(validateEvidenceImage(oversized, 'image/jpeg').valid).toBe(false);
  });

  it('rejects unsafe storage keys and path traversal', () => {
    expect(() => buildEvidenceStorageKey('../etc', '12345678', 'image/jpeg')).toThrow();
    expect(() => readEvidenceFile('../../secret.txt', makeTempRoot())).toThrow();
  });

  it('writes, reads and deletes private evidence files', () => {
    const root = makeTempRoot();
    const key = buildEvidenceStorageKey('session_12345678', 'evidence_12345678', 'image/jpeg');
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

    writeEvidenceFile(key, bytes, root);
    const loaded = readEvidenceFile(key, root);

    expect(loaded).not.toBeNull();
    expect(Array.from(loaded!)).toEqual(Array.from(bytes));

    expect(deleteEvidenceFile(key, root)).toBe(true);
    expect(readEvidenceFile(key, root)).toBeNull();
  });

  it('computes evidence retention days and expiry timestamps', () => {
    expect(getEvidenceRetentionDays({})).toBe(30);
    expect(getEvidenceRetentionDays({ EVIDENCE_RETENTION_DAYS: '14' })).toBe(14);
    expect(getEvidenceRetentionDays({ EVIDENCE_RETENTION_DAYS: '9999' })).toBe(30);

    const expiry = calculateEvidenceExpiry('2026-12-01T00:00:00.000Z', 10);
    expect(expiry).toBe('2026-12-11T00:00:00.000Z');
  });
});
