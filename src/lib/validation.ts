import { z } from "zod";
import {
  INDIAN_MOBILE_REGEX,
  LEAD_BUDGETS,
  LEAD_FIELD_LIMITS,
  LEAD_STATUSES,
} from "@/lib/constants";

export const leadStatusSchema = z.enum(LEAD_STATUSES, {
  error: `Status must be one of: ${LEAD_STATUSES.join(", ")}.`,
});

export const leadBudgetSchema = z.enum(LEAD_BUDGETS, {
  error: `Budget must be one of: ${LEAD_BUDGETS.join(", ")}.`,
});

export const createLeadSchema = z
  .object({
    name: z
      .string({ error: "Name is required." })
      .trim()
      .min(
        LEAD_FIELD_LIMITS.NAME_MIN,
        `Name must be at least ${LEAD_FIELD_LIMITS.NAME_MIN} characters.`
      )
      .max(
        LEAD_FIELD_LIMITS.NAME_MAX,
        `Name must be at most ${LEAD_FIELD_LIMITS.NAME_MAX} characters.`
      ),
    email: z
      .string({ error: "Email is required." })
      .trim()
      .toLowerCase()
      .pipe(z.email({ error: "Please provide a valid email address." })),
    phone: z
      .string({ error: "Phone number is required." })
      .trim()
      .regex(
        INDIAN_MOBILE_REGEX,
        "Phone number must be a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9."
      ),
    company: z
      .string({ error: "Company name is required." })
      .trim()
      .min(
        LEAD_FIELD_LIMITS.COMPANY_MIN,
        `Company name must be at least ${LEAD_FIELD_LIMITS.COMPANY_MIN} characters.`
      )
      .max(
        LEAD_FIELD_LIMITS.COMPANY_MAX,
        `Company name must be at most ${LEAD_FIELD_LIMITS.COMPANY_MAX} characters.`
      ),
    budget: leadBudgetSchema,
    message: z
      .string({ error: "Message is required." })
      .trim()
      .min(
        LEAD_FIELD_LIMITS.MESSAGE_MIN,
        `Message must be at least ${LEAD_FIELD_LIMITS.MESSAGE_MIN} characters.`
      )
      .max(
        LEAD_FIELD_LIMITS.MESSAGE_MAX,
        `Message must be at most ${LEAD_FIELD_LIMITS.MESSAGE_MAX} characters.`
      ),
  })
  .strict();

export const updateLeadStatusSchema = z
  .object({
    status: leadStatusSchema,
  })
  .strict();

/**
 * Public submission schema extends createLeadSchema with an optional honeypot field.
 * Keeping createLeadSchema strict preserves rejection of unknown fields in internal/strict usage.
 */
export const publicLeadSubmissionSchema = createLeadSchema
  .extend({
    website: z.string().max(500).optional(),
  })
  .strict();

export type CreateLeadInput = z.infer<typeof createLeadSchema>;
export type PublicLeadSubmissionInput = z.infer<
  typeof publicLeadSubmissionSchema
>;
export type UpdateLeadStatusInput = z.infer<typeof updateLeadStatusSchema>;

/**
 * Formats Zod validation issues into a field-keyed map of human-readable messages.
 */
export function formatValidationErrors(
  error: z.ZodError
): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};

  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_form";
    const existing = fieldErrors[key];
    if (existing) {
      existing.push(issue.message);
    } else {
      fieldErrors[key] = [issue.message];
    }
  }

  return fieldErrors;
}
