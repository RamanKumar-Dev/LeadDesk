import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { escapeRegex } from "@/lib/admin-leads";
import {
  ADMIN_ROLE,
  ADMIN_SUBJECT,
  JWT_ALGORITHM,
  JWT_AUDIENCE,
  JWT_ISSUER,
  verifySession,
} from "@/lib/session-token";
import { createLeadSchema } from "@/lib/validation";

const TEST_SECRET = "edge-case-session-secret-well-over-32-bytes-long!";

const validLead = {
  name: "Raman Kumar",
  email: "raman@example.com",
  phone: "9876543210",
  company: "Example Technologies",
  budget: "₹1L – ₹5L" as const,
  message: "Interested in your services for our upcoming launch.",
};

describe("missing edge-case tests (Module 8)", () => {
  const originalSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    process.env.SESSION_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.SESSION_SECRET;
    } else {
      process.env.SESSION_SECRET = originalSecret;
    }
  });

  it("rejects whitespace-only values for required lead fields", () => {
    const result = createLeadSchema.safeParse({
      ...validLead,
      name: "   ",
      company: "   ",
      message: "          ",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = new Set(result.error.issues.map((issue) => issue.path[0]));
      expect(fields.has("name")).toBe(true);
      expect(fields.has("company")).toBe(true);
      expect(fields.has("message")).toBe(true);
    }
  });

  it("rejects extremely long inputs exceeding field limits", () => {
    const result = createLeadSchema.safeParse({
      ...validLead,
      name: "A".repeat(101),
      company: "B".repeat(101),
      message: "C".repeat(2001),
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = new Set(result.error.issues.map((issue) => issue.path[0]));
      expect(fields.has("name")).toBe(true);
      expect(fields.has("company")).toBe(true);
      expect(fields.has("message")).toBe(true);
    }
  });

  it("escapes regex metacharacters in search strings safely", () => {
    const malicious = ".*+?^${}()|[]\\";
    const escaped = escapeRegex(malicious);
    const regex = new RegExp(escaped, "i");

    expect(regex.test(malicious)).toBe(true);
    expect(regex.test("normal-lead")).toBe(false);
  });

  it("rejects JWTs with wrong issuer, wrong audience, or wrong subject", async () => {
    const key = new TextEncoder().encode(TEST_SECRET);
    const now = Math.floor(Date.now() / 1000);

    const wrongIssuer = await new SignJWT({ role: ADMIN_ROLE })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(ADMIN_SUBJECT)
      .setIssuer("other-issuer")
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);

    const wrongAudience = await new SignJWT({ role: ADMIN_ROLE })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(ADMIN_SUBJECT)
      .setIssuer(JWT_ISSUER)
      .setAudience("other-audience")
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);

    const wrongSubject = await new SignJWT({ role: ADMIN_ROLE })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject("guest")
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);

    await expect(verifySession(wrongIssuer)).resolves.toBeNull();
    await expect(verifySession(wrongAudience)).resolves.toBeNull();
    await expect(verifySession(wrongSubject)).resolves.toBeNull();
  });
});
