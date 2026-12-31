"use client";

import { apiFetch, apiFetchPage, apiUpload } from "@/lib/api/client";
import type { CreateFeedbackInput, FeedbackTicket, FeedbackTicketDetail, SubmittedFeedback } from "./types";

/** `/feedback` — real backend route (`feedback.controller.ts`), any authenticated farm member,
 * no extra permission gate. Reads return only the caller's own tickets on the active farm. */
export const supportApi = {
  /** Multipart: `category` + `message` fields, optional `file` screenshot. */
  submitFeedback(input: CreateFeedbackInput): Promise<SubmittedFeedback> {
    return apiUpload<SubmittedFeedback>("/feedback", input.file ?? undefined, "file", {
      category: input.category,
      message: input.message,
    });
  },
  listTickets(cursor: string | undefined, limit: number) {
    return apiFetchPage<FeedbackTicket>("/feedback", { searchParams: { cursor, limit } });
  },
  getTicket(id: string) {
    return apiFetch<FeedbackTicketDetail>(`/feedback/${encodeURIComponent(id)}`);
  },
};
