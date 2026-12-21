import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_ROLE,
  ADMIN_SUBJECT,
  SESSION_COOKIE_NAME,
  resetAuthCache,
  verifyAdminPassword,
} from "@/lib/auth";
import { signAdminSessionToken, verifySession } from "@/lib/session-token";
import {
  buildAdminLeadFilter,
  parseAdminLeadQuery,
  serializeLead,
} from "@/lib/admin-leads";
import { generateCsv } from "@/lib/csv";
import { LEAD_CSV_HEADERS } from "@/app/api/admin/export/route";
import { createLeadSchema, updateLeadStatusSchema } from "@/lib/validation";

const TEST_SECRET = "integration-flow-secret-well-over-32-bytes-long!!";
const TEST_PASSWORD = "IntegrationPassword!123";

describe("integration-style flows (without live MongoDB)", () => {
  const originalPassword = process.env.ADMIN_PASSWORD;
  const originalSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthCache();
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.SESSION_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    if (originalPassword === undefined) {
      delete process.env.ADMIN_PASSWORD;
    } else {
      process.env.ADMIN_PASSWORD = originalPassword;
    }
    if (originalSecret === undefined) {
      delete process.env.SESSION_SECRET;
    } else {
      process.env.SESSION_SECRET = originalSecret;
    }
    resetAuthCache();
  });

  it("Flow B: password verification -> HS256 JWT creation -> verification -> invalidation", async () => {
    const validPassword = await verifyAdminPassword(TEST_PASSWORD);
    expect(validPassword).toBe(true);

    const token = await signAdminSessionToken();
    expect(typeof token).toBe("string");
    expect(SESSION_COOKIE_NAME).toBe("leaddesk_session");

    const session = await verifySession(token);
    expect(session?.sub).toBe(ADMIN_SUBJECT);
    expect(session?.role).toBe(ADMIN_ROLE);

    // Tampered token or missing cookie value is rejected immediately.
    await expect(verifySession(`${token}tampered`)).resolves.toBeNull();
    await expect(verifySession(undefined)).resolves.toBeNull();
  });

  it("Flow C: public validation -> admin query/filter -> status update -> CSV export", () => {
    const createdInput = createLeadSchema.parse({
      name: "  Asha Mehta ",
      email: "  ASHA@Example.COM ",
      phone: "9876543210",
      company: "Mehta, Ventures",
      budget: "₹5L – ₹10L",
      message: "=Need CRM automation\nfor 3 offices",
    });

    const createdAt = new Date("2026-12-20T09:00:00.000Z");
    const statusUpdate = updateLeadStatusSchema.parse({ status: "qualified" });

    const serialized = serializeLead({
      _id: { toString: () => "65f1a2b3c4d5e6f7a8b9c0f9" },
      ...createdInput,
      status: statusUpdate.status,
      statusHistory: [
        { status: "new", changedAt: createdAt },
        { status: "qualified", changedAt: new Date("2026-12-21T09:00:00.000Z") },
      ],
      createdAt,
      updatedAt: new Date("2026-12-21T09:00:00.000Z"),
    });

    const query = parseAdminLeadQuery(
      new URLSearchParams({
        search: "asha",
        status: "qualified",
        budget: "₹5L – ₹10L",
      })
    );
    expect(query.success).toBe(true);

    if (query.success) {
      const filter = buildAdminLeadFilter(query.data);
      expect(filter.status).toBe("qualified");
      expect(filter.budget).toBe("₹5L – ₹10L");
      expect(Array.isArray(filter.$or)).toBe(true);
    }

    const csv = generateCsv(LEAD_CSV_HEADERS, [
      [
        serialized.id,
        serialized.name,
        serialized.email,
        serialized.phone,
        serialized.company,
        serialized.budget,
        serialized.status,
        serialized.message,
        serialized.createdAt,
        serialized.updatedAt,
      ],
    ]);

    expect(csv).toContain("Lead ID,Name,Email,Phone,Company,Budget,Status,Message,Created At,Updated At");
    expect(csv).toContain("asha@example.com");
    expect(csv).toContain('"Mehta, Ventures"');
    expect(csv).toContain('"\'=Need CRM automation\nfor 3 offices"');
    expect(csv).toContain("₹5L – ₹10L");
  });
});
