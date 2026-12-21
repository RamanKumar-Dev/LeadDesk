import { NextResponse } from "next/server";
import { EnvConfigError } from "@/lib/env";
import {
  DatabaseConnectionError,
  pingDatabase,
  sanitizeMongoErrorMessage,
} from "@/lib/mongodb";
import type {
  HealthCheckErrorResponse,
  HealthCheckSuccessResponse,
} from "@/types/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<
  NextResponse<HealthCheckSuccessResponse | HealthCheckErrorResponse>
> {
  const timestamp = new Date().toISOString();

  try {
    const latencyMs = await pingDatabase();

    return NextResponse.json<HealthCheckSuccessResponse>(
      {
        status: "ok",
        database: "connected",
        latencyMs,
        timestamp,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error: unknown) {
    if (error instanceof EnvConfigError) {
      console.error("[GET /api/health] Configuration error:", error.message);

      return NextResponse.json<HealthCheckErrorResponse>(
        {
          status: "error",
          database: "disconnected",
          error: "Database configuration is missing or invalid.",
          timestamp,
        },
        {
          status: 503,
          headers: {
            "Cache-Control": "no-store",
          },
        }
      );
    }

    if (error instanceof DatabaseConnectionError) {
      console.error("[GET /api/health] Database error:", error.message);
    } else {
      const message =
        error instanceof Error ? error.message : "Unexpected health check error";
      console.error(
        "[GET /api/health] Unexpected error:",
        sanitizeMongoErrorMessage(message)
      );
    }

    return NextResponse.json<HealthCheckErrorResponse>(
      {
        status: "error",
        database: "disconnected",
        error: "Unable to connect to the database.",
        timestamp,
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
