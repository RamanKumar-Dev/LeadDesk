import { NextResponse } from "next/server";
import {
  AUTH_RESPONSE_HEADERS,
  UnauthorizedError,
  requireAdmin,
} from "@/lib/auth";
import { connectToDatabase, sanitizeMongoErrorMessage } from "@/lib/mongodb";
import Lead from "@/models/Lead";
import type {
  AdminApiErrorResponse,
  AdminStatsData,
  AdminStatsResponse,
} from "@/types/admin";
import type { LeadStatus } from "@/types/lead";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface StatusCountBucket {
  _id: LeadStatus;
  count: number;
}

export async function GET(): Promise<
  NextResponse<AdminStatsResponse | AdminApiErrorResponse>
> {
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

  try {
    await connectToDatabase();

    const buckets = await Lead.aggregate<StatusCountBucket>([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
    ]);

    const stats: AdminStatsData = {
      total: 0,
      new: 0,
      contacted: 0,
      qualified: 0,
      lost: 0,
    };

    for (const bucket of buckets) {
      if (bucket._id in stats && bucket._id !== ("total" as string)) {
        stats[bucket._id] = bucket.count;
      }
      stats.total += bucket.count;
    }

    return NextResponse.json<AdminStatsResponse>(
      {
        success: true,
        data: stats,
      },
      { status: 200, headers: AUTH_RESPONSE_HEADERS }
    );
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Unexpected database error";
    console.error(
      "[GET /api/admin/stats] Failed to fetch stats:",
      sanitizeMongoErrorMessage(rawMessage)
    );

    return NextResponse.json<AdminApiErrorResponse>(
      {
        success: false,
        message: "Unable to load dashboard statistics. Please try again.",
      },
      { status: 500, headers: AUTH_RESPONSE_HEADERS }
    );
  }
}
