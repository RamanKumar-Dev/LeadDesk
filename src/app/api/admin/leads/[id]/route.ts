import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { serializeLead, type LeanLeadRecord } from "@/lib/admin-leads";
import {
  AUTH_RESPONSE_HEADERS,
  UnauthorizedError,
  requireAdmin,
} from "@/lib/auth";
import { verifySameOriginRequest } from "@/lib/csrf";
import { connectToDatabase, sanitizeMongoErrorMessage } from "@/lib/mongodb";
import { updateLeadStatusSchema } from "@/lib/validation";
import Lead from "@/models/Lead";
import type {
  AdminApiErrorResponse,
  AdminLeadUpdateResponse,
} from "@/types/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(
  request: Request,
  context: RouteContext
): Promise<NextResponse<AdminLeadUpdateResponse | AdminApiErrorResponse>> {
  if (!verifySameOriginRequest(request)) {
    return NextResponse.json<AdminApiErrorResponse>(
      { success: false, message: "Forbidden." },
      { status: 403, headers: AUTH_RESPONSE_HEADERS }
    );
  }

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

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json<AdminApiErrorResponse>(
      { success: false, message: "Invalid lead ID." },
      { status: 400, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json<AdminApiErrorResponse>(
      { success: false, message: "Invalid JSON payload." },
      { status: 400, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  const parsed = updateLeadStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json<AdminApiErrorResponse>(
      {
        success: false,
        message: "Validation failed.",
        errors: {
          status: parsed.error.issues[0]?.message ?? "Invalid status value.",
        },
      },
      { status: 400, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  const nextStatus = parsed.data.status;
  const now = new Date();

  try {
    await connectToDatabase();

    // Conditional atomic update: only modifies status and appends history when
    // the current status differs from nextStatus. Serialized by MongoDB's
    // document write lock so concurrent updates never overwrite history entries.
    const updatedLead = await Lead.findOneAndUpdate(
      { _id: id, status: { $ne: nextStatus } },
      {
        $set: { status: nextStatus },
        $push: {
          statusHistory: {
            status: nextStatus,
            changedAt: now,
          },
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    ).lean<LeanLeadRecord | null>();

    if (updatedLead) {
      return NextResponse.json<AdminLeadUpdateResponse>(
        {
          success: true,
          message: "Lead status updated successfully.",
          data: serializeLead(updatedLead),
          unchanged: false,
        },
        { status: 200, headers: AUTH_RESPONSE_HEADERS }
      );
    }

    // No document matched { _id: id, status: { $ne: nextStatus } }.
    // Either the lead does not exist (404) or its status already equals nextStatus.
    const existingLead = await Lead.findById(id).lean<LeanLeadRecord | null>();
    if (!existingLead) {
      return NextResponse.json<AdminApiErrorResponse>(
        { success: false, message: "Lead not found." },
        { status: 404, headers: AUTH_RESPONSE_HEADERS }
      );
    }

    return NextResponse.json<AdminLeadUpdateResponse>(
      {
        success: true,
        message: "Lead status is already up to date.",
        data: serializeLead(existingLead),
        unchanged: true,
      },
      { status: 200, headers: AUTH_RESPONSE_HEADERS }
    );
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Unexpected database error";
    console.error(
      "[PATCH /api/admin/leads/[id]] Failed to update lead status:",
      sanitizeMongoErrorMessage(rawMessage)
    );

    return NextResponse.json<AdminApiErrorResponse>(
      {
        success: false,
        message: "Unable to update lead status. Please try again.",
      },
      { status: 500, headers: AUTH_RESPONSE_HEADERS }
    );
  }
}
