import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/models/Lead", () => ({
  default: {
    aggregate: vi.fn(),
  },
}));

import {
  REPORTING_TIMEZONE,
  generateDailySummary,
  getYesterdayDateRange,
} from "@/lib/daily-summary";
import { LEAD_BUDGETS, LEAD_STATUSES } from "@/lib/constants";
import Lead from "@/models/Lead";

describe("daily summary helper (unit tests)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getYesterdayDateRange", () => {
    it("calculates normal day boundaries in Asia/Kolkata converted to UTC", () => {
      // 2026-12-21T10:00:00Z = 2026-12-21 15:30:00 IST
      const range = getYesterdayDateRange(new Date("2026-12-21T10:00:00.000Z"));

      expect(range.date).toBe("2026-12-20");
      expect(range.timezone).toBe(REPORTING_TIMEZONE);
      expect(range.start.toISOString()).toBe("2026-12-19T18:30:00.000Z");
      expect(range.end.toISOString()).toBe("2026-12-20T18:30:00.000Z");
      expect(range.end.getTime() - range.start.getTime()).toBe(24 * 60 * 60 * 1000);
    });

    it("handles IST date rollover when UTC is still the previous day", () => {
      // 2026-12-20T19:00:00Z = 2026-12-21 00:30:00 IST
      const range = getYesterdayDateRange(new Date("2026-12-20T19:00:00.000Z"));

      expect(range.date).toBe("2026-12-20");
      expect(range.start.toISOString()).toBe("2026-12-19T18:30:00.000Z");
      expect(range.end.toISOString()).toBe("2026-12-20T18:30:00.000Z");
    });

    it("handles month boundary correctly", () => {
      // 2026-11-01 06:00:00 IST = 2026-11-01T00:30:00Z
      const range = getYesterdayDateRange(new Date("2026-11-01T00:30:00.000Z"));

      expect(range.date).toBe("2026-10-31");
      expect(range.start.toISOString()).toBe("2026-10-30T18:30:00.000Z");
      expect(range.end.toISOString()).toBe("2026-10-31T18:30:00.000Z");
    });

    it("handles year boundary correctly", () => {
      // 2027-01-01 06:00:00 IST = 2027-01-01T00:30:00Z
      const range = getYesterdayDateRange(new Date("2027-01-01T00:30:00.000Z"));

      expect(range.date).toBe("2026-12-31");
      expect(range.start.toISOString()).toBe("2026-12-30T18:30:00.000Z");
      expect(range.end.toISOString()).toBe("2026-12-31T18:30:00.000Z");
    });

    it("handles leap-year boundary correctly", () => {
      // 2028-03-01 06:00:00 IST = 2028-03-01T00:30:00Z (2028 is a leap year)
      const range = getYesterdayDateRange(new Date("2028-03-01T00:30:00.000Z"));

      expect(range.date).toBe("2028-02-29");
      expect(range.start.toISOString()).toBe("2028-02-28T18:30:00.000Z");
      expect(range.end.toISOString()).toBe("2028-02-29T18:30:00.000Z");
    });
  });

  describe("generateDailySummary", () => {
    it("returns reconciled total, statusBreakdown, and budgetBreakdown with zero-count categories", async () => {
      const refDate = new Date("2026-12-21T10:00:00.000Z");

      vi.mocked(Lead.aggregate).mockResolvedValueOnce([
        {
          total: [{ count: 12 }],
          byStatus: [
            { _id: "new", count: 7 },
            { _id: "qualified", count: 5 },
          ],
          byBudget: [
            { _id: "₹1L – ₹5L", count: 8 },
            { _id: "Above ₹10 lakh", count: 4 },
          ],
        },
      ] as never);

      const report = await generateDailySummary(refDate);

      expect(Lead.aggregate).toHaveBeenCalledWith([
        {
          $match: {
            createdAt: {
              $gte: new Date("2026-12-19T18:30:00.000Z"),
              $lt: new Date("2026-12-20T18:30:00.000Z"),
            },
          },
        },
        expect.objectContaining({
          $facet: expect.any(Object),
        }),
      ]);

      expect(report).toEqual({
        date: "2026-12-20",
        timezone: "Asia/Kolkata",
        period: {
          start: "2026-12-19T18:30:00.000Z",
          end: "2026-12-20T18:30:00.000Z",
        },
        totalLeads: 12,
        statusBreakdown: {
          new: 7,
          contacted: 0,
          qualified: 5,
          lost: 0,
        },
        budgetBreakdown: {
          "Below ₹1 lakh": 0,
          "₹1L – ₹5L": 8,
          "₹5L – ₹10L": 0,
          "Above ₹10 lakh": 4,
        },
      });

      const statusSum = LEAD_STATUSES.reduce(
        (sum, s) => sum + report.statusBreakdown[s],
        0
      );
      const budgetSum = LEAD_BUDGETS.reduce(
        (sum, b) => sum + report.budgetBreakdown[b],
        0
      );
      expect(statusSum).toBe(report.totalLeads);
      expect(budgetSum).toBe(report.totalLeads);
    });

    it("handles an empty database gracefully with all zero counts", async () => {
      vi.mocked(Lead.aggregate).mockResolvedValueOnce([
        {
          total: [],
          byStatus: [],
          byBudget: [],
        },
      ] as never);

      const report = await generateDailySummary(new Date("2026-12-21T10:00:00.000Z"));

      expect(report.totalLeads).toBe(0);
      expect(report.statusBreakdown).toEqual({
        new: 0,
        contacted: 0,
        qualified: 0,
        lost: 0,
      });
      expect(report.budgetBreakdown).toEqual({
        "Below ₹1 lakh": 0,
        "₹1L – ₹5L": 0,
        "₹5L – ₹10L": 0,
        "Above ₹10 lakh": 0,
      });

      const serialized = JSON.stringify(report);
      expect(serialized).not.toContain("email");
      expect(serialized).not.toContain("phone");
      expect(serialized).not.toContain("company");
    });
  });
});
