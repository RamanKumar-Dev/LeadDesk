import { NextResponse } from "next/server";
import {
  DuplicateLeadConflictError,
  upsertLeadWithDeduplication,
} from "@/lib/duplicate-lead";
import { connectToDatabase, sanitizeMongoErrorMessage } from "@/lib/mongodb";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  formatValidationErrors,
  publicLeadSubmissionSchema,
} from "@/lib/validation";
import type {
  ApiErrorResponse,
  CreateLeadSuccessResponse,
} from "@/types/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUCCESS_MESSAGE = "Your enquiry has been submitted successfully.";

function toFirstFieldErrorMap(
  fieldErrors: Record<string, string[]>
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [field, messages] of Object.entries(fieldErrors)) {
    const firstMessage = messages[0];
    if (firstMessage) {
      result[field] = firstMessage;
    }
  }

  return result;
}

export async function POST(
  request: Request
): Promise<NextResponse<CreateLeadSuccessResponse | ApiErrorResponse>> {
  // 1. Identify client IP from trusted proxy headers.
  const clientIp = getClientIp(request);

  // 2. Parse JSON safely.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      {
        success: false,
        message: "Invalid JSON payload.",
      },
      { status: 400 }
    );
  }

  // 3. Validate regular enquiry fields (and optional honeypot field).
  const parsed = publicLeadSubmissionSchema.safeParse(body);

  if (!parsed.success) {
    const errors = toFirstFieldErrorMap(formatValidationErrors(parsed.error));

    return NextResponse.json<ApiErrorResponse>(
      {
        success: false,
        message: "Validation failed.",
        errors,
      },
      { status: 400 }
    );
  }

  const { website, ...leadInput } = parsed.data;

  // 4. Honeypot check: silently accept bot submissions without touching the DB
  //    or consuming legitimate rate-limit quota.
  if (typeof website === "string" && website.trim().length > 0) {
    return NextResponse.json<CreateLeadSuccessResponse>(
      {
        success: true,
        message: SUCCESS_MESSAGE,
      },
      { status: 201 }
    );
  }

  try {
    await connectToDatabase();

    // 5. Enforce persistent rolling-hour IP rate limit.
    const rateLimit = await checkRateLimit(clientIp);
    if (!rateLimit.allowed) {
      return NextResponse.json<ApiErrorResponse>(
        {
          success: false,
          message: "Too many submissions. Please try again later.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    // 6–7. Atomically deduplicate (email OR phone within 24h) and create/update lead.
    const { lead, duplicate } = await upsertLeadWithDeduplication(leadInput);

    // 8. Return appropriate response status (200 for duplicate update, 201 for new lead).
    return NextResponse.json<CreateLeadSuccessResponse>(
      {
        success: true,
        message: SUCCESS_MESSAGE,
        data: {
          id: lead.id,
          name: lead.name,
          status: lead.status,
          duplicate,
        },
      },
      { status: duplicate ? 200 : 201 }
    );
  } catch (error: unknown) {
    if (error instanceof DuplicateLeadConflictError) {
      console.error("[POST /api/leads] Identity conflict:", error.message);

      return NextResponse.json<ApiErrorResponse>(
        {
          success: false,
          message:
            "We could not process this enquiry due to conflicting existing records. Please contact support.",
        },
        { status: 409 }
      );
    }

    const rawMessage =
      error instanceof Error ? error.message : "Unexpected database error";
    console.error(
      "[POST /api/leads] Failed to process lead submission:",
      sanitizeMongoErrorMessage(rawMessage)
    );

    return NextResponse.json<ApiErrorResponse>(
      {
        success: false,
        message: "Something went wrong. Please try again later.",
      },
      { status: 500 }
    );
  }
}
