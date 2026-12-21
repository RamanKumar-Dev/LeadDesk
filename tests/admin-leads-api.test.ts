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
    countDocuments: vi.fn(),
  },
}));

import { GET } from "@/app/api/admin/leads/route";
import { ADMIN_LEADS_MAX_LIMIT } from "@/lib/admin-leads";
import { UnauthorizedError, requireAdmin } from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import Lead from "@/models/Lead";

function mockFindChain<T>(docs: T[]) {
  const chain = {
    sort: vi.fn(() => chain),
    skip: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    lean: vi.fn(async () => docs),
  };
  return chain;
}

const sampleLeadDoc = {
  _id: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b9c0d1"),
  name: "Raman Kumar",
  email: "raman@example.com",
  phone: "9876543210",
  company: "Example Technologies",
  budget: "₹1L – ₹5L" as const,
  message: "Interested in LeadDesk CRM.",
  status: "new" as const,
  statusHistory: [
    { status: "new" as const, changedAt: new Date("2026-12-20T10:00:00.000Z") },
  ],
  createdAt: new Date("2026-12-20T10:00:00.000Z"),
  updatedAt: new Date("2026-12-20T10:00:00.000Z"),
};

describe("GET /api/admin/leads (unit tests)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("returns HTTP 401 when unauthenticated", async () => {
    vi.mocked(requireAdmin).mockRejectedValueOnce(new UnauthorizedError());

    const response = await GET(new Request("http://localhost:3000/api/admin/leads"));
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.success).toBe(false);
    expect(connectToDatabase).not.toHaveBeenCalled();
  });

  it("returns leads sorted newest first with pagination metadata", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);

    const chain = mockFindChain([sampleLeadDoc]);
    vi.mocked(Lead.find).mockReturnValueOnce(chain as never);
    vi.mocked(Lead.countDocuments).mockResolvedValueOnce(25);

    const response = await GET(
      new Request("http://localhost:3000/api/admin/leads?page=2&limit=10")
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(chain.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(chain.skip).toHaveBeenCalledWith(10);
    expect(chain.limit).toHaveBeenCalledWith(10);
    expect(body.pagination).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
    });
    expect(body.data).toHaveLength(1);
    expect(body.data[0].id).toBe(sampleLeadDoc._id.toString());
  });

  it("supports search across name, email, and phone", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(Lead.find).mockReturnValueOnce(mockFindChain([sampleLeadDoc]) as never);
    vi.mocked(Lead.countDocuments).mockResolvedValueOnce(1);

    const response = await GET(
      new Request("http://localhost:3000/api/admin/leads?search=raman")
    );
    expect(response.status).toBe(200);

    const filterArg = vi.mocked(Lead.find).mock.calls[0]?.[0] as {
      $or?: Array<Record<string, RegExp>>;
    };
    expect(filterArg.$or).toHaveLength(3);
    expect(filterArg.$or?.[0]?.name?.test("Raman Kumar")).toBe(true);
    expect(filterArg.$or?.[1]?.email?.test("raman@example.com")).toBe(true);
    expect(filterArg.$or?.[2]?.phone).toBeInstanceOf(RegExp);
    expect(filterArg.$or?.[2]?.phone?.source).toBe("raman");
  });

  it("supports status and budget filters together", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(Lead.find).mockReturnValueOnce(mockFindChain([]) as never);
    vi.mocked(Lead.countDocuments).mockResolvedValueOnce(0);

    const response = await GET(
      new Request(
        `http://localhost:3000/api/admin/leads?status=qualified&budget=${encodeURIComponent(
          "Below ₹1 lakh"
        )}`
      )
    );
    expect(response.status).toBe(200);

    expect(Lead.find).toHaveBeenCalledWith({
      status: "qualified",
      budget: "Below ₹1 lakh",
    });
  });

  it("rejects invalid pagination parameters and enforces maximum page size", async () => {
    vi.mocked(requireAdmin).mockResolvedValue({ sub: "admin", role: "admin" });

    const invalidPage = await GET(
      new Request("http://localhost:3000/api/admin/leads?page=0")
    );
    expect(invalidPage.status).toBe(400);

    const nonNumericLimit = await GET(
      new Request("http://localhost:3000/api/admin/leads?limit=abc")
    );
    expect(nonNumericLimit.status).toBe(400);

    const overMaxLimit = await GET(
      new Request(
        `http://localhost:3000/api/admin/leads?limit=${ADMIN_LEADS_MAX_LIMIT + 1}`
      )
    );
    expect(overMaxLimit.status).toBe(400);
    expect(connectToDatabase).not.toHaveBeenCalled();
  });
});
