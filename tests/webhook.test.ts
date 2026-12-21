import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

vi.mock("@/models/WebhookEvent", () => ({
  default: {
    create: vi.fn(),
    findOneAndUpdate: vi.fn(),
    updateOne: vi.fn(),
  },
}));

import {
  buildQualifiedLeadPayload,
  claimEligibleWebhookEvent,
  deliverWebhookEvent,
  scheduleWebhookRetry,
  shouldRetryHttpStatus,
  signWebhookPayload,
} from "@/lib/webhook";
import WebhookEvent, { type WebhookEventRecord } from "@/models/WebhookEvent";

const sampleLead = {
  _id: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b9c0d1"),
  name: "Raman Kumar",
  email: "raman@example.com",
  phone: "9876543210",
  company: "Example Company",
  budget: "₹5L – ₹10L" as const,
  message: "Interested in the service",
  status: "qualified" as const,
};

function makeEvent(overrides: Partial<WebhookEventRecord> = {}): WebhookEventRecord {
  const now = new Date("2026-12-21T12:00:00.000Z");
  return {
    eventId: "evt-12345",
    event: "lead.qualified",
    leadId: sampleLead._id,
    payload: buildQualifiedLeadPayload(sampleLead, "evt-12345", now),
    status: "processing",
    attempts: 1,
    maxAttempts: 5,
    nextAttemptAt: now,
    lastAttemptAt: now,
    deliveredAt: null,
    leaseExpiresAt: new Date(now.getTime() + 120_000),
    lastError: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("webhook service (unit tests)", () => {
  const originalUrl = process.env.QUALIFIED_LEAD_WEBHOOK_URL;
  const originalSecret = process.env.WEBHOOK_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.QUALIFIED_LEAD_WEBHOOK_URL = "https://receiver.example/webhook";
    process.env.WEBHOOK_SECRET = "test-webhook-secret-value";
  });

  afterEach(() => {
    if (originalUrl === undefined) {
      delete process.env.QUALIFIED_LEAD_WEBHOOK_URL;
    } else {
      process.env.QUALIFIED_LEAD_WEBHOOK_URL = originalUrl;
    }
    if (originalSecret === undefined) {
      delete process.env.WEBHOOK_SECRET;
    } else {
      process.env.WEBHOOK_SECRET = originalSecret;
    }
  });

  it("builds the expected JSON payload and HMAC SHA-256 signature", () => {
    const now = new Date("2026-12-21T12:00:00.000Z");
    const payload = buildQualifiedLeadPayload(sampleLead, "evt-abc", now);

    expect(payload).toEqual({
      event: "lead.qualified",
      eventId: "evt-abc",
      timestamp: "2026-12-21T12:00:00.000Z",
      data: {
        leadId: sampleLead._id.toString(),
        name: "Raman Kumar",
        email: "raman@example.com",
        phone: "9876543210",
        company: "Example Company",
        budget: "₹5L – ₹10L",
        message: "Interested in the service",
        status: "qualified",
      },
    });

    const raw = JSON.stringify(payload);
    const sig1 = signWebhookPayload(raw, "test-secret");
    const sig2 = signWebhookPayload(raw, "test-secret");
    const sigWrong = signWebhookPayload(raw, "other-secret");

    expect(sig1).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(sig1).toBe(sig2);
    expect(sig1).not.toBe(sigWrong);
  });

  it("classifies retryable vs permanent HTTP statuses accurately", () => {
    expect(shouldRetryHttpStatus(408)).toBe(true);
    expect(shouldRetryHttpStatus(429)).toBe(true);
    expect(shouldRetryHttpStatus(500)).toBe(true);
    expect(shouldRetryHttpStatus(503)).toBe(true);

    expect(shouldRetryHttpStatus(400)).toBe(false);
    expect(shouldRetryHttpStatus(401)).toBe(false);
    expect(shouldRetryHttpStatus(403)).toBe(false);
    expect(shouldRetryHttpStatus(404)).toBe(false);
    expect(shouldRetryHttpStatus(422)).toBe(false);
  });

  it("schedules exponential backoff (1m, 5m, 15m, 60m)", () => {
    const base = new Date("2026-12-21T12:00:00.000Z");
    expect(scheduleWebhookRetry(1, base).getTime() - base.getTime()).toBe(60_000);
    expect(scheduleWebhookRetry(2, base).getTime() - base.getTime()).toBe(300_000);
    expect(scheduleWebhookRetry(3, base).getTime() - base.getTime()).toBe(900_000);
    expect(scheduleWebhookRetry(4, base).getTime() - base.getTime()).toBe(3_600_000);
  });

  it("delivers successfully on HTTP 2xx and retains stable eventId header", async () => {
    const event = makeEvent();
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response("ok", { status: 200 })
    );

    const outcome = await deliverWebhookEvent(event, { fetchFn: fetchMock });

    expect(outcome).toEqual({ status: "delivered", httpStatus: 200 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Webhook-Event"]).toBe("lead.qualified");
    expect(headers["X-Webhook-Event-Id"]).toBe("evt-12345");
    expect(headers["X-Webhook-Signature"]).toMatch(/^sha256=/);
    expect(WebhookEvent.updateOne).toHaveBeenCalledWith(
      { eventId: "evt-12345" },
      expect.objectContaining({
        $set: expect.objectContaining({ status: "delivered" }),
      })
    );
  });

  it("never retries an already delivered event", async () => {
    const fetchMock = vi.fn();
    const outcome = await deliverWebhookEvent(makeEvent({ status: "delivered" }), {
      fetchFn: fetchMock,
    });

    expect(outcome).toEqual({ status: "delivered" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("schedules retry on network failure, HTTP 429, and HTTP 500", async () => {
    const networkFetch = vi.fn().mockRejectedValueOnce(new Error("ECONNRESET"));
    expect((await deliverWebhookEvent(makeEvent(), { fetchFn: networkFetch })).status).toBe("retried");

    const rateLimitFetch = vi.fn().mockResolvedValueOnce(
      new Response("slow down", { status: 429, headers: { "Retry-After": "120" } })
    );
    expect((await deliverWebhookEvent(makeEvent(), { fetchFn: rateLimitFetch })).status).toBe("retried");

    const serverErrorFetch = vi.fn().mockResolvedValueOnce(
      new Response("error", { status: 500 })
    );
    expect((await deliverWebhookEvent(makeEvent(), { fetchFn: serverErrorFetch })).status).toBe("retried");
  });

  it("does not retry permanent HTTP 400 or 401 errors", async () => {
    const badReqFetch = vi.fn().mockResolvedValueOnce(
      new Response("bad request", { status: 400 })
    );
    expect((await deliverWebhookEvent(makeEvent(), { fetchFn: badReqFetch })).status).toBe("failed");

    const unauthFetch = vi.fn().mockResolvedValueOnce(
      new Response("unauthorized", { status: 401 })
    );
    expect((await deliverWebhookEvent(makeEvent(), { fetchFn: unauthFetch })).status).toBe("failed");
  });

  it("marks event permanently failed when maxAttempts is exhausted", async () => {
    const serverErrorFetch = vi.fn().mockResolvedValueOnce(
      new Response("error", { status: 500 })
    );
    const outcome = await deliverWebhookEvent(
      makeEvent({ attempts: 5, maxAttempts: 5 }),
      { fetchFn: serverErrorFetch }
    );

    expect(outcome).toEqual({ status: "failed", httpStatus: 500 });
    expect(WebhookEvent.updateOne).toHaveBeenCalledWith(
      { eventId: "evt-12345" },
      expect.objectContaining({
        $set: expect.objectContaining({ status: "failed" }),
      })
    );
  });

  it("claims either due pending events or expired-lease processing events atomically", async () => {
    const now = new Date("2026-12-21T12:00:00.000Z");
    vi.mocked(WebhookEvent.findOneAndUpdate).mockReturnValueOnce({
      lean: vi.fn(async () => makeEvent()),
    } as never);

    const claimed = await claimEligibleWebhookEvent(now);
    expect(claimed?.eventId).toBe("evt-12345");
    expect(WebhookEvent.findOneAndUpdate).toHaveBeenCalledWith(
      {
        $or: [
          { status: "pending", nextAttemptAt: { $lte: now } },
          { status: "processing", leaseExpiresAt: { $lte: now } },
        ],
      },
      expect.objectContaining({
        $set: expect.objectContaining({ status: "processing" }),
        $inc: { attempts: 1 },
      }),
      {
        sort: { nextAttemptAt: 1 },
        returnDocument: "after",
      }
    );
  });
});
