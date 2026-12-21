import { NextResponse } from "next/server";
import { connectToDatabase, sanitizeMongoErrorMessage } from "@/lib/mongodb";
import { createLeadSchema, formatValidationErrors } from "@/lib/validation";
import Lead from "@/models/Lead";
import type {
  ApiErrorResponse,
  CreateLeadSuccessResponse,
} from "@/types/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  const parsed = createLeadSchema.safeParse(body);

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

  try {
    await connectToDatabase();

    const { name, email, phone, company, budget, message } = parsed.data;
    const createdLead = await Lead.create({
      name,
      email,
      phone,
      company,
      budget,
      message,
    });

    return NextResponse.json<CreateLeadSuccessResponse>(
      {
        success: true,
        message: "Your enquiry has been submitted successfully.",
        data: {
          id: createdLead._id.toString(),
          name: createdLead.name,
          status: createdLead.status,
        },
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Unexpected database error";
    console.error(
      "[POST /api/leads] Failed to create lead:",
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
