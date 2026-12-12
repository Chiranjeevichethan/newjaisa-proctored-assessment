import type Database from 'better-sqlite3';
import { DEFAULT_PROCTORING_POLICY } from '@/domain/constants';
import type { ISODateString, ProctoringPolicy } from '@/domain/types';

export interface ProctoringPolicyUpdate {
  readonly warningThreshold: number;
  readonly autoSubmitThreshold: number;
  readonly autoSubmitEnabled: boolean;
}

export interface PolicyRepository {
  get(): ProctoringPolicy;
  update(
    input: ProctoringPolicyUpdate,
    updatedAt: ISODateString
  ): ProctoringPolicy;
}

interface PolicyRow {
  readonly warning_threshold: number;
  readonly auto_submit_threshold: number;
  readonly auto_submit_enabled: number;
  readonly updated_at: string;
}

function toPolicy(row: PolicyRow): ProctoringPolicy {
  return {
    warningThreshold: row.warning_threshold,
    autoSubmitThreshold: row.auto_submit_threshold,
    autoSubmitEnabled: row.auto_submit_enabled === 1,
    updatedAt: row.updated_at,
  };
}

/**
 * One row (id = 1) holds the proctoring policy. The defaults are inserted by
 * `initializeDatabase`, and `get` can recreate them if the row is missing.
 */
export function createPolicyRepository(
  database: Database.Database
): PolicyRepository {
  const selectPolicy = database.prepare(`
    SELECT warning_threshold, auto_submit_threshold,
           auto_submit_enabled, updated_at
    FROM proctoring_policy
    WHERE id = 1
  `);

  const insertDefaults = database.prepare(`
    INSERT OR IGNORE INTO proctoring_policy (
      id, warning_threshold, auto_submit_threshold,
      auto_submit_enabled, updated_at
    ) VALUES (1, @warningThreshold, @autoSubmitThreshold,
      @autoSubmitEnabled, @updatedAt)
  `);

  const updatePolicy = database.prepare(`
    UPDATE proctoring_policy
    SET warning_threshold = @warningThreshold,
        auto_submit_threshold = @autoSubmitThreshold,
        auto_submit_enabled = @autoSubmitEnabled,
        updated_at = @updatedAt
    WHERE id = 1
  `);

  function get(): ProctoringPolicy {
    let row = selectPolicy.get() as PolicyRow | undefined;

    if (row === undefined) {
      insertDefaults.run({
        warningThreshold: DEFAULT_PROCTORING_POLICY.warningThreshold,
        autoSubmitThreshold: DEFAULT_PROCTORING_POLICY.autoSubmitThreshold,
        autoSubmitEnabled: DEFAULT_PROCTORING_POLICY.autoSubmitEnabled ? 1 : 0,
        updatedAt: new Date().toISOString(),
      });
      row = selectPolicy.get() as PolicyRow | undefined;
    }

    if (row === undefined) {
      throw new Error('The proctoring policy could not be read');
    }

    return toPolicy(row);
  }

  return {
    get,

    update(input, updatedAt) {
      updatePolicy.run({
        warningThreshold: input.warningThreshold,
        autoSubmitThreshold: input.autoSubmitThreshold,
        autoSubmitEnabled: input.autoSubmitEnabled ? 1 : 0,
        updatedAt,
      });

      return get();
    },
  };
}
