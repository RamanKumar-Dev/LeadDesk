import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { AUTH_RESPONSE_HEADERS } from "@/lib/auth";
import { connectToDatabase, sanitizeMongoErrorMessage } from "@/lib/mongodb";
import { processPendingWebhookEvents } from "@/lib/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_BATCH_LIMIT = 10;

function verifyCronBearerSecret(request: Request):
  | { ok: true }
  | { ok: false; status: 401 | 500; message: string } {
  const configuredSecret = process.env.WEBHOOK_CRON_SECRET?.trim();
  if (!configuredSecret) {
    return {
      ok: false,
      status: 500,
      message: "Webhook worker is not configured.",
    };
  }

  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return {
      ok: false,
      status: 401,
      message: "Unauthorized.",
    };
  }

  const providedSecret = authHeader.slice("Bearer ".length).trim();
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

export async function POST(request: Request): Promise<NextResponse> {
  const authResult = verifyCronBearerSecret(request);
  if (!authResult.ok) {
    return NextResponse.json(
      { success: false, message: authResult.message },
      { status: authResult.status, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  try {
    await connectToDatabase();
    const summary = await processPendingWebhookEvents({
      limit: DEFAULT_BATCH_LIMIT,
    });

    return NextResponse.json(summary, {
      status: 200,
      headers: AUTH_RESPONSE_HEADERS,
    });
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Unexpected worker error";
    console.error(
      "[POST /api/cron/webhooks] Worker execution failed:",
      sanitizeMongoErrorMessage(rawMessage)
    );

    return NextResponse.json(
      { success: false, message: "Webhook processing failed." },
      { status: 500, headers: AUTH_RESPONSE_HEADERS }
    );
  }
}
