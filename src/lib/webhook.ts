import { createHmac, randomUUID } from "node:crypto";
import type { ClientSession, Types } from "mongoose";
import WebhookEvent, {
  type QualifiedLeadWebhookPayload,
  type WebhookEventRecord,
} from "@/models/WebhookEvent";
import type { LeadBudget, LeadStatus } from "@/types/lead";

export const WEBHOOK_EVENT_QUALIFIED = "lead.qualified";
export const DEFAULT_WEBHOOK_MAX_ATTEMPTS = 5;
export const WEBHOOK_REQUEST_TIMEOUT_MS = 10_000;
export const WEBHOOK_LEASE_DURATION_MS = 2 * 60 * 1000;
const MAX_RETRY_AFTER_MS = 60 * 60 * 1000;

// Backoff delays after attempt 1, 2, 3, 4 (in milliseconds).
const BACKOFF_DELAYS_MS = [
  1 * 60 * 1000, // 1 minute
  5 * 60 * 1000, // 5 minutes
  15 * 60 * 1000, // 15 minutes
  60 * 60 * 1000, // 60 minutes
] as const;

export interface WebhookConfig {
  url: string | null;
  secret: string | null;
  maxAttempts: number;
}

export interface LeadSnapshotForWebhook {
  _id: Types.ObjectId;
  name: string;
  email: string;
  phone: string;
  company: string;
  budget: LeadBudget;
  message: string;
  status: LeadStatus;
}

export interface WebhookDeliveryOutcome {
  status: "delivered" | "retried" | "failed";
  httpStatus?: number;
}

export interface WebhookProcessingSummary {
  processed: number;
  delivered: number;
  retried: number;
  failed: number;
}

export function getWebhookConfig(): WebhookConfig {
  const rawUrl = process.env.QUALIFIED_LEAD_WEBHOOK_URL?.trim();
  const rawSecret = process.env.WEBHOOK_SECRET?.trim();
  const rawMax = process.env.WEBHOOK_MAX_ATTEMPTS?.trim();

  let url: string | null = null;
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        url = parsed.toString();
      }
    } catch {
      url = null;
    }
  }

  let maxAttempts = DEFAULT_WEBHOOK_MAX_ATTEMPTS;
  if (rawMax && /^\d+$/.test(rawMax)) {
    const parsedMax = Number.parseInt(rawMax, 10);
    if (parsedMax >= 1 && parsedMax <= 20) {
      maxAttempts = parsedMax;
    }
  }

  return {
    url,
    secret: rawSecret && rawSecret.length > 0 ? rawSecret : null,
    maxAttempts,
  };
}

export function buildQualifiedLeadPayload(
  lead: LeadSnapshotForWebhook,
  eventId: string,
  timestamp: Date = new Date()
): QualifiedLeadWebhookPayload {
  return {
    event: WEBHOOK_EVENT_QUALIFIED,
    eventId,
    timestamp: timestamp.toISOString(),
    data: {
      leadId: lead._id.toString(),
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      company: lead.company,
      budget: lead.budget,
      message: lead.message,
      status: lead.status,
    },
  };
}

/**
 * Computes an HMAC SHA-256 signature over the exact raw JSON body string.
 */
export function signWebhookPayload(rawBody: string, secret: string): string {
  const digest = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return `sha256=${digest}`;
}

/**
 * Retries transient HTTP statuses (408, 429, 5xx) and avoids retrying
 * permanent client errors (400, 401, 403, 404, 422, etc.).
 */
export function shouldRetryHttpStatus(status: number): boolean {
  if (status === 408 || status === 429) {
    return true;
  }
  return status >= 500 && status <= 599;
}

function parseRetryAfterMs(retryAfterHeader: string | null, now: Date): number | null {
  if (!retryAfterHeader) {
    return null;
  }
  const trimmed = retryAfterHeader.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const delta = dateMs - now.getTime();
    if (delta > 0) {
      return Math.min(delta, MAX_RETRY_AFTER_MS);
    }
  }
  return null;
}

/**
 * Calculates the next retry timestamp using bounded exponential backoff
 * (1m, 5m, 15m, 60m), honoring a bounded Retry-After header when provided.
 */
export function scheduleWebhookRetry(
  attempts: number,
  now: Date = new Date(),
  retryAfterHeader: string | null = null
): Date {
  const index = Math.max(0, Math.min(attempts - 1, BACKOFF_DELAYS_MS.length - 1));
  const backoffMs = BACKOFF_DELAYS_MS[index] ?? 60 * 60 * 1000;
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader, now);
  const delayMs = retryAfterMs !== null ? Math.max(backoffMs, retryAfterMs) : backoffMs;
  return new Date(now.getTime() + Math.min(delayMs, MAX_RETRY_AFTER_MS));
}

function truncateError(message: string): string {
  return message.length > 500 ? `${message.slice(0, 497)}...` : message;
}

/**
 * Creates a persistent webhook outbox event for a newly qualified lead.
 * Accepts an optional Mongoose ClientSession so it can participate in the
 * same transaction as the lead status update.
 */
export async function createWebhookEvent(
  lead: LeadSnapshotForWebhook,
  options: { session?: ClientSession; now?: Date; maxAttempts?: number } = {}
): Promise<WebhookEventRecord> {
  const now = options.now ?? new Date();
  const config = getWebhookConfig();
  const eventId = randomUUID();
  const payload = buildQualifiedLeadPayload(lead, eventId, now);

  const [created] = await WebhookEvent.create(
    [
      {
        eventId,
        event: WEBHOOK_EVENT_QUALIFIED,
        leadId: lead._id,
        payload,
        status: "pending",
        attempts: 0,
        maxAttempts: options.maxAttempts ?? config.maxAttempts,
        nextAttemptAt: now,
        lastAttemptAt: null,
        deliveredAt: null,
        leaseExpiresAt: null,
        lastError: null,
      },
    ],
    options.session ? { session: options.session } : undefined
  );

  if (!created) {
    throw new Error("Failed to create webhook event record.");
  }

  console.info("[webhook] Event created", {
    eventId,
    leadId: lead._id.toString(),
    event: WEBHOOK_EVENT_QUALIFIED,
  });

  return created;
}

/**
 * Atomically claims a single eligible pending event or expired-lease processing event.
 */
export async function claimEligibleWebhookEvent(
  now: Date = new Date()
): Promise<WebhookEventRecord | null> {
  const leaseExpiresAt = new Date(now.getTime() + WEBHOOK_LEASE_DURATION_MS);

  const claimed = await WebhookEvent.findOneAndUpdate(
    {
      $or: [
        { status: "pending", nextAttemptAt: { $lte: now } },
        { status: "processing", leaseExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: {
        status: "processing",
        lastAttemptAt: now,
        leaseExpiresAt,
      },
      $inc: {
        attempts: 1,
      },
    },
    {
      sort: { nextAttemptAt: 1 },
      returnDocument: "after",
    }
  ).lean<WebhookEventRecord | null>();

  return claimed;
}

/**
 * Attempts HTTP delivery for a claimed webhook event and updates its state.
 * Never throws for delivery failures; records status, retry schedule, or failure.
 */
export async function deliverWebhookEvent(
  event: WebhookEventRecord,
  options: { now?: Date; fetchFn?: typeof fetch } = {}
): Promise<WebhookDeliveryOutcome> {
  const now = options.now ?? new Date();
  const fetchImpl = options.fetchFn ?? fetch;
  const config = getWebhookConfig();

  if (event.status === "delivered") {
    return { status: "delivered" };
  }

  const attempt = event.attempts;

  if (!config.url || !config.secret) {
    const errorMessage = !config.url
      ? "Webhook URL is not configured."
      : "Webhook secret is not configured.";
    const nextAttemptAt = scheduleWebhookRetry(attempt, now);
    const exhausted = attempt >= event.maxAttempts;

    console.warn("[webhook] Configuration missing", {
      eventId: event.eventId,
      leadId: event.leadId.toString(),
      attempt,
    });

    await WebhookEvent.updateOne(
      { eventId: event.eventId },
      {
        $set: {
          status: exhausted ? "failed" : "pending",
          nextAttemptAt,
          leaseExpiresAt: null,
          lastError: errorMessage,
        },
      }
    );

    return { status: exhausted ? "failed" : "retried" };
  }

  const rawBody = JSON.stringify(event.payload);
  const signature = signWebhookPayload(rawBody, config.secret);

  console.info("[webhook] Delivery attempted", {
    eventId: event.eventId,
    leadId: event.leadId.toString(),
    attempt,
  });

  try {
    const response = await fetchImpl(config.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Event": event.event,
        "X-Webhook-Event-Id": event.eventId,
        "X-Webhook-Signature": signature,
      },
      body: rawBody,
      signal: AbortSignal.timeout(WEBHOOK_REQUEST_TIMEOUT_MS),
    });

    if (response.ok) {
      await WebhookEvent.updateOne(
        { eventId: event.eventId },
        {
          $set: {
            status: "delivered",
            deliveredAt: now,
            leaseExpiresAt: null,
            lastError: null,
          },
        }
      );

      console.info("[webhook] Delivery succeeded", {
        eventId: event.eventId,
        leadId: event.leadId.toString(),
        attempt,
        httpStatus: response.status,
      });

      return { status: "delivered", httpStatus: response.status };
    }

    const retryable = shouldRetryHttpStatus(response.status);
    const exhausted = attempt >= event.maxAttempts;
    const errorMessage = truncateError(
      `Webhook endpoint returned HTTP ${response.status}.`
    );

    if (retryable && !exhausted) {
      const retryAfter = response.headers.get("retry-after");
      const nextAttemptAt = scheduleWebhookRetry(attempt, now, retryAfter);

      await WebhookEvent.updateOne(
        { eventId: event.eventId },
        {
          $set: {
            status: "pending",
            nextAttemptAt,
            leaseExpiresAt: null,
            lastError: errorMessage,
          },
        }
      );

      console.warn("[webhook] Delivery retry scheduled", {
        eventId: event.eventId,
        leadId: event.leadId.toString(),
        attempt,
        httpStatus: response.status,
      });

      return { status: "retried", httpStatus: response.status };
    }

    await WebhookEvent.updateOne(
      { eventId: event.eventId },
      {
        $set: {
          status: "failed",
          leaseExpiresAt: null,
          lastError: errorMessage,
        },
      }
    );

    console.error("[webhook] Event permanently failed", {
      eventId: event.eventId,
      leadId: event.leadId.toString(),
      attempt,
      httpStatus: response.status,
    });

    return { status: "failed", httpStatus: response.status };
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Network delivery error.";
    const errorMessage = truncateError(rawMessage);
    const exhausted = attempt >= event.maxAttempts;

    if (!exhausted) {
      const nextAttemptAt = scheduleWebhookRetry(attempt, now);
      await WebhookEvent.updateOne(
        { eventId: event.eventId },
        {
          $set: {
            status: "pending",
            nextAttemptAt,
            leaseExpiresAt: null,
            lastError: errorMessage,
          },
        }
      );

      console.warn("[webhook] Delivery retry scheduled", {
        eventId: event.eventId,
        leadId: event.leadId.toString(),
        attempt,
      });

      return { status: "retried" };
    }

    await WebhookEvent.updateOne(
      { eventId: event.eventId },
      {
        $set: {
          status: "failed",
          leaseExpiresAt: null,
          lastError: errorMessage,
        },
      }
    );

    console.error("[webhook] Event permanently failed", {
      eventId: event.eventId,
      leadId: event.leadId.toString(),
      attempt,
    });

    return { status: "failed" };
  }
}

/**
 * Claims and delivers a bounded batch of eligible pending/expired-lease webhook events.
 */
export async function processPendingWebhookEvents(
  options: { limit?: number; now?: Date; fetchFn?: typeof fetch } = {}
): Promise<WebhookProcessingSummary> {
  const limit = Math.max(1, Math.min(options.limit ?? 10, 50));
  const now = options.now ?? new Date();

  const summary: WebhookProcessingSummary = {
    processed: 0,
    delivered: 0,
    retried: 0,
    failed: 0,
  };

  for (let i = 0; i < limit; i++) {
    const claimed = await claimEligibleWebhookEvent(now);
    if (!claimed) {
      break;
    }

    summary.processed += 1;
    const outcome = await deliverWebhookEvent(claimed, {
      now,
      fetchFn: options.fetchFn,
    });

    if (outcome.status === "delivered") {
      summary.delivered += 1;
    } else if (outcome.status === "retried") {
      summary.retried += 1;
    } else {
      summary.failed += 1;
    }
  }

  console.info("[webhook] Worker processing summary", summary);
  return summary;
}
