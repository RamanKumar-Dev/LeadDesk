import { NextResponse } from "next/server";
import {
  buildAdminLeadFilter,
  parseAdminLeadQuery,
} from "@/lib/admin-leads";
import {
  AUTH_RESPONSE_HEADERS,
  UnauthorizedError,
  requireAdmin,
} from "@/lib/auth";
import { buildLeadsCsvFilename, generateCsv } from "@/lib/csv";
import { connectToDatabase, sanitizeMongoErrorMessage } from "@/lib/mongodb";
import Lead from "@/models/Lead";
import type { AdminApiErrorResponse } from "@/types/admin";
import type { LeadBudget, LeadStatus } from "@/types/lead";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const LEAD_CSV_HEADERS = [
  "Lead ID",
  "Name",
  "Email",
  "Phone",
  "Company",
  "Budget",
  "Status",
  "Message",
  "Created At",
  "Updated At",
] as const;

interface ExportLeadRecord {
  _id: { toString(): string };
  name: string;
  email: string;
  phone: string;
  company: string;
  budget: LeadBudget;
  status: LeadStatus;
  message: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

function formatCsvDate(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

export async function GET(request: Request): Promise<NextResponse> {
  try {
    await requireAdmin();
  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json<AdminApiErrorResponse>(
        { success: false, message: "Authentication required." },
        { status: 401, headers: AUTH_RESPONSE_HEADERS }
      );
    }
    throw error;
  }

  const { searchParams } = new URL(request.url);
  // Ignore pagination parameters for export so all matching records are returned.
  const filterParams = new URLSearchParams();
  const searchParam = searchParams.get("search");
  const statusParam = searchParams.get("status");
  const budgetParam = searchParams.get("budget");
  if (searchParam !== null) {
    filterParams.set("search", searchParam);
  }
  if (statusParam !== null) {
    filterParams.set("status", statusParam);
  }
  if (budgetParam !== null) {
    filterParams.set("budget", budgetParam);
  }

  const parsedQuery = parseAdminLeadQuery(filterParams);
  if (!parsedQuery.success) {
    return NextResponse.json<AdminApiErrorResponse>(
      { success: false, message: parsedQuery.message },
      { status: 400, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  const filter = buildAdminLeadFilter({
    search: parsedQuery.data.search,
    status: parsedQuery.data.status,
    budget: parsedQuery.data.budget,
  });

  try {
    await connectToDatabase();

    const leads = await Lead.find(filter)
      .sort({ createdAt: -1 })
      .select("_id name email phone company budget status message createdAt updatedAt")
      .lean<ExportLeadRecord[]>();

    const rows = leads.map((lead) => [
      lead._id.toString(),
      lead.name,
      lead.email,
      lead.phone,
      lead.company,
      lead.budget,
      lead.status,
      lead.message,
      formatCsvDate(lead.createdAt),
      formatCsvDate(lead.updatedAt),
    ]);

    const csvContent = generateCsv(LEAD_CSV_HEADERS, rows);
    const filename = buildLeadsCsvFilename(new Date());

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        Pragma: "no-cache",
      },
    });
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Unexpected database error";
    console.error(
      "[GET /api/admin/export] Failed to export leads:",
      sanitizeMongoErrorMessage(rawMessage)
    );

    return NextResponse.json<AdminApiErrorResponse>(
      {
        success: false,
        message: "Unable to export leads. Please try again later.",
      },
      { status: 500, headers: AUTH_RESPONSE_HEADERS }
    );
  }
}
