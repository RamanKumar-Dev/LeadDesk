import { NextResponse } from "next/server";
import { z } from "zod";
import {
  AUTH_RESPONSE_HEADERS,
  AuthConfigError,
  createSession,
  verifyAdminPassword,
} from "@/lib/auth";
import { verifySameOriginRequest } from "@/lib/csrf";
import { connectToDatabase, sanitizeMongoErrorMessage } from "@/lib/mongodb";
import {
  LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
  LOGIN_RATE_LIMIT_WINDOW_MS,
  checkRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LOGIN_RATE_LIMIT_NAMESPACE = "admin-login";

const loginSchema = z
  .object({
    password: z
      .string({ error: "Password is required." })
      .min(1, "Password is required.")
      .max(256, "Password is invalid."),
  })
  .strict();

export async function POST(request: Request): Promise<NextResponse> {
  if (!verifySameOriginRequest(request)) {
    return NextResponse.json(
      {
        success: false,
        message: "Forbidden.",
      },
      { status: 403, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        success: false,
        message: "Invalid JSON payload.",
      },
      { status: 400, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        message: "Password is required.",
      },
      { status: 400, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  const clientIp = getClientIp(request);

  try {
    await connectToDatabase();

    // Gate attempts atomically before password verification so concurrent
    // brute-force requests cannot bypass the 5-attempt / 15-minute threshold.
    const rateLimit = await checkRateLimit(clientIp, {
      namespace: LOGIN_RATE_LIMIT_NAMESPACE,
      maxRequests: LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
      windowMs: LOGIN_RATE_LIMIT_WINDOW_MS,
    });

    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          message: "Too many login attempts. Please try again later.",
        },
        {
          status: 429,
          headers: {
            ...AUTH_RESPONSE_HEADERS,
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    const isValid = await verifyAdminPassword(parsed.data.password);
    if (!isValid) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid credentials.",
        },
        { status: 401, headers: AUTH_RESPONSE_HEADERS }
      );
    }

    // Create the signed session cookie before clearing failed-attempt history
    // so missing SESSION_SECRET never falsely resets an attacker's counter.
    await createSession();

    try {
      await resetRateLimit(clientIp, LOGIN_RATE_LIMIT_NAMESPACE);
    } catch {
      // Non-fatal: login already succeeded and cookie is set.
    }

    return NextResponse.json(
      {
        success: true,
        message: "Login successful.",
      },
      { status: 200, headers: AUTH_RESPONSE_HEADERS }
    );
  } catch (error: unknown) {
    if (error instanceof AuthConfigError) {
      console.error("[POST /api/auth/login] Auth configuration error:", error.message);
    } else {
      const rawMessage =
        error instanceof Error ? error.message : "Unexpected login error";
      console.error(
        "[POST /api/auth/login] Login error:",
        sanitizeMongoErrorMessage(rawMessage)
      );
    }

    return NextResponse.json(
      {
        success: false,
        message: "Authentication service is temporarily unavailable.",
      },
      { status: 500, headers: AUTH_RESPONSE_HEADERS }
    );
  }
}
