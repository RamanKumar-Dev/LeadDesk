import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/models/RateLimit", () => ({
  default: {
    findOneAndUpdate: vi.fn(),
  },
}));

import {
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  checkRateLimit,
  getClientIp,
  normalizeIp,
} from "@/lib/rate-limit";
import RateLimit from "@/models/RateLimit";

interface Bucket {
  key: string;
  timestamps: Date[];
  lastAllowed: boolean;
  expiresAt: Date;
}

describe("rate limiting (unit tests with mocked atomic MongoDB store)", () => {
  const originalVercel = process.env.VERCEL;
  const originalTrustProxy = process.env.TRUST_PROXY;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.VERCEL;
    delete process.env.TRUST_PROXY;
  });

  afterEach(() => {
    if (originalVercel === undefined) {
      delete process.env.VERCEL;
    } else {
      process.env.VERCEL = originalVercel;
    }
    if (originalTrustProxy === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = originalTrustProxy;
    }
  });

  function setupAtomicBucketStore() {
    const store = new Map<string, Bucket>();

    // Emulates MongoDB's single-document atomic aggregation-pipeline update.
    vi.mocked(RateLimit.findOneAndUpdate).mockImplementation((async (
      filter: { key: string },
      pipeline: Record<string, Record<string, unknown>>[]
    ) => {
      const setStage1 = pipeline[0]?.$set as {
        activeTimestamps: {
          $filter: { cond: { $gt: [string, Date] } };
        };
      };
      const setStage2 = pipeline[1]?.$set as {
        timestamps: {
          $cond: [{ $lt: [{ $size: string }, number] }, { $concatArrays: [string, Date[]] }, string];
        };
        expiresAt: Date;
      };

      const windowStart = setStage1.activeTimestamps.$filter.cond.$gt[1];
      const maxRequests = setStage2.timestamps.$cond[0].$lt[1];
      const now = setStage2.timestamps.$cond[1].$concatArrays[1][0]!;

      const existing = store.get(filter.key);
      const active = (existing?.timestamps ?? []).filter(
        (ts) => ts.getTime() > windowStart.getTime()
      );
      const allowed = active.length < maxRequests;
      const nextTimestamps = allowed ? [...active, now] : active;

      const updated: Bucket = {
        key: filter.key,
        timestamps: nextTimestamps,
        lastAllowed: allowed,
        expiresAt: setStage2.expiresAt,
      };
      store.set(filter.key, updated);
      return updated;
    }) as never);

    return store;
  }

  it("normalizes IPv4, IPv6, and IPv4-mapped IPv6 addresses", () => {
    expect(normalizeIp(" 203.0.113.10 ")).toBe("203.0.113.10");
    expect(normalizeIp("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(normalizeIp("[2001:DB8::1]")).toBe("2001:db8::1");
    expect(normalizeIp("not-an-ip")).toBeNull();
  });

  it("extracts client IP safely from trusted proxy headers", () => {
    const vercelReq = new Request("http://localhost/api/leads", {
      headers: { "x-vercel-forwarded-for": "198.51.100.42, 10.0.0.1" },
    });
    expect(getClientIp(vercelReq)).toBe("198.51.100.42");

    // Ignores untrusted X-Forwarded-For when not behind a trusted proxy.
    const untrustedReq = new Request("http://localhost/api/leads", {
      headers: { "x-forwarded-for": "1.2.3.4" },
    });
    expect(getClientIp(untrustedReq)).toBe("unknown");

    // Trusts rightmost hop when TRUST_PROXY=true.
    process.env.TRUST_PROXY = "true";
    const trustedReq = new Request("http://localhost/api/leads", {
      headers: { "x-forwarded-for": "spoofed, 203.0.113.7, 198.51.100.9" },
    });
    expect(getClientIp(trustedReq)).toBe("198.51.100.9");
  });

  it("allows the first submission and tracks remaining quota", async () => {
    setupAtomicBucketStore();
    const result = await checkRateLimit("203.0.113.1", {
      now: new Date("2026-12-21T12:00:00.000Z"),
    });

    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(RATE_LIMIT_MAX_REQUESTS);
    expect(result.remaining).toBe(RATE_LIMIT_MAX_REQUESTS - 1);
    expect(RateLimit.findOneAndUpdate).toHaveBeenCalledWith(
      { key: "lead-submit:203.0.113.1" },
      expect.any(Array),
      {
        upsert: true,
        returnDocument: "after",
        updatePipeline: true,
      }
    );
  });

  it("allows the fifth submission and rejects the sixth within the rolling hour", async () => {
    setupAtomicBucketStore();
    const base = new Date("2026-12-21T12:00:00.000Z");

    for (let i = 0; i < 4; i++) {
      const res = await checkRateLimit("203.0.113.2", {
        now: new Date(base.getTime() + i * 60_000),
      });
      expect(res.allowed).toBe(true);
    }

    const fifth = await checkRateLimit("203.0.113.2", {
      now: new Date(base.getTime() + 4 * 60_000),
    });
    expect(fifth.allowed).toBe(true);
    expect(fifth.remaining).toBe(0);

    const sixth = await checkRateLimit("203.0.113.2", {
      now: new Date(base.getTime() + 5 * 60_000),
    });
    expect(sixth.allowed).toBe(false);
    expect(sixth.remaining).toBe(0);
    expect(sixth.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("allows a new submission once the oldest timestamp passes the rolling hour", async () => {
    setupAtomicBucketStore();
    const base = new Date("2026-12-21T12:00:00.000Z");

    for (let i = 0; i < 5; i++) {
      const res = await checkRateLimit("203.0.113.3", {
        now: new Date(base.getTime() + i * 10_000),
      });
      expect(res.allowed).toBe(true);
    }

    // Only the oldest timestamp (t=0s) has expired; the other 4 (10s..40s) remain active.
    const afterOldestExpiry = await checkRateLimit("203.0.113.3", {
      now: new Date(base.getTime() + RATE_LIMIT_WINDOW_MS + 1000),
    });
    expect(afterOldestExpiry.allowed).toBe(true);
    expect(afterOldestExpiry.remaining).toBe(0);

    // After all earlier timestamps expire (t > 1h + 40s), full quota recovers except the newest.
    const afterAllInitialExpiry = await checkRateLimit("203.0.113.3", {
      now: new Date(base.getTime() + RATE_LIMIT_WINDOW_MS + 41_000),
    });
    expect(afterAllInitialExpiry.allowed).toBe(true);
    expect(afterAllInitialExpiry.remaining).toBe(3);
  });

  it("tracks different IP addresses independently", async () => {
    setupAtomicBucketStore();
    const now = new Date("2026-12-21T12:00:00.000Z");

    for (let i = 0; i < 5; i++) {
      await checkRateLimit("203.0.113.10", { now });
    }

    const blockedIp = await checkRateLimit("203.0.113.10", { now });
    const freshIp = await checkRateLimit("203.0.113.11", { now });

    expect(blockedIp.allowed).toBe(false);
    expect(freshIp.allowed).toBe(true);
  });

  it("enforces the limit across concurrent calls against the serialized atomic bucket", async () => {
    setupAtomicBucketStore();
    const now = new Date("2026-12-21T12:00:00.000Z");

    const results = await Promise.all(
      Array.from({ length: 8 }, () => checkRateLimit("203.0.113.99", { now }))
    );

    const allowedCount = results.filter((r) => r.allowed).length;
    const rejectedCount = results.filter((r) => !r.allowed).length;

    expect(allowedCount).toBe(5);
    expect(rejectedCount).toBe(3);
  });

  it("retries once on a duplicate key race during concurrent initial bucket upsert", async () => {
    setupAtomicBucketStore();
    const duplicateKeyError = Object.assign(new Error("E11000 duplicate key"), {
      code: 11000,
    });
    const originalImpl = vi.mocked(RateLimit.findOneAndUpdate).getMockImplementation();
    vi.mocked(RateLimit.findOneAndUpdate).mockRejectedValueOnce(duplicateKeyError);
    if (originalImpl) {
      vi.mocked(RateLimit.findOneAndUpdate).mockImplementationOnce(originalImpl);
    }

    const result = await checkRateLimit("203.0.113.50");
    expect(result.allowed).toBe(true);
    expect(RateLimit.findOneAndUpdate).toHaveBeenCalledTimes(2);
  });
});
