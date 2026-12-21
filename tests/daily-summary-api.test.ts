import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

vi.mock("@/lib/mongodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mongodb")>();
  return {
    ...actual,
    connectToDatabase: vi.fn(),
  };
});

vi.mock("@/lib/daily-summary", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/daily-summary")>();
  return {
    ...actual,
    generateDailySummary: vi.fn(),
  };
});

import { GET } from "@/app/api/cron/daily/route";
import { generateDailySummary } from "@/lib/daily-summary";
import { connectToDatabase } from "@/lib/mongodb";

describe("GET /api/cron/daily (unit tests)", () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.CRON_SECRET = "daily-cron-secret-test-value-1234";
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalSecret;
    }
  });

  it("returns HTTP 500 when CRON_SECRET is missing", async () => {
    delete process.env.CRON_SECRET;

    const response = await GET(
      new Request("http://localhost:3000/api/cron/daily", {
        headers: { "x-cron-secret": "anything" },
      })
    );
    expect(response.status).toBe(500);
    expect(connectToDatabase).not.toHaveBeenCalled();
    expect(generateDailySummary).not.toHaveBeenCalled();
  });

  it("returns HTTP 401 for missing or invalid x-cron-secret without hitting DB", async () => {
    const missingHeader = await GET(
      new Request("http://localhost:3000/api/cron/daily")
    );
    expect(missingHeader.status).toBe(401);

    const wrongSecret = await GET(
      new Request("http://localhost:3000/api/cron/daily", {
        headers: { "x-cron-secret": "wrong-secret" },
      })
    );
    expect(wrongSecret.status).toBe(401);
    expect(connectToDatabase).not.toHaveBeenCalled();
    expect(generateDailySummary).not.toHaveBeenCalled();
  });

  it("returns HTTP 200 with report and no-store header for valid secret", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(generateDailySummary).mockResolvedValueOnce({
      date: "2026-12-20",
      timezone: "Asia/Kolkata",
      period: {
        start: "2026-12-19T18:30:00.000Z",
        end: "2026-12-20T18:30:00.000Z",
      },
      totalLeads: 3,
      statusBreakdown: { new: 2, contacted: 0, qualified: 1, lost: 0 },
      budgetBreakdown: {
        "Below ₹1 lakh": 1,
        "₹1L – ₹5L": 2,
        "₹5L – ₹10L": 0,
        "Above ₹10 lakh": 0,
      },
    });

    const response = await GET(
      new Request("http://localhost:3000/api/cron/daily", {
        headers: { "x-cron-secret": "daily-cron-secret-test-value-1234" },
      })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(body.success).toBe(true);
    expect(body.report.totalLeads).toBe(3);
  });

  it("returns generic HTTP 500 without leaking internals on database failure", async () => {
    vi.mocked(connectToDatabase).mockRejectedValueOnce(
      new Error("mongodb://user:secret@host/db failed")
    );

    const response = await GET(
      new Request("http://localhost:3000/api/cron/daily", {
        headers: { "x-cron-secret": "daily-cron-secret-test-value-1234" },
      })
    );
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toEqual({
      success: false,
      message: "Unable to generate daily summary.",
    });
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});
