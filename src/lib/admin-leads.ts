import { z } from "zod";
import { LEAD_BUDGETS, LEAD_STATUSES } from "@/lib/constants";
import type { Lead, LeadBudget, LeadStatus, SerializedLead } from "@/types/lead";

export const ADMIN_LEADS_DEFAULT_PAGE = 1;
export const ADMIN_LEADS_DEFAULT_LIMIT = 10;
export const ADMIN_LEADS_MAX_LIMIT = 100;

export interface AdminLeadQuery {
  page: number;
  limit: number;
  search?: string;
  status?: LeadStatus;
  budget?: LeadBudget;
}

const positiveIntParam = (defaultValue: number, max?: number) =>
  z.preprocess(
    (value) => {
      if (value === null || value === undefined || value === "") {
        return defaultValue;
      }
      if (typeof value === "string" && /^\d+$/.test(value.trim())) {
        return Number.parseInt(value.trim(), 10);
      }
      return value;
    },
    max !== undefined
      ? z.number().int().min(1).max(max)
      : z.number().int().min(1)
  );

export const adminLeadQuerySchema = z.object({
  page: positiveIntParam(ADMIN_LEADS_DEFAULT_PAGE),
  limit: positiveIntParam(ADMIN_LEADS_DEFAULT_LIMIT, ADMIN_LEADS_MAX_LIMIT),
  search: z
    .string()
    .trim()
    .max(200, "Search query is too long.")
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  status: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined))
    .pipe(z.enum(LEAD_STATUSES).optional()),
  budget: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined))
    .pipe(z.enum(LEAD_BUDGETS).optional()),
});

export function parseAdminLeadQuery(
  searchParams: URLSearchParams
):
  | { success: true; data: AdminLeadQuery }
  | { success: false; message: string } {
  const result = adminLeadQuerySchema.safeParse({
    page: searchParams.get("page") ?? undefined,
    limit: searchParams.get("limit") ?? undefined,
    search: searchParams.get("search") ?? undefined,
    status: searchParams.get("status") ?? undefined,
    budget: searchParams.get("budget") ?? undefined,
  });

  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const field = firstIssue?.path.join(".") || "query";
    return {
      success: false,
      message: `Invalid ${field} parameter.`,
    };
  }

  return {
    success: true,
    data: result.data,
  };
}

/**
 * Escapes special regular expression characters so user search strings are
 * treated as literals and cannot trigger ReDoS or invalid regex errors.
 */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildAdminLeadFilter(
  query: Pick<AdminLeadQuery, "search" | "status" | "budget">
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (query.status) {
    filter.status = query.status;
  }

  if (query.budget) {
    filter.budget = query.budget;
  }

  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }, { phone: pattern }];
  }

  return filter;
}

export interface LeanLeadRecord extends Omit<Lead, "createdAt" | "updatedAt"> {
  _id: { toString(): string };
  createdAt: Date | string;
  updatedAt: Date | string;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializeLead(doc: LeanLeadRecord): SerializedLead {
  return {
    id: doc._id.toString(),
    name: doc.name,
    email: doc.email,
    phone: doc.phone,
    company: doc.company,
    budget: doc.budget,
    message: doc.message,
    status: doc.status,
    statusHistory: (doc.statusHistory ?? []).map((entry) => ({
      status: entry.status,
      changedAt: toIsoString(entry.changedAt),
    })),
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}
