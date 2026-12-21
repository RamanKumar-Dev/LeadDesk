import { NextResponse } from "next/server";
import { AUTH_RESPONSE_HEADERS, getSession } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const session = await getSession();

  if (!session) {
    return NextResponse.json(
      {
        success: false,
        authenticated: false,
        message: "Authentication required.",
      },
      { status: 401, headers: AUTH_RESPONSE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      success: true,
      authenticated: true,
      user: {
        role: session.role,
      },
    },
    { status: 200, headers: AUTH_RESPONSE_HEADERS }
  );
}
