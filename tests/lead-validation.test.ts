import { describe, expect, it } from "vitest";
import { LEAD_BUDGETS, LEAD_STATUSES } from "@/lib/constants";
import {
  createLeadSchema,
  formatValidationErrors,
  leadBudgetSchema,
  leadStatusSchema,
  updateLeadStatusSchema,
} from "@/lib/validation";

const validLeadInput = {
  name: "Priya Sharma",
  email: "Priya.Sharma@Example.COM",
  phone: "9876543210",
  company: "Acme Technologies",
  budget: "₹1L – ₹5L" as const,
  message: "We need a custom CRM workflow for our sales team of 25.",
};

describe("lead validation schemas", () => {
  it("accepts a valid lead and normalizes email and whitespace", () => {
    const result = createLeadSchema.safeParse({
      ...validLeadInput,
      name: "  Priya Sharma  ",
      email: "  Priya.Sharma@Example.COM  ",
      phone: " 9876543210 ",
      company: "  Acme Technologies  ",
      message: "  We need a custom CRM workflow for our sales team.  ",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        name: "Priya Sharma",
        email: "priya.sharma@example.com",
        phone: "9876543210",
        company: "Acme Technologies",
        budget: "₹1L – ₹5L",
        message: "We need a custom CRM workflow for our sales team.",
      });
    }
  });

  it("rejects an invalid email address", () => {
    const result = createLeadSchema.safeParse({
      ...validLeadInput,
      email: "not-an-email",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = formatValidationErrors(result.error);
      expect(errors.email).toBeDefined();
    }
  });

  it("rejects an invalid Indian phone number", () => {
    const shortPhone = createLeadSchema.safeParse({
      ...validLeadInput,
      phone: "98765432",
    });
    const alphaPhone = createLeadSchema.safeParse({
      ...validLeadInput,
      phone: "98765abcde",
    });
    const tooLongPhone = createLeadSchema.safeParse({
      ...validLeadInput,
      phone: "919876543210",
    });

    expect(shortPhone.success).toBe(false);
    expect(alphaPhone.success).toBe(false);
    expect(tooLongPhone.success).toBe(false);
  });

  it("rejects a phone number starting with 5", () => {
    const result = createLeadSchema.safeParse({
      ...validLeadInput,
      phone: "5876543210",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = formatValidationErrors(result.error);
      expect(errors.phone).toBeDefined();
    }
  });

  it("rejects a missing name", () => {
    const inputWithoutName: Record<string, unknown> = { ...validLeadInput };
    delete inputWithoutName.name;

    const result = createLeadSchema.safeParse(inputWithoutName);

    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = formatValidationErrors(result.error);
      expect(errors.name).toBeDefined();
    }
  });

  it("rejects a name shorter than 2 characters", () => {
    const result = createLeadSchema.safeParse({
      ...validLeadInput,
      name: " A ",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = formatValidationErrors(result.error);
      expect(errors.name).toBeDefined();
    }
  });

  it("rejects an invalid budget value and accepts all configured budgets", () => {
    const invalidResult = createLeadSchema.safeParse({
      ...validLeadInput,
      budget: "₹50L – ₹1Cr",
    });
    expect(invalidResult.success).toBe(false);

    for (const budget of LEAD_BUDGETS) {
      expect(leadBudgetSchema.safeParse(budget).success).toBe(true);
    }
  });

  it("rejects an invalid status value and accepts all configured statuses", () => {
    expect(leadStatusSchema.safeParse("archived").success).toBe(false);
    expect(updateLeadStatusSchema.safeParse({ status: "won" }).success).toBe(
      false
    );
    expect(
      updateLeadStatusSchema.safeParse({ status: "qualified", extra: true })
        .success
    ).toBe(false);

    for (const status of LEAD_STATUSES) {
      expect(updateLeadStatusSchema.safeParse({ status }).success).toBe(true);
    }
  });

  it("rejects a message shorter than 10 characters", () => {
    const result = createLeadSchema.safeParse({
      ...validLeadInput,
      message: "  Too short ",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = formatValidationErrors(result.error);
      expect(errors.message).toBeDefined();
    }
  });

  it("rejects server-managed fields such as status in public creation input", () => {
    const withStatus = createLeadSchema.safeParse({
      ...validLeadInput,
      status: "qualified",
    });
    const withCreatedAt = createLeadSchema.safeParse({
      ...validLeadInput,
      createdAt: new Date().toISOString(),
    });
    const withUpdatedAt = createLeadSchema.safeParse({
      ...validLeadInput,
      updatedAt: new Date().toISOString(),
    });
    const withStatusHistory = createLeadSchema.safeParse({
      ...validLeadInput,
      statusHistory: [{ status: "qualified", changedAt: new Date() }],
    });

    expect(withStatus.success).toBe(false);
    expect(withCreatedAt.success).toBe(false);
    expect(withUpdatedAt.success).toBe(false);
    expect(withStatusHistory.success).toBe(false);
  });
});
