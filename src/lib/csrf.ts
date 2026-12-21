/**
 * Validates same-origin guarantees for state-changing requests to defend
 * cookie-authenticated endpoints against CSRF attacks (in addition to
 * SameSite=Strict cookies).
 */
export function verifySameOriginRequest(request: Request): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite.toLowerCase() === "cross-site") {
    return false;
  }

  const originHeader = request.headers.get("origin");
  const refererHeader = request.headers.get("referer");

  let requestOrigin: string | null = null;
  if (originHeader) {
    try {
      requestOrigin = new URL(originHeader).origin;
    } catch {
      return false;
    }
  } else if (refererHeader) {
    try {
      requestOrigin = new URL(refererHeader).origin;
    } catch {
      return false;
    }
  } else {
    // Non-browser clients (e.g., curl or server-side checks) omit Origin/Referer.
    // Browsers always attach Origin/Sec-Fetch-Site on cross-origin POST requests.
    return true;
  }

  const expectedOrigins = new Set<string>();
  try {
    expectedOrigins.add(new URL(request.url).origin);
  } catch {
    return false;
  }

  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) {
    const cleanHost = host.split(",")[0]?.trim();
    if (cleanHost) {
      const protoHeader = request.headers.get("x-forwarded-proto");
      const proto = protoHeader
        ? protoHeader.split(",")[0]?.trim()
        : new URL(request.url).protocol.replace(":", "");
      if (proto === "http" || proto === "https") {
        expectedOrigins.add(`${proto}://${cleanHost}`);
      }
    }
  }

  return expectedOrigins.has(requestOrigin);
}
