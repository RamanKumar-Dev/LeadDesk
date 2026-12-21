import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose, { type ClientSession, type Types } from "mongoose";
import type { LeadStatus, LeadStatusHistory } from "@/types/lead";

vi.mock("@/models/Lead", () => ({
  default: {
    find: vi.fn(),
    findOneAndUpdate: vi.fn(),
    create: vi.fn(),
  },
}));

vi.mock("@/models/LeadIdentityLock", () => ({
  default: {
    find: vi.fn(),
    updateOne: vi.fn(),
  },
}));

import {
  DUPLICATE_WINDOW_MS,
  DuplicateLeadConflictError,
  buildIdentityKeys,
  normalizeEmail,
  upsertLeadWithDeduplication,
} from "@/lib/duplicate-lead";
import Lead from "@/models/Lead";
import LeadIdentityLock from "@/models/LeadIdentityLock";

interface StoredLead {
  _id: Types.ObjectId;
  name: string;
  email: string;
  phone: string;
  company: string;
  budget: string;
  message: string;
  status: LeadStatus;
  statusHistory: LeadStatusHistory[];
  createdAt: Date;
  updatedAt: Date;
}

interface StoredLock {
  key: string;
  leadId: Types.ObjectId;
  leadCreatedAt: Date;
  expiresAt: Date;
}

const baseInput = {
  name: "Priya Sharma",
  email: "priya@example.com",
  phone: "9876543210",
  company: "Acme Corp",
  budget: "₹1L – ₹5L" as const,
  message: "We are looking to automate our inbound sales pipeline.",
};

function createSessionMock(onCommit?: () => void) {
  const session = {
    withTransaction: vi.fn(async (fn: () => Promise<void>) => {
      await fn();
      onCommit?.();
    }),
    endSession: vi.fn(async () => {}),
  };
  return session as unknown as ClientSession & {
    withTransaction: ReturnType<typeof vi.fn>;
    endSession: ReturnType<typeof vi.fn>;
  };
}

function makeQuery<T>(value: T) {
  const query = {
    sort: vi.fn(() => query),
    session: vi.fn(async () => value),
  };
  return query;
}

describe("duplicate lead detection (unit tests with mocked MongoDB)", () => {
  const now = new Date("2026-12-21T12:00:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  function setupInMemoryStore(initialLeads: StoredLead[] = [], initialLocks: StoredLock[] = []) {
    const leads = [...initialLeads];
    const locks = [...initialLocks];
    const sessions: ReturnType<typeof createSessionMock>[] = [];

    vi.spyOn(mongoose, "startSession").mockImplementation(async () => {
      const s = createSessionMock();
      sessions.push(s);
      return s;
    });

    vi.mocked(LeadIdentityLock.find).mockImplementation(((filter: { key?: { $in?: string[] } }) => {
      const keys = filter.key?.$in ?? [];
      const matched = locks.filter((lock) => keys.includes(lock.key));
      return makeQuery(matched);
    }) as never);

    vi.mocked(LeadIdentityLock.updateOne).mockImplementation((async (
      filter: { key: string },
      update: { $set: Omit<StoredLock, "key"> }
    ) => {
      const idx = locks.findIndex((lock) => lock.key === filter.key);
      const next: StoredLock = { key: filter.key, ...update.$set };
      if (idx >= 0) {
        locks[idx] = next;
      } else {
        locks.push(next);
      }
      return { acknowledged: true };
    }) as never);

    vi.mocked(Lead.find).mockImplementation(((filter: { $or: Record<string, unknown>[] }) => {
      const matched = leads.filter((lead) =>
        filter.$or.some((cond) => {
          const createdFilter = cond.createdAt as { $gte?: Date } | undefined;
          if (createdFilter?.$gte && lead.createdAt < createdFilter.$gte) {
            return false;
          }
          if (typeof cond.email === "string") {
            return lead.email === cond.email;
          }
          if (typeof cond.phone === "string") {
            return lead.phone === cond.phone;
          }
          const idFilter = cond._id as { $in?: Types.ObjectId[] } | undefined;
          if (idFilter?.$in) {
            return idFilter.$in.some((id) => id.equals(lead._id));
          }
          return false;
        })
      );
      matched.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return makeQuery(matched);
    }) as never);

    vi.mocked(Lead.findOneAndUpdate).mockImplementation((async (
      filter: { _id: Types.ObjectId },
      update: { $set: Partial<StoredLead> }
    ) => {
      const existing = leads.find((lead) => lead._id.equals(filter._id));
      if (!existing) {
        return null;
      }
      Object.assign(existing, update.$set, { updatedAt: now });
      return existing;
    }) as never);

    vi.mocked(Lead.create).mockImplementation((async (docs: Partial<StoredLead>[]) => {
      const doc = docs[0]!;
      const created: StoredLead = {
        _id: new mongoose.Types.ObjectId(),
        name: doc.name!,
        email: doc.email!,
        phone: doc.phone!,
        company: doc.company!,
        budget: doc.budget!,
        message: doc.message!,
        status: doc.status ?? "new",
        statusHistory: doc.statusHistory ?? [{ status: "new", changedAt: now }],
        createdAt: doc.createdAt ?? now,
        updatedAt: doc.updatedAt ?? now,
      };
      leads.push(created);
      return [created];
    }) as never);

    return { leads, locks, sessions };
  }

  it("normalizes email and builds distinct identity keys", () => {
    expect(normalizeEmail("  User@Example.COM ")).toBe("user@example.com");
    expect(buildIdentityKeys("  User@Example.COM ", " 9876543210 ")).toEqual({
      emailKey: "email:user@example.com",
      phoneKey: "phone:9876543210",
    });
  });

  it("updates an existing lead when email matches within 24 hours (different phone)", async () => {
    const existingId = new mongoose.Types.ObjectId();
    const createdAt = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const { leads, locks } = setupInMemoryStore(
      [
        {
          _id: existingId,
          ...baseInput,
          status: "new",
          statusHistory: [{ status: "new", changedAt: createdAt }],
          createdAt,
          updatedAt: createdAt,
        },
      ],
      [
        {
          key: "email:priya@example.com",
          leadId: existingId,
          leadCreatedAt: createdAt,
          expiresAt: new Date(createdAt.getTime() + DUPLICATE_WINDOW_MS),
        },
      ]
    );

    const result = await upsertLeadWithDeduplication(
      {
        ...baseInput,
        name: "Priya S.",
        phone: "9123456789",
        message: "Updated enquiry message with a new phone number.",
      },
      now
    );

    expect(result).toEqual({
      lead: { id: existingId.toString(), name: "Priya S.", status: "new" },
      duplicate: true,
    });
    expect(leads).toHaveLength(1);
    expect(leads[0]?.phone).toBe("9123456789");
    expect(locks.some((l) => l.key === "phone:9123456789" && l.leadId.equals(existingId))).toBe(true);
  });

  it("updates an existing lead when phone matches within 24 hours (different email)", async () => {
    const existingId = new mongoose.Types.ObjectId();
    const createdAt = new Date(now.getTime() - 5 * 60 * 60 * 1000);
    const { leads } = setupInMemoryStore([
      {
        _id: existingId,
        ...baseInput,
        email: "old@example.com",
        status: "new",
        statusHistory: [{ status: "new", changedAt: createdAt }],
        createdAt,
        updatedAt: createdAt,
      },
    ]);

    const result = await upsertLeadWithDeduplication(
      { ...baseInput, email: "new@example.com" },
      now
    );

    expect(result.duplicate).toBe(true);
    expect(result.lead.id).toBe(existingId.toString());
    expect(leads).toHaveLength(1);
    expect(leads[0]?.email).toBe("new@example.com");
  });

  it("creates a new lead when neither email nor phone matches", async () => {
    const existingId = new mongoose.Types.ObjectId();
    const createdAt = new Date(now.getTime() - 60 * 60 * 1000);
    const { leads } = setupInMemoryStore([
      {
        _id: existingId,
        ...baseInput,
        email: "old@example.com",
        phone: "9876543210",
        status: "new",
        statusHistory: [{ status: "new", changedAt: createdAt }],
        createdAt,
        updatedAt: createdAt,
      },
    ]);

    const result = await upsertLeadWithDeduplication(
      { ...baseInput, email: "new@example.com", phone: "9123456789" },
      now
    );

    expect(result.duplicate).toBe(false);
    expect(result.lead.id).not.toBe(existingId.toString());
    expect(leads).toHaveLength(2);
  });

  it("creates a new lead when matching email is older than 24 hours", async () => {
    const oldId = new mongoose.Types.ObjectId();
    const oldCreatedAt = new Date(now.getTime() - DUPLICATE_WINDOW_MS - 1000);
    const { leads } = setupInMemoryStore(
      [
        {
          _id: oldId,
          ...baseInput,
          status: "qualified",
          statusHistory: [{ status: "new", changedAt: oldCreatedAt }],
          createdAt: oldCreatedAt,
          updatedAt: oldCreatedAt,
        },
      ],
      [
        {
          key: "email:priya@example.com",
          leadId: oldId,
          leadCreatedAt: oldCreatedAt,
          expiresAt: new Date(oldCreatedAt.getTime() + DUPLICATE_WINDOW_MS + 3600_000),
        },
      ]
    );

    const result = await upsertLeadWithDeduplication(
      { ...baseInput, phone: "9123456789" },
      now
    );

    expect(result.duplicate).toBe(false);
    expect(leads).toHaveLength(2);
  });

  it("creates a new lead when matching phone is older than 24 hours", async () => {
    const oldId = new mongoose.Types.ObjectId();
    const oldCreatedAt = new Date(now.getTime() - DUPLICATE_WINDOW_MS - 60_000);
    const { leads } = setupInMemoryStore([
      {
        _id: oldId,
        ...baseInput,
        email: "old@example.com",
        status: "contacted",
        statusHistory: [{ status: "new", changedAt: oldCreatedAt }],
        createdAt: oldCreatedAt,
        updatedAt: oldCreatedAt,
      },
    ]);

    const result = await upsertLeadWithDeduplication(
      { ...baseInput, email: "new@example.com" },
      now
    );

    expect(result.duplicate).toBe(false);
    expect(leads).toHaveLength(2);
  });

  it("preserves existing status, statusHistory, and createdAt on duplicate update", async () => {
    const existingId = new mongoose.Types.ObjectId();
    const createdAt = new Date(now.getTime() - 3 * 60 * 60 * 1000);
    const statusHistory: LeadStatusHistory[] = [
      { status: "new", changedAt: createdAt },
      { status: "qualified", changedAt: new Date(createdAt.getTime() + 30 * 60 * 1000) },
    ];
    const { leads } = setupInMemoryStore([
      {
        _id: existingId,
        ...baseInput,
        status: "qualified",
        statusHistory,
        createdAt,
        updatedAt: createdAt,
      },
    ]);

    const result = await upsertLeadWithDeduplication(
      {
        ...baseInput,
        budget: "Above ₹10 lakh",
        message: "Expanding scope across multiple regional sales teams.",
      },
      now
    );

    expect(result.duplicate).toBe(true);
    expect(result.lead.status).toBe("qualified");
    expect(leads[0]?.status).toBe("qualified");
    expect(leads[0]?.statusHistory).toEqual(statusHistory);
    expect(leads[0]?.createdAt).toEqual(createdAt);
    expect(leads[0]?.budget).toBe("Above ₹10 lakh");
  });

  it("throws DuplicateLeadConflictError when email and phone match different recent leads", async () => {
    const createdAt = new Date(now.getTime() - 60 * 60 * 1000);
    const { leads } = setupInMemoryStore([
      {
        _id: new mongoose.Types.ObjectId(),
        ...baseInput,
        email: "match@example.com",
        phone: "9111111111",
        status: "new",
        statusHistory: [{ status: "new", changedAt: createdAt }],
        createdAt,
        updatedAt: createdAt,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        ...baseInput,
        email: "other@example.com",
        phone: "9222222222",
        status: "contacted",
        statusHistory: [{ status: "new", changedAt: createdAt }],
        createdAt,
        updatedAt: createdAt,
      },
    ]);

    await expect(
      upsertLeadWithDeduplication(
        {
          ...baseInput,
          email: "match@example.com",
          phone: "9222222222",
        },
        now
      )
    ).rejects.toBeInstanceOf(DuplicateLeadConflictError);

    expect(leads).toHaveLength(2);
    expect(Lead.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Lead.create).not.toHaveBeenCalled();
  });

  it("retries on WriteConflict so concurrent duplicate submissions converge to one lead (mocked retry contract)", async () => {
    const { leads } = setupInMemoryStore();
    let lockInsertAttempts = 0;

    vi.mocked(LeadIdentityLock.updateOne).mockImplementationOnce((async () => {
      lockInsertAttempts += 1;
      // Simulate the winning request committing its lead + lock before retry.
      const winnerId = new mongoose.Types.ObjectId();
      leads.push({
        _id: winnerId,
        ...baseInput,
        status: "new",
        statusHistory: [{ status: "new", changedAt: now }],
        createdAt: now,
        updatedAt: now,
      });
      const conflictError = Object.assign(new Error("WriteConflict"), {
        code: 112,
      });
      // Roll back the uncommitted insert simulated by Lead.create on this attempt.
      leads.shift();
      throw conflictError;
    }) as never);

    const result = await upsertLeadWithDeduplication(
      { ...baseInput, message: "Second concurrent request with same email." },
      now
    );

    expect(lockInsertAttempts).toBe(1);
    expect(result.duplicate).toBe(true);
    expect(leads).toHaveLength(1);
    expect(leads[0]?.message).toBe("Second concurrent request with same email.");
  });
});
