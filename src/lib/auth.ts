import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import {
  ADMIN_ROLE,
  ADMIN_SUBJECT,
  AuthConfigError,
  SESSION_COOKIE_NAME,
  getSessionCookieOptions,
  getSessionSecretKey,
  signAdminSessionToken,
  verifySession,
  type AdminSession,
} from "@/lib/session-token";

const BCRYPT_HASH_PREFIX_REGEX = /^\$2[aby]\$\d{2}\$/;
const BCRYPT_SALT_ROUNDS = 12;

export {
  ADMIN_ROLE,
  ADMIN_SUBJECT,
  AuthConfigError,
  SESSION_COOKIE_NAME,
  getSessionCookieOptions,
  verifySession,
  type AdminSession,
};

export class UnauthorizedError extends Error {
  constructor(message = "Authentication required.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export interface AdminIdentity {
  sub: typeof ADMIN_SUBJECT;
  role: typeof ADMIN_ROLE;
}

// Caches the derived bcrypt hash keyed only by a SHA-256 fingerprint of the
// configured ADMIN_PASSWORD so plaintext credentials are never cached in memory
// while avoiding redundant bcrypt hashing on every login attempt.
let cachedPasswordDigest: string | null = null;
let cachedPasswordHash: string | null = null;

function getConfiguredAdminPassword(): string {
  const raw = process.env.ADMIN_PASSWORD;
  if (typeof raw !== "string" || raw.length === 0) {
    throw new AuthConfigError("ADMIN_PASSWORD environment variable is missing.");
  }
  return raw;
}

async function getAdminPasswordHash(): Promise<string> {
  const configured = getConfiguredAdminPassword();

  if (BCRYPT_HASH_PREFIX_REGEX.test(configured)) {
    return configured;
  }

  const digest = createHash("sha256").update(configured).digest("hex");
  if (cachedPasswordDigest === digest && cachedPasswordHash) {
    return cachedPasswordHash;
  }

  const derivedHash = await bcrypt.hash(configured, BCRYPT_SALT_ROUNDS);
  cachedPasswordDigest = digest;
  cachedPasswordHash = derivedHash;
  return derivedHash;
}

/**
 * Verifies a candidate admin password against ADMIN_PASSWORD using bcryptjs.
 * Supports either a plaintext ADMIN_PASSWORD or a pre-hashed bcrypt value.
 * Throws AuthConfigError if ADMIN_PASSWORD is missing.
 */
export async function verifyAdminPassword(password: string): Promise<boolean> {
  const passwordHash = await getAdminPasswordHash();

  if (typeof password !== "string" || password.length === 0) {
    return false;
  }

  return bcrypt.compare(password, passwordHash);
}

/**
 * Creates a signed admin session JWT and writes it to the HttpOnly cookie.
 * Validates SESSION_SECRET before issuing the token.
 */
export async function createSession(): Promise<string> {
  // Ensure secret is valid before attempting cookie operations.
  getSessionSecretKey();
  const token = await signAdminSessionToken();
  const cookieStore = await cookies();
  const options = getSessionCookieOptions();

  cookieStore.set(options.name, token, {
    httpOnly: options.httpOnly,
    secure: options.secure,
    sameSite: options.sameSite,
    path: options.path,
    maxAge: options.maxAge,
  });

  return token;
}

/**
 * Reads and verifies the current request's session cookie.
 * Returns null if missing, expired, malformed, or invalid.
 */
export async function getSession(): Promise<AdminSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySession(token);
}

/**
 * Clears the session cookie using matching security attributes.
 */
export async function deleteSession(): Promise<void> {
  const cookieStore = await cookies();
  const options = getSessionCookieOptions(0);

  cookieStore.set(options.name, "", {
    httpOnly: options.httpOnly,
    secure: options.secure,
    sameSite: options.sameSite,
    path: options.path,
    maxAge: options.maxAge,
  });
}

/**
 * Server-side authorization guard for protected routes and Server Components.
 * Throws UnauthorizedError when no valid admin session cookie is present.
 */
export async function requireAdmin(): Promise<AdminIdentity> {
  const session = await getSession();
  if (!session || session.role !== ADMIN_ROLE || session.sub !== ADMIN_SUBJECT) {
    throw new UnauthorizedError();
  }

  return {
    sub: session.sub,
    role: session.role,
  };
}

/**
 * Standard non-cacheable headers for authentication API responses.
 */
export const AUTH_RESPONSE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
};

/**
 * Resets cached password hash state (intended for unit tests).
 */
export function resetAuthCache(): void {
  cachedPasswordDigest = null;
  cachedPasswordHash = null;
}
