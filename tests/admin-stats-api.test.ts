import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    requireAdmin: vi.fn(),
  };
});

vi.mock("@/lib/mongodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mongodb")>();
  return {
    ...actual,
    connectToDatabase: vi.fn(),
  };
});

vi.mock("@/models/Lead", () => ({
  default: {
    aggregate: vi.fn(),
  },
}));

import { GET } from "@/app/api/admin/stats/route";
import { UnauthorizedError, requireAdmin } from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import Lead from "@/models/Lead";

describe("GET /api/admin/stats (unit tests)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("returns HTTP 401 when unauthenticated", async () => {
    vi.mocked(requireAdmin).mockRejectedValueOnce(new UnauthorizedError());

    const response = await GET();
    expect(response.status).toBe(401);
    expect(connectToDatabase).not.toHaveBeenCalled();
  });

  it("returns aggregated status counts and total lead count", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(Lead.aggregate).mockResolvedValueOnce([
      { _id: "new", count: 4 },
      { _id: "contacted", count: 2 },
      { _id: "qualified", count: 3 },
      { _id: "lost", count: 1 },
    ] as never);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(body).toEqual({
      success: true,
      data: {
        total: 10,
        new: 4,
        contacted: 2,
        qualified: 3,
        lost: 1,
      },
    });
  });

  it("handles an empty database gracefully with zero counts", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(Lead.aggregate).mockResolvedValueOnce([] as never);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      data: {
        total: 0,
        new: 0,
        contacted: 0,
        qualified: 0,
        lost: 0,
      },
    });
  });
});
