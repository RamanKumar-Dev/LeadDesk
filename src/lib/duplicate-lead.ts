import mongoose, { type ClientSession, type Types } from "mongoose";
import type { CreateLeadInput } from "@/lib/validation";
import Lead from "@/models/Lead";
import LeadIdentityLock from "@/models/LeadIdentityLock";
import type { LeadStatus } from "@/types/lead";

export const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;
const LOCK_TTL_BUFFER_MS = 25 * 60 * 60 * 1000;
const MAX_TRANSACTION_RETRIES = 4;

export interface UpsertLeadResult {
  lead: {
    id: string;
    name: string;
    status: LeadStatus;
  };
  duplicate: boolean;
}

export class DuplicateLeadConflictError extends Error {
  constructor(message = "Email and phone match two different recent leads.") {
    super(message);
    this.name = "DuplicateLeadConflictError";
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizePhone(phone: string): string {
  return phone.trim();
}

export function buildIdentityKeys(
  email: string,
  phone: string
): { emailKey: string; phoneKey: string } {
  return {
    emailKey: `email:${normalizeEmail(email)}`,
    phoneKey: `phone:${normalizePhone(phone)}`,
  };
}

function getErrorCode(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    if (typeof code === "number") {
      return code;
    }
  }
  return undefined;
}

function hasTransientTransactionLabel(error: unknown): boolean {
  if (
    typeof error === "object" &&
    error !== null &&
    "hasErrorLabel" in error &&
    typeof (error as { hasErrorLabel: unknown }).hasErrorLabel === "function"
  ) {
    return Boolean(
      (
        error as { hasErrorLabel: (label: string) => boolean }
      ).hasErrorLabel("TransientTransactionError")
    );
  }
  return false;
}

export function isRetryableTransactionError(error: unknown): boolean {
  const code = getErrorCode(error);
  return code === 11000 || code === 112 || hasTransientTransactionLabel(error);
}

export function isTransactionsUnsupportedError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return (
    error.message.includes("Transaction numbers are only allowed") ||
    error.message.includes("replica set member or mongos")
  );
}

async function upsertIdentityLocks(
  keys: readonly string[],
  leadId: Types.ObjectId,
  leadCreatedAt: Date,
  session: ClientSession
): Promise<void> {
  const expiresAt = new Date(leadCreatedAt.getTime() + LOCK_TTL_BUFFER_MS);

  for (const key of keys) {
    await LeadIdentityLock.updateOne(
      { key },
      {
        $set: {
          leadId,
          leadCreatedAt,
          expiresAt,
        },
      },
      { upsert: true, session }
    );
  }
}

async function executeUpsertTransaction(
  normalizedInput: CreateLeadInput,
  now: Date,
  session: ClientSession
): Promise<UpsertLeadResult> {
  const { name, email, phone, company, budget, message } = normalizedInput;
  const { emailKey, phoneKey } = buildIdentityKeys(email, phone);
  const cutoff = new Date(now.getTime() - DUPLICATE_WINDOW_MS);

  const existingLocks = await LeadIdentityLock.find({
    key: { $in: [emailKey, phoneKey] },
  }).session(session);

  const activeLockIds = existingLocks
    .filter((lock) => lock.leadCreatedAt.getTime() >= cutoff.getTime())
    .map((lock) => lock.leadId);

  const matchConditions: Record<string, unknown>[] = [
    { email, createdAt: { $gte: cutoff } },
    { phone, createdAt: { $gte: cutoff } },
  ];

  if (activeLockIds.length > 0) {
    matchConditions.push({
      _id: { $in: activeLockIds },
      createdAt: { $gte: cutoff },
    });
  }

  const candidateLeads = await Lead.find({ $or: matchConditions })
    .sort({ createdAt: -1 })
    .session(session);

  const uniqueLeadsById = new Map<string, (typeof candidateLeads)[number]>();
  for (const candidate of candidateLeads) {
    uniqueLeadsById.set(candidate._id.toString(), candidate);
  }

  if (uniqueLeadsById.size > 1) {
    throw new DuplicateLeadConflictError();
  }

  const existingLead = uniqueLeadsById.values().next().value;

  if (existingLead) {
    const updatedLead = await Lead.findOneAndUpdate(
      { _id: existingLead._id },
      {
        $set: {
          name,
          email,
          phone,
          company,
          budget,
          message,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
        session,
      }
    );

    if (!updatedLead) {
      throw new Error("Matched duplicate lead disappeared during update.");
    }

    await upsertIdentityLocks(
      [emailKey, phoneKey],
      updatedLead._id,
      existingLead.createdAt,
      session
    );

    return {
      lead: {
        id: updatedLead._id.toString(),
        name: updatedLead.name,
        status: updatedLead.status,
      },
      duplicate: true,
    };
  }

  const createdDocs = await Lead.create(
    [
      {
        name,
        email,
        phone,
        company,
        budget,
        message,
        status: "new",
        statusHistory: [{ status: "new", changedAt: now }],
        createdAt: now,
        updatedAt: now,
      },
    ],
    { session }
  );

  const createdLead = createdDocs[0];
  if (!createdLead) {
    throw new Error("Failed to create lead document.");
  }

  await upsertIdentityLocks(
    [emailKey, phoneKey],
    createdLead._id,
    createdLead.createdAt,
    session
  );

  return {
    lead: {
      id: createdLead._id.toString(),
      name: createdLead.name,
      status: createdLead.status,
    },
    duplicate: false,
  };
}

/**
 * Atomically creates a new lead or updates an existing lead matching the same
 * normalized email OR phone created within the previous 24 hours.
 *
 * Uses a dedicated unique-keyed LeadIdentityLock collection inside a MongoDB
 * multi-document transaction so concurrent requests sharing either email or
 * phone are serialized without creating duplicate leads.
 */
export async function upsertLeadWithDeduplication(
  input: CreateLeadInput,
  now: Date = new Date()
): Promise<UpsertLeadResult> {
  const normalizedInput: CreateLeadInput = {
    ...input,
    name: input.name.trim(),
    email: normalizeEmail(input.email),
    phone: normalizePhone(input.phone),
    company: input.company.trim(),
    message: input.message.trim(),
  };

  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_TRANSACTION_RETRIES; attempt++) {
    const session = await mongoose.startSession();
    try {
      let result: UpsertLeadResult | undefined;

      await session.withTransaction(async () => {
        result = await executeUpsertTransaction(normalizedInput, now, session);
      });

      if (!result) {
        throw new Error("Lead upsert transaction completed without a result.");
      }

      return result;
    } catch (error: unknown) {
      if (error instanceof DuplicateLeadConflictError) {
        throw error;
      }

      if (isTransactionsUnsupportedError(error)) {
        throw new Error(
          "MongoDB multi-document transactions are required for concurrency-safe deduplication. Connect to a replica set (e.g., MongoDB Atlas).",
          { cause: error }
        );
      }

      lastError = error;

      if (
        isRetryableTransactionError(error) &&
        attempt < MAX_TRANSACTION_RETRIES
      ) {
        const delayMs = 20 * attempt + Math.floor(Math.random() * 25);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }

      throw error;
    } finally {
      await session.endSession();
    }
  }

  throw lastError;
}
