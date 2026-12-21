import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE_NAME = "leaddesk_session";
export const SESSION_MAX_AGE_SECONDS = 86400; // 24 hours
export const JWT_ALGORITHM = "HS256";
export const JWT_ISSUER = "leaddesk";
export const JWT_AUDIENCE = "leaddesk-admin";
export const ADMIN_SUBJECT = "admin";
export const ADMIN_ROLE = "admin";
const MIN_SESSION_SECRET_BYTES = 32;

export interface AdminSession {
  sub: typeof ADMIN_SUBJECT;
  role: typeof ADMIN_ROLE;
  iat: number;
  exp: number;
}

export class AuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigError";
  }
}

export function getSessionSecretKey(): Uint8Array {
  const rawSecret = process.env.SESSION_SECRET;
  if (typeof rawSecret !== "string") {
    throw new AuthConfigError("SESSION_SECRET environment variable is missing.");
  }

  const secret = rawSecret.trim();
  const encoded = new TextEncoder().encode(secret);

  if (encoded.byteLength < MIN_SESSION_SECRET_BYTES) {
    throw new AuthConfigError(
      `SESSION_SECRET must be at least ${MIN_SESSION_SECRET_BYTES} bytes.`
    );
  }

  return encoded;
}

export function getSessionCookieOptions(maxAge = SESSION_MAX_AGE_SECONDS) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge,
  };
}

/**
 * Signs a minimal HS256 JWT containing only admin subject, role, iat, and exp.
 */
export async function signAdminSessionToken(): Promise<string> {
  const secretKey = getSessionSecretKey();
  const nowSeconds = Math.floor(Date.now() / 1000);

  return new SignJWT({ role: ADMIN_ROLE })
    .setProtectedHeader({ alg: JWT_ALGORITHM })
    .setSubject(ADMIN_SUBJECT)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt(nowSeconds)
    .setExpirationTime(nowSeconds + SESSION_MAX_AGE_SECONDS)
    .sign(secretKey);
}

/**
 * Verifies a session JWT strictly checking algorithm, signature, issuer,
 * audience, expiration, subject, and role. Returns null for any invalid token.
 */
export async function verifySession(
  token: string | undefined | null
): Promise<AdminSession | null> {
  if (!token || typeof token !== "string") {
    return null;
  }

  let secretKey: Uint8Array;
  try {
    secretKey = getSessionSecretKey();
  } catch {
    return null;
  }

  try {
    const { payload } = await jwtVerify(token, secretKey, {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (payload.sub !== ADMIN_SUBJECT || payload.role !== ADMIN_ROLE) {
      return null;
    }

    if (typeof payload.iat !== "number" || typeof payload.exp !== "number") {
      return null;
    }

    return {
      sub: ADMIN_SUBJECT,
      role: ADMIN_ROLE,
      iat: payload.iat,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}
