import { z } from "zod";

export const FEEDBACK_STATUSES = ["OPEN", "IN_REVIEW", "RESOLVED", "CLOSED"] as const;

const text = z.string().trim().max(2000, "At most 2000 characters");
const schema = z.object({
  status: z.enum(FEEDBACK_STATUSES, "Choose a status"),
  expectedStatus: z.enum(FEEDBACK_STATUSES).optional(),
  reply: text,
  adminNote: text,
});

export type FeedbackRequest =
  | { ok: true; path: string; body: { status: string; expectedStatus?: string; adminNote: string; reply?: string } }
  | { ok: false; errors: Record<string, string> };

/** Shapes `PATCH /admin/feedback/:id`. An empty reply is left out (nothing to tell the reporter);
 * the note is always sent so that clearing it works. */
export function buildFeedbackUpdate(id: string, raw: { status?: unknown; expectedStatus?: unknown; reply?: unknown; adminNote?: unknown }): FeedbackRequest {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) errors[String(issue.path[0] ?? "form")] ??= issue.message;
    return { ok: false, errors };
  }
  const { status, expectedStatus, reply, adminNote } = parsed.data;
  return {
    ok: true,
    path: `/admin/feedback/${encodeURIComponent(id)}`,
    body: { status, adminNote, ...(expectedStatus ? { expectedStatus } : {}), ...(reply ? { reply } : {}) },
  };
}
