import type { FeedbackTicketDetail } from "./types";

export interface TimelineStep {
  key: "received" | "inReview" | "resolved" | "closed";
  done: boolean;
  /** When the step happened; null if not reached, or skipped over (resolved without a review step). */
  at: string | null;
}

/** The three steps a reporter sees, derived from the ticket's status and history. */
export function ticketTimeline(
  ticket: Pick<FeedbackTicketDetail, "status" | "created_at" | "resolved_at" | "updates">,
): TimelineStep[] {
  const finished = ticket.status === "RESOLVED" || ticket.status === "CLOSED";
  const reviewed = ticket.updates.find((u) => u.status === "IN_REVIEW");
  return [
    { key: "received", done: true, at: ticket.created_at },
    { key: "inReview", done: ticket.status !== "OPEN", at: ticket.status !== "OPEN" ? (reviewed?.created_at ?? null) : null },
    { key: ticket.status === "CLOSED" ? "closed" : "resolved", done: finished, at: finished ? ticket.resolved_at : null },
  ];
}
