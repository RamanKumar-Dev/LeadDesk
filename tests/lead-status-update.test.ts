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
    findOneAndUpdate: vi.fn(),
    findById: vi.fn(),
  },
}));

import { PATCH } from "@/app/api/admin/leads/[id]/route";
import { UnauthorizedError, requireAdmin } from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import Lead from "@/models/Lead";

const VALID_ID = "65f1a2b3c4d5e6f7a8b9c0d1";

function createPatchRequest(
  id: string,
  body: unknown,
  headers: Record<string, string> = {}
) {
  return new Request(`http://localhost:3000/api/admin/leads/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      origin: "http://localhost:3000",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function makeLeanQuery<T>(value: T) {
  return {
    lean: vi.fn(async () => value),
  };
}

const initialTimestamp = new Date("2026-12-20T10:00:00.000Z");

describe("PATCH /api/admin/leads/[id] (unit tests)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("returns HTTP 401 when unauthenticated", async () => {
    vi.mocked(requireAdmin).mockRejectedValueOnce(new UnauthorizedError());

    const response = await PATCH(
      createPatchRequest(VALID_ID, { status: "contacted" }),
      { params: Promise.resolve({ id: VALID_ID }) }
    );
    expect(response.status).toBe(401);
    expect(connectToDatabase).not.toHaveBeenCalled();
  });

  it("updates lead status and atomically appends a server-timestamped history entry", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);

    const updatedDoc = {
      _id: new mongoose.Types.ObjectId(VALID_ID),
      name: "Raman Kumar",
      email: "raman@example.com",
      phone: "9876543210",
      company: "Example Technologies",
      budget: "₹1L – ₹5L",
      message: "Interested in LeadDesk CRM.",
      status: "contacted",
      statusHistory: [
        { status: "new", changedAt: initialTimestamp },
        { status: "contacted", changedAt: new Date("2026-12-21T12:00:00.000Z") },
      ],
      createdAt: initialTimestamp,
      updatedAt: new Date("2026-12-21T12:00:00.000Z"),
    };

    vi.mocked(Lead.findOneAndUpdate).mockReturnValueOnce(
      makeLeanQuery(updatedDoc) as never
    );

    const response = await PATCH(
      createPatchRequest(VALID_ID, { status: "contacted" }),
      { params: Promise.resolve({ id: VALID_ID }) }
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.unchanged).toBe(false);
    expect(body.data.status).toBe("contacted");
    expect(body.data.statusHistory).toHaveLength(2);
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: VALID_ID, status: { $ne: "contacted" } },
      {
        $set: { status: "contacted" },
        $push: {
          statusHistory: {
            status: "contacted",
            changedAt: expect.any(Date),
          },
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    );
  });

  it("does not append history when requested status equals current status", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);

    const existingDoc = {
      _id: new mongoose.Types.ObjectId(VALID_ID),
      name: "Raman Kumar",
      email: "raman@example.com",
      phone: "9876543210",
      company: "Example Technologies",
      budget: "₹1L – ₹5L",
      message: "Interested in LeadDesk CRM.",
      status: "contacted",
      statusHistory: [{ status: "contacted", changedAt: initialTimestamp }],
      createdAt: initialTimestamp,
      updatedAt: initialTimestamp,
    };

    vi.mocked(Lead.findOneAndUpdate).mockReturnValueOnce(
      makeLeanQuery(null) as never
    );
    vi.mocked(Lead.findById).mockReturnValueOnce(
      makeLeanQuery(existingDoc) as never
    );

    const response = await PATCH(
      createPatchRequest(VALID_ID, { status: "contacted" }),
      { params: Promise.resolve({ id: VALID_ID }) }
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.unchanged).toBe(true);
    expect(body.data.statusHistory).toHaveLength(1);
  });

  it("returns HTTP 404 when lead does not exist", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);

    const startSessionSpy = vi.spyOn(mongoose, "startSession").mockResolvedValueOnce({
      withTransaction: vi.fn(async (fn: () => Promise<void>) => {
        await fn();
      }),
      endSession: vi.fn(async () => {}),
    } as never);

    vi.mocked(Lead.findOneAndUpdate).mockReturnValueOnce({
      lean: vi.fn(async () => null),
    } as never);
    vi.mocked(Lead.findById).mockReturnValueOnce(makeLeanQuery(null) as never);

    const response = await PATCH(
      createPatchRequest(VALID_ID, { status: "qualified" }),
      { params: Promise.resolve({ id: VALID_ID }) }
    );
    expect(response.status).toBe(404);
    startSessionSpy.mockRestore();
  });

  it("rejects invalid status, changedAt, and statusHistory from client with HTTP 400", async () => {
    vi.mocked(requireAdmin).mockResolvedValue({ sub: "admin", role: "admin" });

    const invalidStatus = await PATCH(
      createPatchRequest(VALID_ID, { status: "won" }),
      { params: Promise.resolve({ id: VALID_ID }) }
    );
    expect(invalidStatus.status).toBe(400);

    const withChangedAt = await PATCH(
      createPatchRequest(VALID_ID, {
        status: "contacted",
        changedAt: "2020-01-01T00:00:00.000Z",
      }),
      { params: Promise.resolve({ id: VALID_ID }) }
    );
    expect(withChangedAt.status).toBe(400);

    const withHistory = await PATCH(
      createPatchRequest(VALID_ID, {
        status: "contacted",
        statusHistory: [],
      }),
      { params: Promise.resolve({ id: VALID_ID }) }
    );
    expect(withHistory.status).toBe(400);
    expect(Lead.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects invalid ObjectId with HTTP 400", async () => {
    vi.mocked(requireAdmin).mockResolvedValueOnce({ sub: "admin", role: "admin" });

    const response = await PATCH(
      createPatchRequest("not-an-object-id", { status: "contacted" }),
      { params: Promise.resolve({ id: "not-an-object-id" }) }
    );
    expect(response.status).toBe(400);
  });
});
