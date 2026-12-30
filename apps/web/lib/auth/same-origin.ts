import { NextRequest, NextResponse } from "next/server";

/**
 * Sign-in routes set the session cookie, so another site must not be able to call them (login CSRF).
 * JSON only (a cross-site form cannot send it without a preflight) and same origin. Returns the
 * rejection, or `null` when the request is fine.
 */
export function rejectCrossSite(req: NextRequest): NextResponse | null {
  if (isJson(req) && isSameOrigin(req)) return null;
  return NextResponse.json(
    { success: false, message: "Request rejected.", code: "FORBIDDEN", requestId: "", timestamp: new Date().toISOString() },
    { status: 403 },
  );
}

function isJson(req: NextRequest) {
  return req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
}

function isSameOrigin(req: NextRequest) {
  // Set by the browser, not by page script, and unaffected by what a proxy does to Host.
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite === "same-origin";

  // Older browsers, and plain http on a LAN address: compare Origin with the host the browser used.
  // Not `req.nextUrl`, which is the internal address behind a proxy.
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
