import { isIP } from "node:net";
import RateLimit from "@/models/RateLimit";

export const RATE_LIMIT_MAX_REQUESTS = 5;
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const LOGIN_RATE_LIMIT_MAX_ATTEMPTS = 5;
export const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_UPSERT_RETRIES = 3;

export interface RateLimitOptions {
  namespace?: string;
  maxRequests?: number;
  windowMs?: number;
  now?: Date;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: Date;
}

/**
 * Normalizes a candidate IP string (IPv4 or IPv6) and validates it using Node's net.isIP.
 * Returns null if the input is not a valid IP address.
 */
export function normalizeIp(raw: string): string | null {
  let candidate = raw.trim();
  if (!candidate) {
    return null;
  }

  // Strip surrounding brackets from IPv6 addresses like "[::1]".
  if (candidate.startsWith("[") && candidate.endsWith("]")) {
    candidate = candidate.slice(1, -1);
  }

  // Unwrap IPv4-mapped IPv6 addresses like "::ffff:127.0.0.1".
  if (candidate.toLowerCase().startsWith("::ffff:")) {
    const mappedIpv4 = candidate.slice(7);
    if (isIP(mappedIpv4) === 4) {
      return mappedIpv4;
    }
  }

  const version = isIP(candidate);
  if (version === 0) {
    return null;
  }

  return version === 6 ? candidate.toLowerCase() : candidate;
}

/**
 * Extracts the client IP from trusted deployment proxy headers.
 * Avoids blindly trusting user-supplied leftmost X-Forwarded-For values unless
 * running behind a trusted proxy environment (Vercel or TRUST_PROXY=true).
 *
 * When no valid trusted IP header is available, returns "unknown" so requests
 * still share a conservative rate-limit bucket instead of bypassing limits.
 */
export function getClientIp(request: Request): string {
  const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const firstHop = vercelForwarded.split(",")[0] ?? "";
    const normalized = normalizeIp(firstHop);
    if (normalized) {
      return normalized;
    }
  }

  const cloudflareIp = request.headers.get("cf-connecting-ip");
  if (cloudflareIp) {
    const normalized = normalizeIp(cloudflareIp);
    if (normalized) {
      return normalized;
    }
  }

  const realIp = request.headers.get("x-real-ip");
  if (realIp) {
    const normalized = normalizeIp(realIp);
    if (normalized) {
      return normalized;
    }
  }

  const trustProxy =
    process.env.VERCEL === "1" || process.env.TRUST_PROXY === "true";

  if (trustProxy) {
    const forwardedFor = request.headers.get("x-forwarded-for");
    if (forwardedFor) {
      const hops = forwardedFor.split(",");
      // Take the rightmost valid IP appended by the closest trusted proxy.
      for (let i = hops.length - 1; i >= 0; i--) {
        const normalized = normalizeIp(hops[i] ?? "");
        if (normalized) {
          return normalized;
        }
      }
    }
  }

  return "unknown";
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === 11000
  );
}

/**
 * Atomically enforces a rolling-window rate limit backed by MongoDB.
 *
 * Uses a single-document aggregation-pipeline findOneAndUpdate so concurrent
 * requests for the same IP are strictly serialized by MongoDB's document write
 * lock. The rolling window is evaluated directly against stored timestamps,
 * never relying on eventual TTL index deletion.
 */
export async function checkRateLimit(
  clientIp: string,
  options: RateLimitOptions = {}
): Promise<RateLimitResult> {
  const namespace = options.namespace ?? "lead-submit";
  const maxRequests = options.maxRequests ?? RATE_LIMIT_MAX_REQUESTS;
  const windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
  const now = options.now ?? new Date();
  const windowStart = new Date(now.getTime() - windowMs);
  const expiresAt = new Date(now.getTime() + Math.max(RATE_LIMIT_TTL_MS, windowMs * 2));

  const normalizedIp = normalizeIp(clientIp) ?? "unknown";
  const key = `${namespace}:${normalizedIp}`;

  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_UPSERT_RETRIES; attempt++) {
    try {
      const updated = await RateLimit.findOneAndUpdate(
        { key },
        [
          {
            $set: {
              key,
              activeTimestamps: {
                $filter: {
                  input: { $ifNull: ["$timestamps", []] },
                  as: "ts",
                  cond: { $gt: ["$$ts", windowStart] },
                },
              },
            },
          },
          {
            $set: {
              timestamps: {
                $cond: [
                  { $lt: [{ $size: "$activeTimestamps" }, maxRequests] },
                  { $concatArrays: ["$activeTimestamps", [now]] },
                  "$activeTimestamps",
                ],
              },
              lastAllowed: {
                $lt: [{ $size: "$activeTimestamps" }, maxRequests],
              },
              expiresAt,
            },
          },
          {
            $unset: "activeTimestamps",
          },
        ],
        {
          upsert: true,
          returnDocument: "after",
          updatePipeline: true,
        }
      );

      if (!updated) {
        throw new Error("Rate limit update returned no document.");
      }

      const activeTimestamps = updated.timestamps;
      const allowed = updated.lastAllowed;
      const remaining = Math.max(0, maxRequests - activeTimestamps.length);

      let resetAt = new Date(now.getTime() + windowMs);
      if (activeTimestamps.length > 0) {
        const oldestMs = Math.min(
          ...activeTimestamps.map((timestamp) => new Date(timestamp).getTime())
        );
        resetAt = new Date(oldestMs + windowMs);
      }

      const retryAfterSeconds = allowed
        ? 0
        : Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000));

      return {
        allowed,
        limit: maxRequests,
        remaining,
        retryAfterSeconds,
        resetAt,
      };
    } catch (error: unknown) {
      lastError = error;
      if (isDuplicateKeyError(error) && attempt < MAX_UPSERT_RETRIES) {
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}

/**
 * Clears the rate-limit bucket for a client IP within a namespace.
 * Used to reset failed admin login counters after a successful sign-in.
 */
export async function resetRateLimit(
  clientIp: string,
  namespace: string
): Promise<void> {
  const normalizedIp = normalizeIp(clientIp) ?? "unknown";
  const key = `${namespace}:${normalizedIp}`;
  await RateLimit.deleteOne({ key });
}
