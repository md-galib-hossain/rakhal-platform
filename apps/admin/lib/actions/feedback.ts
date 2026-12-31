"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { AdminApiError, callAdminApi } from "@/lib/api/admin-api";
import { ACCESS_COOKIE } from "@/lib/auth/cookie-names";
import { buildFeedbackUpdate } from "./feedback-request";
import { describeSupportError } from "./support-request";
import type { ActionState } from "./support-state";

/** Triage one ticket; the backend re-validates and checks `feedback.manage`. */
export async function updateFeedbackAction(id: string, _previous: ActionState, formData: FormData): Promise<ActionState> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return { ok: false, message: "Your session has expired. Sign in again." };

  const request = buildFeedbackUpdate(id, {
    status: formData.get("status"),
    expectedStatus: formData.get("expectedStatus") ?? undefined,
    reply: formData.get("reply") ?? "",
    adminNote: formData.get("adminNote") ?? "",
  });
  if (!request.ok) return { ok: false, message: null, errors: request.errors };

  try {
    await callAdminApi(request.path, { method: "PATCH", token, body: request.body });
  } catch (err) {
    const status = err instanceof AdminApiError ? err.status : 500;
    if (status === 409) return { ok: false, message: "This ticket changed since you opened it. Reload the page and try again." };
    // The shared 400 text talks about reasons and confirmations, which this form has neither of.
    return { ok: false, message: status === 400 ? "The request was not accepted. Nothing was changed." : describeSupportError(status) };
  }

  revalidatePath("/feedback");
  revalidatePath("/audit");
  return { ok: true, message: request.body.reply ? "Saved. Your reply was sent to the user." : "Saved." };
}
