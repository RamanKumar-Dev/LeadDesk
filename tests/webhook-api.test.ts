import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

vi.mock("@/lib/mongodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mongodb")>();
  return {
    ...actual,
    connectToDatabase: vi.fn(),
  };
});

vi.mock("@/lib/webhook", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/webhook")>();
  return {
    ...actual,
    processPendingWebhookEvents: vi.fn(),
  };
});

import { POST } from "@/app/api/cron/webhooks/route";
import { connectToDatabase } from "@/lib/mongodb";
import { processPendingWebhookEvents } from "@/lib/webhook";

describe("POST /api/cron/webhooks (unit tests)", () => {
  const originalSecret = process.env.WEBHOOK_CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.WEBHOOK_CRON_SECRET = "super-secret-cron-token-12345";
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.WEBHOOK_CRON_SECRET;
    } else {
      process.env.WEBHOOK_CRON_SECRET = originalSecret;
    }
  });

  it("returns HTTP 500 when WEBHOOK_CRON_SECRET is missing", async () => {
    delete process.env.WEBHOOK_CRON_SECRET;

    const response = await POST(
      new Request("http://localhost:3000/api/cron/webhooks", {
        method: "POST",
        headers: { Authorization: "Bearer anything" },
      })
    );
    expect(response.status).toBe(500);
    expect(processPendingWebhookEvents).not.toHaveBeenCalled();
  });

  it("returns HTTP 401 for missing or invalid bearer secret", async () => {
    const missingAuth = await POST(
      new Request("http://localhost:3000/api/cron/webhooks", { method: "POST" })
    );
    expect(missingAuth.status).toBe(401);

    const wrongAuth = await POST(
      new Request("http://localhost:3000/api/cron/webhooks", {
        method: "POST",
        headers: { Authorization: "Bearer wrong-secret" },
      })
    );
    expect(wrongAuth.status).toBe(401);
    expect(processPendingWebhookEvents).not.toHaveBeenCalled();
  });

  it("processes pending webhook events and returns summary for valid bearer secret", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(processPendingWebhookEvents).mockResolvedValueOnce({
      processed: 5,
      delivered: 3,
      retried: 1,
      failed: 1,
    });

    const response = await POST(
      new Request("http://localhost:3000/api/cron/webhooks", {
        method: "POST",
        headers: { Authorization: "Bearer super-secret-cron-token-12345" },
      })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      processed: 5,
      delivered: 3,
      retried: 1,
      failed: 1,
    });
  });
});
