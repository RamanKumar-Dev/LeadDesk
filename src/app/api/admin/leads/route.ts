import { NextResponse } from "next/server";
import {
  buildAdminLeadFilter,
  parseAdminLeadQuery,
  serializeLead,
  type LeanLeadRecord,
} from "@/lib/admin-leads";
import {
  AUTH_RESPONSE_HEADERS,
  UnauthorizedError,
  requireAdmin,
} from "@/lib/auth";
import { connectToDatabase, sanitizeMongoErrorMessage } from "@/lib/mongodb";
import Lead from "@/models/Lead";
import type {
  AdminApiErrorResponse,
  AdminLeadListResponse,
} from "@/types/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request
): Promise<NextResponse<AdminLeadListResponse | AdminApiErrorResponse>> {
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
  const parsedQuery = parseAdminLeadQuery(searchParams);

  if (!parsedQuery.success) {
    return NextResponse.json<AdminApiErrorResponse>(
      { success: false, message: parsedQuery.message },
      { status: 400, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  const { page, limit, search, status, budget } = parsedQuery.data;
  const filter = buildAdminLeadFilter({ search, status, budget });
  const skip = (page - 1) * limit;

  try {
    await connectToDatabase();

    const [leads, total] = await Promise.all([
      Lead.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean<LeanLeadRecord[]>(),
      Lead.countDocuments(filter),
    ]);

    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return NextResponse.json<AdminLeadListResponse>(
      {
        success: true,
        data: leads.map(serializeLead),
        pagination: {
          page,
          limit,
          total,
          totalPages,
        },
      },
      { status: 200, headers: AUTH_RESPONSE_HEADERS }
    );
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Unexpected database error";
    console.error(
      "[GET /api/admin/leads] Failed to fetch leads:",
      sanitizeMongoErrorMessage(rawMessage)
    );

    return NextResponse.json<AdminApiErrorResponse>(
      { success: false, message: "Unable to load leads. Please try again." },
      { status: 500, headers: AUTH_RESPONSE_HEADERS }
    );
  }
}
