import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, NetworkError } from "@/lib/api/errors";
import { rejectCrossSite } from "@/lib/auth/same-origin";
import { loginWithBackend } from "@/lib/auth/session";

const bodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  farmId: z.string().optional(),
});

/** POST body: {email, password, farmId?}. See lib/auth/session.ts for the bootstrap-farm flow. */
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
    const result = await loginWithBackend(parsed.data.email, parsed.data.password, parsed.data.farmId);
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
