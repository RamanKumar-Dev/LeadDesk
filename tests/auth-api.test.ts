import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

vi.mock("@/lib/mongodb", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mongodb")>();
  return {
    ...actual,
    connectToDatabase: vi.fn(),
  };
});

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rate-limit")>();
  return {
    ...actual,
    checkRateLimit: vi.fn(),
    resetRateLimit: vi.fn(),
  };
});

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    verifyAdminPassword: vi.fn(),
    createSession: vi.fn(),
    getSession: vi.fn(),
    deleteSession: vi.fn(),
  };
});

import { POST as loginPOST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { GET as meGET } from "@/app/api/auth/me/route";
import {
  AuthConfigError,
  createSession,
  deleteSession,
  getSession,
  verifyAdminPassword,
} from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import {
  LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
  LOGIN_RATE_LIMIT_WINDOW_MS,
  checkRateLimit,
  resetRateLimit,
} from "@/lib/rate-limit";

function createJsonPost(
  url: string,
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function allowLoginRateLimit() {
  vi.mocked(checkRateLimit).mockResolvedValueOnce({
    allowed: true,
    limit: LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
    remaining: 4,
    retryAfterSeconds: 0,
    resetAt: new Date(Date.now() + LOGIN_RATE_LIMIT_WINDOW_MS),
  });
}

describe("auth API routes (unit tests)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("POST /api/auth/login returns HTTP 200 without exposing JWT for valid credentials", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    allowLoginRateLimit();
    vi.mocked(verifyAdminPassword).mockResolvedValueOnce(true);
    vi.mocked(createSession).mockResolvedValueOnce("signed-jwt-token");
    vi.mocked(resetRateLimit).mockResolvedValueOnce();

    const response = await loginPOST(
      createJsonPost(
        "http://localhost:3000/api/auth/login",
        { password: "CorrectPassword!" },
        {
          origin: "http://localhost:3000",
          "x-real-ip": "203.0.113.10",
        }
      )
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      message: "Login successful.",
    });
    expect(JSON.stringify(body)).not.toContain("signed-jwt-token");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(checkRateLimit).toHaveBeenCalledWith("203.0.113.10", {
      namespace: "admin-login",
      maxRequests: LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
      windowMs: LOGIN_RATE_LIMIT_WINDOW_MS,
    });
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(resetRateLimit).toHaveBeenCalledWith("203.0.113.10", "admin-login");
  });

  it("POST /api/auth/login returns HTTP 401 for invalid credentials", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    allowLoginRateLimit();
    vi.mocked(verifyAdminPassword).mockResolvedValueOnce(false);

    const response = await loginPOST(
      createJsonPost("http://localhost:3000/api/auth/login", {
        password: "WrongPassword!",
      })
    );
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body).toEqual({
      success: false,
      message: "Invalid credentials.",
    });
    expect(createSession).not.toHaveBeenCalled();
    expect(resetRateLimit).not.toHaveBeenCalled();
  });

  it("POST /api/auth/login returns HTTP 400 when password is missing", async () => {
    const response = await loginPOST(
      createJsonPost("http://localhost:3000/api/auth/login", {})
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.success).toBe(false);
    expect(connectToDatabase).not.toHaveBeenCalled();
  });

  it("POST /api/auth/login handles malformed JSON safely with HTTP 400", async () => {
    const request = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });

    const response = await loginPOST(request);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body).toEqual({
      success: false,
      message: "Invalid JSON payload.",
    });
  });

  it("POST /api/auth/login enforces rate limit and returns HTTP 429", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    vi.mocked(checkRateLimit).mockResolvedValueOnce({
      allowed: false,
      limit: LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
      remaining: 0,
      retryAfterSeconds: 600,
      resetAt: new Date(Date.now() + 600_000),
    });

    const response = await loginPOST(
      createJsonPost("http://localhost:3000/api/auth/login", {
        password: "AttemptPassword!",
      })
    );
    const body = await response.json();

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("600");
    expect(body.success).toBe(false);
    expect(verifyAdminPassword).not.toHaveBeenCalled();
  });

  it("POST /api/auth/login blocks cross-origin CSRF attempts with HTTP 403", async () => {
    const response = await loginPOST(
      createJsonPost(
        "http://localhost:3000/api/auth/login",
        { password: "CorrectPassword!" },
        { origin: "https://attacker.example" }
      )
    );

    expect(response.status).toBe(403);
    expect(connectToDatabase).not.toHaveBeenCalled();
  });

  it("POST /api/auth/login returns safe HTTP 500 when auth config is missing", async () => {
    vi.mocked(connectToDatabase).mockResolvedValueOnce(mongoose);
    allowLoginRateLimit();
    vi.mocked(verifyAdminPassword).mockRejectedValueOnce(
      new AuthConfigError("ADMIN_PASSWORD missing")
    );

    const response = await loginPOST(
      createJsonPost("http://localhost:3000/api/auth/login", {
        password: "SomePassword!",
      })
    );
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("ADMIN_PASSWORD");
  });

  it("GET /api/auth/me returns admin role when authenticated", async () => {
    vi.mocked(getSession).mockResolvedValueOnce({
      sub: "admin",
      role: "admin",
      iat: 1000,
      exp: 2000,
    });

    const response = await meGET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      authenticated: true,
      user: {
        role: "admin",
      },
    });
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });

  it("GET /api/auth/me returns HTTP 401 when unauthenticated", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null);

    const response = await meGET();
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body).toEqual({
      success: false,
      authenticated: false,
      message: "Authentication required.",
    });
  });

  it("POST /api/auth/logout clears the session cookie", async () => {
    vi.mocked(deleteSession).mockResolvedValueOnce();

    const response = await logoutPOST(
      new Request("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
      })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      message: "Logout successful.",
    });
    expect(deleteSession).toHaveBeenCalledTimes(1);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });

  it("POST /api/auth/logout blocks cross-origin CSRF attempts with HTTP 403", async () => {
    const response = await logoutPOST(
      new Request("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: { origin: "https://attacker.example" },
      })
    );

    expect(response.status).toBe(403);
    expect(deleteSession).not.toHaveBeenCalled();
  });
});
