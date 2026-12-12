import { z } from 'zod';

export const MIN_WARNING_THRESHOLD = 1;
export const MAX_WARNING_THRESHOLD = 25;
export const MIN_AUTO_SUBMIT_THRESHOLD = 2;
export const MAX_AUTO_SUBMIT_THRESHOLD = 25;

/**
 * Reviewer-supplied policy. The threshold relation is enforced, so the warning
 * always comes before automatic submission.
 */
export const proctoringPolicySchema = z
  .object({
    warningThreshold: z
      .number()
      .int('Warning threshold must be a whole number')
      .min(MIN_WARNING_THRESHOLD)
      .max(MAX_WARNING_THRESHOLD),
    autoSubmitThreshold: z
      .number()
      .int('Automatic submission threshold must be a whole number')
      .min(MIN_AUTO_SUBMIT_THRESHOLD)
      .max(MAX_AUTO_SUBMIT_THRESHOLD),
    autoSubmitEnabled: z.boolean(),
  })
  .strict()
  .refine(
    (policy) => policy.autoSubmitThreshold > policy.warningThreshold,
    {
      message:
        'The automatic submission threshold must be higher than the warning threshold.',
      path: ['autoSubmitThreshold'],
    }
  );

export type ProctoringPolicyInput = z.infer<typeof proctoringPolicySchema>;
