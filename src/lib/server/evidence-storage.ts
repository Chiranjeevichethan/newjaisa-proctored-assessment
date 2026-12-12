import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  DEFAULT_EVIDENCE_RETENTION_DAYS,
  MAX_EVIDENCE_BYTES,
} from '@/domain/constants';
import type { EvidenceMimeType } from '@/domain/types';

const SAFE_SEGMENT_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

const MIME_TO_EXT: Record<EvidenceMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function getEvidenceRetentionDays(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = env.EVIDENCE_RETENTION_DAYS?.trim();

  if (!raw) {
    return DEFAULT_EVIDENCE_RETENTION_DAYS;
  }

  const parsed = Number(raw);

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
    return DEFAULT_EVIDENCE_RETENTION_DAYS;
  }

  return parsed;
}

export function calculateEvidenceExpiry(
  capturedAtIso: string,
  retentionDays: number = getEvidenceRetentionDays()
): string {
  const capturedMs = Date.parse(capturedAtIso);
  const baseMs = Number.isFinite(capturedMs) ? capturedMs : Date.now();

  return new Date(baseMs + retentionDays * 24 * 60 * 60 * 1000).toISOString();
}

export function getEvidenceRootDir(): string {
  const override = process.env.EVIDENCE_STORAGE_DIR?.trim();

  if (override) {
    return path.resolve(override);
  }

  return path.resolve(process.cwd(), 'data', 'evidence');
}

export function isAllowedEvidenceMimeType(
  value: string
): value is EvidenceMimeType {
  return (ALLOWED_EVIDENCE_MIME_TYPES as readonly string[]).includes(value);
}

/**
 * Verifies actual image magic bytes so non-image payloads cannot masquerade
 * under an image Content-Type header.
 */
export function hasValidImageMagicBytes(
  bytes: Uint8Array,
  mimeType: EvidenceMimeType
): boolean {
  if (mimeType === 'image/jpeg') {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }

  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }

  if (mimeType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }

  return false;
}

export function validateEvidenceImage(
  bytes: Uint8Array,
  mimeType: string
): { readonly valid: true; readonly mimeType: EvidenceMimeType } | { readonly valid: false; readonly message: string } {
  if (!isAllowedEvidenceMimeType(mimeType)) {
    return {
      valid: false,
      message: 'Snapshot must be a JPEG, PNG, or WebP image.',
    };
  }

  if (bytes.byteLength === 0) {
    return { valid: false, message: 'Snapshot image cannot be empty.' };
  }

  if (bytes.byteLength > MAX_EVIDENCE_BYTES) {
    return {
      valid: false,
      message: `Snapshot exceeds the ${Math.round(MAX_EVIDENCE_BYTES / 1024)} KB size limit.`,
    };
  }

  if (!hasValidImageMagicBytes(bytes, mimeType)) {
    return {
      valid: false,
      message: 'Snapshot file bytes do not match its image type.',
    };
  }

  return { valid: true, mimeType };
}

function assertSafeSegment(value: string, label: string): string {
  if (!SAFE_SEGMENT_PATTERN.test(value)) {
    throw new RangeError(`Invalid ${label}`);
  }

  return value;
}

function resolveInsideRoot(rootDir: string, relativeKey: string): string {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, relativeKey);

  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    throw new Error('Path traversal rejected');
  }

  return resolvedTarget;
}

export function buildEvidenceStorageKey(
  sessionId: string,
  evidenceId: string,
  mimeType: EvidenceMimeType
): string {
  const safeSession = assertSafeSegment(sessionId, 'sessionId');
  const safeId = assertSafeSegment(evidenceId, 'evidenceId');
  const ext = MIME_TO_EXT[mimeType];

  return path.posix.join(safeSession, `${safeId}.${ext}`);
}

export function writeEvidenceFile(
  storageKey: string,
  bytes: Uint8Array,
  rootDir: string = getEvidenceRootDir()
): void {
  const fullPath = resolveInsideRoot(rootDir, storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, bytes);
}

export function readEvidenceFile(
  storageKey: string,
  rootDir: string = getEvidenceRootDir()
): Buffer | null {
  const fullPath = resolveInsideRoot(rootDir, storageKey);

  if (!fs.existsSync(/*turbopackIgnore: true*/ fullPath)) {
    return null;
  }

  return fs.readFileSync(/*turbopackIgnore: true*/ fullPath);
}

export function deleteEvidenceFile(
  storageKey: string,
  rootDir: string = getEvidenceRootDir()
): boolean {
  const fullPath = resolveInsideRoot(rootDir, storageKey);

  if (!fs.existsSync(/*turbopackIgnore: true*/ fullPath)) {
    return false;
  }

  fs.unlinkSync(/*turbopackIgnore: true*/ fullPath);

  const parentDir = path.dirname(fullPath);
  try {
    if (
      parentDir !== path.resolve(/*turbopackIgnore: true*/ rootDir) &&
      fs.existsSync(/*turbopackIgnore: true*/ parentDir) &&
      fs.readdirSync(/*turbopackIgnore: true*/ parentDir).length === 0
    ) {
      fs.rmdirSync(/*turbopackIgnore: true*/ parentDir);
    }
  } catch {
    // Non-fatal cleanup error.
  }

  return true;
}
