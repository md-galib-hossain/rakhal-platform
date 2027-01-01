/** `SupportCategory` (`@prisma/client`, `prisma/schemas/support/*.prisma`) — no `/support/*` list
 * route exposes an enum-values endpoint, so mirrored here as a literal union (RFE-048). */
export const SUPPORT_CATEGORIES = ["BUG", "FEATURE_REQUEST", "QUESTION", "BILLING", "OTHER"] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

/** `POST /feedback` body (multipart) — `category` + `message` form fields, optional `file` screenshot. */
export interface CreateFeedbackInput {
  category: SupportCategory;
  message: string;
  file?: File | null;
}

/** `FeedbackStatus` in `customer-api.json`. */
export type FeedbackStatus = "OPEN" | "IN_REVIEW" | "RESOLVED" | "CLOSED";

/** `POST /feedback` response (`FeedbackSubmittedDto`). */
export interface SubmittedFeedback {
  id: string;
  ticket_code: string;
  status: FeedbackStatus;
  created_at: string;
}

/** One row of `GET /feedback` (`FeedbackTicketDto`). */
export interface FeedbackTicket extends SubmittedFeedback {
  category: SupportCategory;
  message: string;
  resolved_at: string | null;
  updated_at: string;
}

export interface FeedbackUpdate {
  status: FeedbackStatus;
  /** The team's reply; null for a status change alone. */
  message: string | null;
  created_at: string;
}

/** `GET /feedback/:id` (`FeedbackTicketDetailDto`). */
export interface FeedbackTicketDetail extends FeedbackTicket {
  screenshot: { thumb_url: string; full_url: string | null } | null;
  /** Oldest first. "Received" is not listed: it is `created_at`. */
  updates: FeedbackUpdate[];
}
