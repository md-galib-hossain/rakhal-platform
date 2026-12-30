import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, NetworkError } from "@/lib/api/errors";
import { rejectCrossSite } from "@/lib/auth/same-origin";
import { loginWithGoogle } from "@/lib/auth/session";

const bodySchema = z.object({
  idToken: z.string().min(1).max(4096),
  farmId: z.string().optional(),
});

/** POST body: {idToken, farmId?}. Mirrors /api/auth/login, with a Google ID token for the password. */
export async function POST(req: NextRequest) {
  const rejected = rejectCrossSite(req);
  if (rejected) return rejected;

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, message: "Invalid request body.", code: "VALIDATION_ERROR", requestId: "", timestamp: new Date().toISOString() },
      { status: 400 },
    );
  }

  try {
    const result = await loginWithGoogle(parsed.data.idToken, parsed.data.farmId);
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json(
        { success: false, message: err.message, code: err.code, requestId: err.requestId ?? "", timestamp: new Date().toISOString() },
        { status: err.status },
      );
    }
    if (err instanceof NetworkError) {
      return NextResponse.json(
        { success: false, message: "Could not reach the backend.", code: "NETWORK_ERROR", requestId: "", timestamp: new Date().toISOString() },
        { status: 503 },
      );
    }
    throw err;
  }
}
