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
    find: vi.fn(),
  },
}));

import { GET } from "@/app/api/admin/export/route";
import { UnauthorizedError, requireAdmin } from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import Lead from "@/models/Lead";

function mockExportChain<T>(docs: T[]) {
  const chain = {
    sort: vi.fn(() => chain),
    select: vi.fn(() => chain),
    lean: vi.fn(async () => docs),
  };
  return chain;
}

const sampleLeads = [
  {
    _id: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b9c0d1"),
    name: "Raman Kumar",
    email: "raman@example.com",
    phone: "9876543210",
    company: "Example, Technologies",
    budget: "₹1L – ₹5L" as const,
    status: "qualified" as const,
    message: '=HYPERLINK("https://evil.example")',
    createdAt: new Date("2026-12-20T10:00:00.000Z"),
    updatedAt: new Date("2026-12-21T10:00:00.000Z"),
    internalSecretField: "should-not-appear",
  },
  {
    _id: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b9c0d2"),
    name: "Priya Sharma",
    email: "priya@example.com",
    phone: "9123456789",
    company: "Acme Corp",
    budget: "Below ₹1 lakh" as const,
    status: "new" as const,
    message: "Line 1\nLine 2",
    createdAt: new Date("2026-12-19T10:00:00.000Z"),
    updatedAt: new Date("2026-12-19T10:00:00.000Z"),
  },
];

describe("GET /api/admin/export (unit tests)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("returns HTTP 401 when unauthenticated", async () => {
    vi.mocked(requireAdmin).mockRejectedValueOnce(new UnauthorizedError());

    const response = await GET(new Request("http://localhost:3000/api/admin/export"));
    expect(response.status).toBe(401);
    expect(connectToDatabase).not.toHaveBeenCalled();
  });

  it("returns CSV with required headers and sanitized content for authenticated admin", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);

    const chain = mockExportChain(sampleLeads);
    vi.mocked(Lead.find).mockReturnValueOnce(chain as never);

    const response = await GET(
      new Request("http://localhost:3000/api/admin/export?page=1&limit=1")
    );
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="leaddesk-leads-\d{4}-\d{2}-\d{2}\.csv"$/
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    // Must export all matching records without applying pagination.
    expect(chain.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(chain.select).toHaveBeenCalledWith(
      "_id name email phone company budget status message createdAt updatedAt"
    );
    expect(text).toContain("Lead ID,Name,Email,Phone,Company,Budget,Status,Message,Created At,Updated At");
    expect(text).toContain("Raman Kumar");
    expect(text).toContain("Priya Sharma");
    expect(text).toContain('"Example, Technologies"');
    expect(text).toContain(`"'=HYPERLINK(""https://evil.example"")"`);
    expect(text).not.toContain("should-not-appear");
  });

  it("applies search, status, and budget filters together", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(Lead.find).mockReturnValueOnce(mockExportChain([]) as never);

    const response = await GET(
      new Request(
        `http://localhost:3000/api/admin/export?search=raman&status=qualified&budget=${encodeURIComponent(
          "Below ₹1 lakh"
        )}`
      )
    );
    expect(response.status).toBe(200);

    const filterArg = vi.mocked(Lead.find).mock.calls[0]?.[0] as {
      status?: string;
      budget?: string;
      $or?: unknown[];
    };
    expect(filterArg.status).toBe("qualified");
    expect(filterArg.budget).toBe("Below ₹1 lakh");
    expect(filterArg.$or).toHaveLength(3);
  });

  it("returns safe HTTP 500 on database error without leaking internals", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(Lead.find).mockReturnValueOnce({
      sort: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockRejectedValueOnce(new Error("secret mongo failure")),
    } as never);

    const response = await GET(new Request("http://localhost:3000/api/admin/export"));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("secret mongo failure");
  });
});
