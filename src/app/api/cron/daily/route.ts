import { NextResponse } from "next/server";
import { AUTH_RESPONSE_HEADERS } from "@/lib/auth";
import {
  generateDailySummary,
  validateCronSecret,
} from "@/lib/daily-summary";
import { connectToDatabase, sanitizeMongoErrorMessage } from "@/lib/mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const authResult = validateCronSecret(request);
  if (!authResult.ok) {
    return NextResponse.json(
      { success: false, message: authResult.message },
      { status: authResult.status, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  try {
    await connectToDatabase();
    const report = await generateDailySummary();

    return NextResponse.json(
      {
        success: true,
        report,
      },
      { status: 200, headers: AUTH_RESPONSE_HEADERS }
    );
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Unexpected database error";
    console.error(
      "[GET /api/cron/daily] Failed to generate daily summary:",
      sanitizeMongoErrorMessage(rawMessage)
    );

    return NextResponse.json(
      {
        success: false,
        message: "Unable to generate daily summary.",
      },
      { status: 500, headers: AUTH_RESPONSE_HEADERS }
    );
  }
}
