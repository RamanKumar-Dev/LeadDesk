import { NextResponse } from "next/server";
import { AUTH_RESPONSE_HEADERS, deleteSession } from "@/lib/auth";
import { verifySameOriginRequest } from "@/lib/csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  await deleteSession();

  return NextResponse.json(
    {
      success: true,
      message: "Logout successful.",
    },
    { status: 200, headers: AUTH_RESPONSE_HEADERS }
  );
}
