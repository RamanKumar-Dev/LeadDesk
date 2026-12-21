import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

vi.mock("@/lib/mongodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mongodb")>();
  return {
    ...actual,
    connectToDatabase: vi.fn(),
  };
});

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rate-limit")>();
  return {
    ...actual,
    checkRateLimit: vi.fn(),
  };
});

vi.mock("@/lib/duplicate-lead", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/duplicate-lead")>();
  return {
    ...actual,
    upsertLeadWithDeduplication: vi.fn(),
  };
});

import { POST } from "@/app/api/leads/route";
import {
  DuplicateLeadConflictError,
  upsertLeadWithDeduplication,
} from "@/lib/duplicate-lead";
import { connectToDatabase } from "@/lib/mongodb";
import { checkRateLimit } from "@/lib/rate-limit";

const validPayload = {
  name: "Raman Kumar",
  email: "Raman@Example.COM",
  phone: "9876543210",
  company: "Example Technologies",
  budget: "₹1L – ₹5L",
  message: "I am interested in your services for our upcoming launch.",
};

function createJsonRequest(
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  return new Request("http://localhost:3000/api/leads", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function allowRateLimit() {
  vi.mocked(checkRateLimit).mockResolvedValueOnce({
    allowed: true,
    limit: 5,
    remaining: 4,
    retryAfterSeconds: 0,
    resetAt: new Date(Date.now() + 3600_000),
  });
}

describe("POST /api/leads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("creates a new lead and returns HTTP 201 with duplicate=false", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    allowRateLimit();
    vi.mocked(upsertLeadWithDeduplication).mockResolvedValueOnce({
      lead: {
        id: "65f1a2b3c4d5e6f7a8b9c0d1",
        name: "Raman Kumar",
        status: "new",
      },
      duplicate: false,
    });

    const response = await POST(createJsonRequest({ ...validPayload, website: "" }));
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body).toEqual({
      success: true,
      message: "Your enquiry has been submitted successfully.",
      data: {
        id: "65f1a2b3c4d5e6f7a8b9c0d1",
        name: "Raman Kumar",
        status: "new",
        duplicate: false,
      },
    });
    expect(upsertLeadWithDeduplication).toHaveBeenCalledWith({
      name: "Raman Kumar",
      email: "raman@example.com",
      phone: "9876543210",
      company: "Example Technologies",
      budget: "₹1L – ₹5L",
      message: "I am interested in your services for our upcoming launch.",
    });
  });

  it("returns HTTP 200 with duplicate=true when an existing recent lead is updated", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    allowRateLimit();
    vi.mocked(upsertLeadWithDeduplication).mockResolvedValueOnce({
      lead: {
        id: "65f1a2b3c4d5e6f7a8b9c0d1",
        name: "Raman Kumar",
        status: "qualified",
      },
      duplicate: true,
    });

    const response = await POST(createJsonRequest(validPayload));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      message: "Your enquiry has been submitted successfully.",
      data: {
        id: "65f1a2b3c4d5e6f7a8b9c0d1",
        name: "Raman Kumar",
        status: "qualified",
        duplicate: true,
      },
    });
  });

  it("silently ignores honeypot submissions without touching DB or rate limit", async () => {
    const response = await POST(
      createJsonRequest({ ...validPayload, website: "https://spam-bot.example" })
    );
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body).toEqual({
      success: true,
      message: "Your enquiry has been submitted successfully.",
    });
    expect(connectToDatabase).not.toHaveBeenCalled();
    expect(checkRateLimit).not.toHaveBeenCalled();
    expect(upsertLeadWithDeduplication).not.toHaveBeenCalled();
  });

  it("returns HTTP 429 with Retry-After when rate limit is exceeded", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(checkRateLimit).mockResolvedValueOnce({
      allowed: false,
      limit: 5,
      remaining: 0,
      retryAfterSeconds: 1800,
      resetAt: new Date(Date.now() + 1800_000),
    });

    const response = await POST(
      createJsonRequest(validPayload, { "x-real-ip": "203.0.113.5" })
    );
    const body = await response.json();

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("1800");
    expect(body).toEqual({
      success: false,
      message: "Too many submissions. Please try again later.",
    });
    expect(checkRateLimit).toHaveBeenCalledWith("203.0.113.5");
    expect(upsertLeadWithDeduplication).not.toHaveBeenCalled();
  });

  it("returns HTTP 409 when email and phone conflict across different recent leads", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    allowRateLimit();
    vi.mocked(upsertLeadWithDeduplication).mockRejectedValueOnce(
      new DuplicateLeadConflictError()
    );

    const response = await POST(createJsonRequest(validPayload));
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.success).toBe(false);
  });

  it("returns HTTP 400 for an invalid email without creating a lead", async () => {
    const response = await POST(
      createJsonRequest({ ...validPayload, email: "invalid-email" })
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.errors?.email).toBeDefined();
    expect(connectToDatabase).not.toHaveBeenCalled();
    expect(upsertLeadWithDeduplication).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for an invalid Indian phone number", async () => {
    const response = await POST(
      createJsonRequest({ ...validPayload, phone: "5123456789" })
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.errors?.phone).toBeDefined();
    expect(upsertLeadWithDeduplication).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 when required fields are missing", async () => {
    const response = await POST(createJsonRequest({}));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.errors?.name).toBeDefined();
    expect(body.errors?.email).toBeDefined();
    expect(body.errors?.phone).toBeDefined();
    expect(body.errors?.company).toBeDefined();
    expect(body.errors?.budget).toBeDefined();
    expect(body.errors?.message).toBeDefined();
    expect(upsertLeadWithDeduplication).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for an invalid budget option", async () => {
    const response = await POST(
      createJsonRequest({ ...validPayload, budget: "₹1Cr+" })
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.errors?.budget).toBeDefined();
    expect(upsertLeadWithDeduplication).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for client-supplied server-managed fields", async () => {
    const response = await POST(
      createJsonRequest({ ...validPayload, status: "qualified" })
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(upsertLeadWithDeduplication).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 for malformed JSON", async () => {
    const request = new Request("http://localhost:3000/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not valid json",
    });

    const response = await POST(request);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body).toEqual({
      success: false,
      message: "Invalid JSON payload.",
    });
    expect(connectToDatabase).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 without leaking internal details on database failure", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    allowRateLimit();
    vi.mocked(upsertLeadWithDeduplication).mockRejectedValueOnce(
      new Error("MongoServerError: secret internal failure")
    );

    const response = await POST(createJsonRequest(validPayload));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toEqual({
      success: false,
      message: "Something went wrong. Please try again later.",
    });
    expect(JSON.stringify(body)).not.toContain("secret internal failure");
  });
});
