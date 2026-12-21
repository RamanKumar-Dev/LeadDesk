import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";

const cookieStoreMock = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
};

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => cookieStoreMock),
}));

import {
  ADMIN_ROLE,
  ADMIN_SUBJECT,
  AuthConfigError,
  SESSION_COOKIE_NAME,
  UnauthorizedError,
  createSession,
  deleteSession,
  getSessionCookieOptions,
  requireAdmin,
  resetAuthCache,
  verifyAdminPassword,
  verifySession,
} from "@/lib/auth";
import { verifySameOriginRequest } from "@/lib/csrf";
import {
  JWT_ALGORITHM,
  JWT_AUDIENCE,
  JWT_ISSUER,
  signAdminSessionToken,
} from "@/lib/session-token";

const TEST_SECRET = "test-session-secret-that-is-well-over-32-bytes-long!";
const TEST_PASSWORD = "StrongTestPassword!123";

describe("auth utilities (unit tests)", () => {
  const originalPassword = process.env.ADMIN_PASSWORD;
  const originalSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthCache();
    process.env.ADMIN_PASSWORD = TEST_PASSWORD;
    process.env.SESSION_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    if (originalPassword === undefined) {
      delete process.env.ADMIN_PASSWORD;
    } else {
      process.env.ADMIN_PASSWORD = originalPassword;
    }
    if (originalSecret === undefined) {
      delete process.env.SESSION_SECRET;
    } else {
      process.env.SESSION_SECRET = originalSecret;
    }
    resetAuthCache();
  });

  it("authenticates the correct admin password using bcryptjs", async () => {
    await expect(verifyAdminPassword(TEST_PASSWORD)).resolves.toBe(true);
  });

  it("supports a pre-hashed bcrypt ADMIN_PASSWORD value", async () => {
    process.env.ADMIN_PASSWORD = await bcrypt.hash(TEST_PASSWORD, 4);
    resetAuthCache();
    await expect(verifyAdminPassword(TEST_PASSWORD)).resolves.toBe(true);
    await expect(verifyAdminPassword("wrong")).resolves.toBe(false);
  });

  it("rejects an incorrect admin password", async () => {
    await expect(verifyAdminPassword("WrongPassword!")).resolves.toBe(false);
    await expect(verifyAdminPassword("")).resolves.toBe(false);
  });

  it("throws AuthConfigError when ADMIN_PASSWORD is missing", async () => {
    delete process.env.ADMIN_PASSWORD;
    await expect(verifyAdminPassword(TEST_PASSWORD)).rejects.toBeInstanceOf(
      AuthConfigError
    );
  });

  it("throws AuthConfigError when SESSION_SECRET is missing or shorter than 32 bytes", async () => {
    delete process.env.SESSION_SECRET;
    await expect(createSession()).rejects.toBeInstanceOf(AuthConfigError);

    process.env.SESSION_SECRET = "too-short-secret";
    await expect(createSession()).rejects.toBeInstanceOf(AuthConfigError);
  });

  it("accepts a valid signed HS256 session JWT with expected claims", async () => {
    const token = await signAdminSessionToken();
    const session = await verifySession(token);

    expect(session).not.toBeNull();
    expect(session?.sub).toBe(ADMIN_SUBJECT);
    expect(session?.role).toBe(ADMIN_ROLE);
    expect(typeof session?.iat).toBe("number");
    expect(typeof session?.exp).toBe("number");
  });

  it("rejects an expired session JWT", async () => {
    const key = new TextEncoder().encode(TEST_SECRET);
    const now = Math.floor(Date.now() / 1000);
    const expiredToken = await new SignJWT({ role: ADMIN_ROLE })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(ADMIN_SUBJECT)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(now - 7200)
      .setExpirationTime(now - 3600)
      .sign(key);

    await expect(verifySession(expiredToken)).resolves.toBeNull();
  });

  it("rejects a JWT signed with the wrong secret", async () => {
    const wrongKey = new TextEncoder().encode(
      "a-completely-different-secret-longer-than-32-bytes!"
    );
    const now = Math.floor(Date.now() / 1000);
    const forgedToken = await new SignJWT({ role: ADMIN_ROLE })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(ADMIN_SUBJECT)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(wrongKey);

    await expect(verifySession(forgedToken)).resolves.toBeNull();
  });

  it("rejects a JWT with an invalid role or subject", async () => {
    const key = new TextEncoder().encode(TEST_SECRET);
    const now = Math.floor(Date.now() / 1000);
    const wrongRoleToken = await new SignJWT({ role: "user" })
      .setProtectedHeader({ alg: JWT_ALGORITHM })
      .setSubject(ADMIN_SUBJECT)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);

    await expect(verifySession(wrongRoleToken)).resolves.toBeNull();
  });

  it("sets HttpOnly SameSite=Strict cookie on createSession and clears it on deleteSession", async () => {
    await createSession();
    expect(cookieStoreMock.set).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      expect.any(String),
      expect.objectContaining({
        httpOnly: true,
        sameSite: "strict",
        path: "/",
        maxAge: 86400,
      })
    );

    const prodOptions = getSessionCookieOptions();
    expect(prodOptions.httpOnly).toBe(true);
    expect(prodOptions.sameSite).toBe("strict");

    await deleteSession();
    expect(cookieStoreMock.set).toHaveBeenLastCalledWith(
      SESSION_COOKIE_NAME,
      "",
      expect.objectContaining({
        httpOnly: true,
        sameSite: "strict",
        path: "/",
        maxAge: 0,
      })
    );
  });

  it("enforces requireAdmin for unauthenticated vs authenticated requests", async () => {
    cookieStoreMock.get.mockReturnValueOnce(undefined);
    await expect(requireAdmin()).rejects.toBeInstanceOf(UnauthorizedError);

    const validToken = await signAdminSessionToken();
    cookieStoreMock.get.mockReturnValueOnce({ value: validToken });
    await expect(requireAdmin()).resolves.toEqual({
      sub: ADMIN_SUBJECT,
      role: ADMIN_ROLE,
    });
  });

  it("blocks cross-site CSRF origins while allowing same-origin requests", () => {
    const sameOrigin = new Request("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });
    expect(verifySameOriginRequest(sameOrigin)).toBe(true);

    const crossOrigin = new Request("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    expect(verifySameOriginRequest(crossOrigin)).toBe(false);

    const crossSiteFetch = new Request("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(verifySameOriginRequest(crossSiteFetch)).toBe(false);
  });
});
