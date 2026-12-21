import { timingSafeEqual } from "node:crypto";
import { LEAD_BUDGETS, LEAD_STATUSES } from "@/lib/constants";
import Lead from "@/models/Lead";
import type { LeadBudget, LeadStatus } from "@/types/lead";

export const REPORTING_TIMEZONE = "Asia/Kolkata";
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export interface YesterdayDateRange {
  date: string;
  timezone: typeof REPORTING_TIMEZONE;
  start: Date;
  end: Date;
}

export interface DailySummaryReport {
  date: string;
  timezone: typeof REPORTING_TIMEZONE;
  period: {
    start: string;
    end: string;
  };
  totalLeads: number;
  statusBreakdown: Record<LeadStatus, number>;
  budgetBreakdown: Record<LeadBudget, number>;
}

interface CountBucket {
  _id: string;
  count: number;
}

interface DailyFacetResult {
  total: Array<{ count: number }>;
  byStatus: CountBucket[];
  byBudget: CountBucket[];
}

function getIstCalendarDateParts(referenceDate: Date): {
  year: number;
  month: number;
  day: number;
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORTING_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(referenceDate);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const day = Number(parts.find((p) => p.type === "day")?.value);
  return { year, month, day };
}

function formatDateKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Calculates yesterday's calendar-day boundaries in Asia/Kolkata (IST, UTC+05:30)
 * and returns UTC Date objects for [startOfYesterday, startOfToday).
 */
export function getYesterdayDateRange(
  referenceDate: Date = new Date()
): YesterdayDateRange {
  const { year, month, day } = getIstCalendarDateParts(referenceDate);

  // Use Date.UTC to roll back one calendar day cleanly across month/year/leap-year boundaries.
  const yesterdayUtcMidnight = Date.UTC(year, month - 1, day - 1);
  const todayUtcMidnight = Date.UTC(year, month - 1, day);

  const yesterdayParts = new Date(yesterdayUtcMidnight);
  const date = formatDateKey(
    yesterdayParts.getUTCFullYear(),
    yesterdayParts.getUTCMonth() + 1,
    yesterdayParts.getUTCDate()
  );

  return {
    date,
    timezone: REPORTING_TIMEZONE,
    start: new Date(yesterdayUtcMidnight - IST_OFFSET_MS),
    end: new Date(todayUtcMidnight - IST_OFFSET_MS),
  };
}

/**
 * Validates the x-cron-secret header against CRON_SECRET using timing-safe comparison.
 */
export function validateCronSecret(
  request: Request
): { ok: true } | { ok: false; status: 401 | 500; message: string } {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) {
    return {
      ok: false,
      status: 500,
      message: "Daily summary cron is not configured.",
    };
  }

  const providedSecret = request.headers.get("x-cron-secret")?.trim();
  if (!providedSecret) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized.",
    };
  }

  const expectedBuf = Buffer.from(configuredSecret, "utf8");
  const providedBuf = Buffer.from(providedSecret, "utf8");

  if (
    expectedBuf.length !== providedBuf.length ||
    !timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized.",
    };
  }

  return { ok: true };
}

/**
 * Generates yesterday's lead analytics summary using a single MongoDB $facet aggregation.
 */
export async function generateDailySummary(
  referenceDate: Date = new Date()
): Promise<DailySummaryReport> {
  const range = getYesterdayDateRange(referenceDate);

  const [facet] = await Lead.aggregate<DailyFacetResult>([
    {
      $match: {
        createdAt: {
          $gte: range.start,
          $lt: range.end,
        },
      },
    },
    {
      $facet: {
        total: [{ $count: "count" }],
        byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
        byBudget: [{ $group: { _id: "$budget", count: { $sum: 1 } } }],
      },
    },
  ]);

  const statusBreakdown = Object.fromEntries(
    LEAD_STATUSES.map((status) => [status, 0])
  ) as Record<LeadStatus, number>;

  const budgetBreakdown = Object.fromEntries(
    LEAD_BUDGETS.map((budget) => [budget, 0])
  ) as Record<LeadBudget, number>;

  for (const bucket of facet?.byStatus ?? []) {
    if (bucket._id in statusBreakdown) {
      statusBreakdown[bucket._id as LeadStatus] = bucket.count;
    }
  }

  for (const bucket of facet?.byBudget ?? []) {
    if (bucket._id in budgetBreakdown) {
      budgetBreakdown[bucket._id as LeadBudget] = bucket.count;
    }
  }

  const totalLeads = facet?.total[0]?.count ?? 0;

  return {
    date: range.date,
    timezone: range.timezone,
    period: {
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    },
    totalLeads,
    statusBreakdown,
    budgetBreakdown,
  };
}
