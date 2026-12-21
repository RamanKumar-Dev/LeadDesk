import { describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { LEAD_BUDGETS, LEAD_STATUSES } from "@/lib/constants";
import Lead, { LeadSchema } from "@/models/Lead";

const validLeadData = {
  name: "Rohan Verma",
  email: "Rohan.Verma@Example.COM",
  phone: "9123456789",
  company: "Verma Logistics",
  budget: "₹5L – ₹10L" as const,
  message: "Interested in automating inbound sales enquiries across India.",
};

async function getValidationError(
  doc: mongoose.Document
): Promise<mongoose.Error.ValidationError | null> {
  try {
    await doc.validate();
    return null;
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return error;
    }
    throw error;
  }
}

describe("Lead Mongoose model", () => {
  it("defines all required schema fields", async () => {
    const requiredPaths = [
      "name",
      "email",
      "phone",
      "company",
      "budget",
      "message",
      "status",
    ] as const;

    for (const path of requiredPaths) {
      const schemaPath = LeadSchema.path(path);
      expect(schemaPath).toBeDefined();
      expect(schemaPath.isRequired).toBe(true);
    }

    const emptyDoc = new Lead({});
    const validationError = await getValidationError(emptyDoc);
    expect(validationError).not.toBeNull();
    expect(validationError?.errors.name).toBeDefined();
    expect(validationError?.errors.email).toBeDefined();
    expect(validationError?.errors.phone).toBeDefined();
    expect(validationError?.errors.company).toBeDefined();
    expect(validationError?.errors.budget).toBeDefined();
    expect(validationError?.errors.message).toBeDefined();
  });

  it("sets default status to 'new' and normalizes email", async () => {
    const doc = new Lead(validLeadData);

    expect(doc.status).toBe("new");
    expect(doc.email).toBe("rohan.verma@example.com");
    await expect(doc.validate()).resolves.toBeUndefined();
  });

  it("enforces budget and status enums", async () => {
    const budgetPath = LeadSchema.path("budget") as mongoose.Schema.Types.String;
    const statusPath = LeadSchema.path("status") as mongoose.Schema.Types.String;

    expect(budgetPath.options.enum).toEqual({
      values: LEAD_BUDGETS,
      message: `Budget must be one of: ${LEAD_BUDGETS.join(", ")}.`,
    });
    expect(statusPath.options.enum).toEqual({
      values: LEAD_STATUSES,
      message: `Status must be one of: ${LEAD_STATUSES.join(", ")}.`,
    });

    const invalidDoc = new Lead({
      ...validLeadData,
      budget: "Free",
      status: "closed",
      phone: "5123456789",
    });
    const validationError = await getValidationError(invalidDoc);

    expect(validationError?.errors.budget).toBeDefined();
    expect(validationError?.errors.status).toBeDefined();
    expect(validationError?.errors.phone).toBeDefined();
  });

  it("enables timestamps", () => {
    expect(LeadSchema.get("timestamps")).toBe(true);
    expect(LeadSchema.path("createdAt")).toBeDefined();
    expect(LeadSchema.path("updatedAt")).toBeDefined();
  });

  it("initializes statusHistory with embedded status and changedAt", () => {
    const doc = new Lead(validLeadData);

    expect(doc.statusHistory).toHaveLength(1);
    const firstEntry = doc.statusHistory[0];
    expect(firstEntry).toBeDefined();
    expect(firstEntry?.status).toBe("new");
    expect(firstEntry?.changedAt).toBeInstanceOf(Date);

    const statusHistoryPath = LeadSchema.path("statusHistory");
    expect(statusHistoryPath).toBeDefined();
    expect(statusHistoryPath.schema?.path("status")).toBeDefined();
    expect(statusHistoryPath.schema?.path("changedAt")).toBeDefined();
    expect(statusHistoryPath.schema?.get("_id")).toBe(false);
  });

  it("declares expected non-unique and compound indexes without duplicates", () => {
    const indexes = LeadSchema.indexes();
    const indexKeys = indexes.map(([keys]) => JSON.stringify(keys));

    expect(indexKeys).toContain(JSON.stringify({ email: 1 }));
    expect(indexKeys).toContain(JSON.stringify({ phone: 1 }));
    expect(indexKeys).toContain(JSON.stringify({ createdAt: -1 }));
    expect(indexKeys).toContain(JSON.stringify({ status: 1 }));
    expect(indexKeys).toContain(JSON.stringify({ budget: 1 }));
    expect(indexKeys).toContain(JSON.stringify({ status: 1, createdAt: -1 }));

    // Ensure no duplicate index definitions exist
    expect(new Set(indexKeys).size).toBe(indexKeys.length);

    // Ensure email and phone are NOT unique indexes (required for 24h upsert logic)
    for (const [keys, options] of indexes) {
      if ("email" in keys || "phone" in keys) {
        expect(options?.unique).not.toBe(true);
      }
    }
  });

  it("reuses the compiled Lead model to prevent recompilation errors", async () => {
    expect(mongoose.models.Lead).toBe(Lead);

    const modelSpy = vi.spyOn(mongoose, "model");
    vi.resetModules();
    const reimported = await import("@/models/Lead");

    expect(reimported.Lead).toBe(Lead);
    expect(modelSpy).not.toHaveBeenCalled();

    modelSpy.mockRestore();
  });
});
