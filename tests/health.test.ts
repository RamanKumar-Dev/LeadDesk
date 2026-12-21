import { beforeEach, describe, expect, it, vi } from "vitest";
import { EnvConfigError } from "@/lib/env";
import { DatabaseConnectionError } from "@/lib/mongodb";

vi.mock("@/lib/mongodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mongodb")>();
  return {
    ...actual,
    pingDatabase: vi.fn(),
  };
});

import { GET } from "@/app/api/health/route";
import { pingDatabase } from "@/lib/mongodb";

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("returns 200 when database ping succeeds", async () => {
    vi.mocked(pingDatabase).mockResolvedValueOnce(18);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: "ok",
      database: "connected",
      latencyMs: 18,
    });
    expect(typeof body.timestamp).toBe("string");
  });

  it("returns 503 when MONGODB_URI is missing or invalid", async () => {
    vi.mocked(pingDatabase).mockRejectedValueOnce(
      new EnvConfigError("MONGODB_URI missing", ["MONGODB_URI"])
    );

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      status: "error",
      database: "disconnected",
      error: "Database configuration is missing or invalid.",
    });
  });

  it("returns 503 without leaking internal details when ping fails", async () => {
    vi.mocked(pingDatabase).mockRejectedValueOnce(
      new DatabaseConnectionError("secret stack trace")
    );

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({
      status: "error",
      database: "disconnected",
      error: "Unable to connect to the database.",
    });
    expect(JSON.stringify(body)).not.toContain("secret stack trace");
  });
});
