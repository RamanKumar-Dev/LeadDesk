import { describe, expect, it } from "vitest";
import {
  buildLeadsCsvFilename,
  escapeCsvCell,
  generateCsv,
  sanitizeCsvCell,
} from "@/lib/csv";

describe("CSV utility (unit tests)", () => {
  it("generates a CSV document with header row and CRLF endings", () => {
    const csv = generateCsv(
      ["Lead ID", "Name", "Budget"],
      [["1", "Raman Kumar", "₹1L – ₹5L"]]
    );
    expect(csv).toBe("Lead ID,Name,Budget\r\n1,Raman Kumar,₹1L – ₹5L");
  });

  it("escapes commas correctly", () => {
    expect(escapeCsvCell("Acme, Inc.")).toBe('"Acme, Inc."');
  });

  it("escapes double quotes correctly", () => {
    expect(escapeCsvCell('Said "hello"')).toBe('"Said ""hello"""');
  });

  it("handles multiline messages correctly", () => {
    expect(escapeCsvCell("Line 1\nLine 2\r\nLine 3")).toBe(
      '"Line 1\nLine 2\r\nLine 3"'
    );
  });

  it("handles null, undefined, and empty values safely", () => {
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
    expect(escapeCsvCell("")).toBe("");
  });

  it("protects against formula injection for =, +, -, and @ prefixes", () => {
    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeCsvCell("+1+2")).toBe("'+1+2");
    expect(sanitizeCsvCell("-100")).toBe("'-100");
    expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
  });

  it("protects against formula injection for leading tab and control characters", () => {
    expect(sanitizeCsvCell("\t=1+1")).toBe("'\t=1+1");
    expect(sanitizeCsvCell("\r=1+1")).toBe("'\r=1+1");
    expect(sanitizeCsvCell("\n=1+1")).toBe("'\n=1+1");
  });

  it("leaves ordinary legitimate values untouched", () => {
    expect(sanitizeCsvCell("Raman Kumar")).toBe("Raman Kumar");
    expect(sanitizeCsvCell("Below ₹1 lakh")).toBe("Below ₹1 lakh");
  });

  it("builds a dated UTC filename", () => {
    expect(buildLeadsCsvFilename(new Date("2026-12-21T10:00:00.000Z"))).toBe(
      "leaddesk-leads-2026-12-21.csv"
    );
  });
});
