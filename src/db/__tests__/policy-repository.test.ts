import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { DEFAULT_PROCTORING_POLICY } from '@/domain/constants';
import { initializeDatabase } from '../schema';
import {
  createPolicyRepository,
  type PolicyRepository,
} from '../repositories/policy-repository';

describe('policy repository', () => {
  let database: Database.Database;
  let repository: PolicyRepository;

  beforeEach(() => {
    database = new Database(':memory:');
    initializeDatabase(database);
    repository = createPolicyRepository(database);
  });

  afterEach(() => {
    database.close();
  });

  it('returns the default policy', () => {
    const policy = repository.get();

    expect(policy.warningThreshold).toBe(
      DEFAULT_PROCTORING_POLICY.warningThreshold
    );
    expect(policy.autoSubmitThreshold).toBe(
      DEFAULT_PROCTORING_POLICY.autoSubmitThreshold
    );
    expect(policy.autoSubmitEnabled).toBe(
      DEFAULT_PROCTORING_POLICY.autoSubmitEnabled
    );
    expect(Number.isNaN(Date.parse(policy.updatedAt))).toBe(false);
  });

  it('stores a changed policy', () => {
    const updated = repository.update(
      {
        warningThreshold: 2,
        autoSubmitThreshold: 4,
        autoSubmitEnabled: false,
      },
      '2026-12-12T10:00:00.000Z'
    );

    expect(updated).toMatchObject({
      warningThreshold: 2,
      autoSubmitThreshold: 4,
      autoSubmitEnabled: false,
      updatedAt: '2026-12-12T10:00:00.000Z',
    });
  });

  it('reads the saved policy from a new repository instance', () => {
    repository.update(
      {
        warningThreshold: 5,
        autoSubmitThreshold: 9,
        autoSubmitEnabled: true,
      },
      '2026-12-12T10:00:00.000Z'
    );

    expect(createPolicyRepository(database).get()).toMatchObject({
      warningThreshold: 5,
      autoSubmitThreshold: 9,
      autoSubmitEnabled: true,
    });
  });

  it('keeps a changed policy when the database initialises again', () => {
    repository.update(
      {
        warningThreshold: 4,
        autoSubmitThreshold: 7,
        autoSubmitEnabled: false,
      },
      '2026-12-12T10:00:00.000Z'
    );

    initializeDatabase(database);
    initializeDatabase(database);

    expect(repository.get()).toMatchObject({
      warningThreshold: 4,
      autoSubmitThreshold: 7,
      autoSubmitEnabled: false,
    });
  });

  it('recreates the default row when it is missing', () => {
    database.exec('DELETE FROM proctoring_policy');

    expect(repository.get()).toMatchObject(DEFAULT_PROCTORING_POLICY);
  });
});
