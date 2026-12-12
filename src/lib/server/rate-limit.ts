interface Bucket {
  readonly timestamps: number[];
}

/**
 * A small in-memory fixed-window limiter for expensive server calls. One
 * process keeps its own buckets, so this is a guard rail and not a shared
 * quota across many servers.
 */
export function createRateLimiter(options: {
  readonly limit: number;
  readonly windowMs: number;
}) {
  const buckets = new Map<string, Bucket>();

  return {
    consume(
      key: string,
      nowMs: number = Date.now()
    ): { readonly allowed: boolean; readonly retryAfterSeconds: number } {
      const windowStart = nowMs - options.windowMs;
      const bucket = buckets.get(key) ?? { timestamps: [] };
      const recent = bucket.timestamps.filter(
        (timestamp) => timestamp > windowStart
      );

      if (recent.length >= options.limit) {
        const oldest = recent[0] ?? nowMs;
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((oldest + options.windowMs - nowMs) / 1000)
        );

        buckets.set(key, { timestamps: recent });

        return { allowed: false, retryAfterSeconds };
      }

      recent.push(nowMs);
      buckets.set(key, { timestamps: recent });

      // Keep the map small when many sessions come and go.
      if (buckets.size > 500) {
        for (const [bucketKey, value] of buckets) {
          if (value.timestamps.every((timestamp) => timestamp <= windowStart)) {
            buckets.delete(bucketKey);
          }
        }
      }

      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

export const runCodeRateLimiter = createRateLimiter({
  limit: 8,
  windowMs: 60_000,
});

export const evidenceUploadRateLimiter = createRateLimiter({
  limit: 20,
  windowMs: 60_000,
});
