import { describe, expect, it } from "vitest";
import { ticketTimeline } from "./timeline";

const base = { created_at: "2026-12-01T00:00:00Z", resolved_at: null, updates: [] };

describe("ticketTimeline", () => {
  it("marks only Received on a new ticket", () => {
    expect(ticketTimeline({ ...base, status: "OPEN" }).map((s) => s.done)).toEqual([true, false, false]);
  });

  it("dates the review step from the first IN_REVIEW update", () => {
    const steps = ticketTimeline({
      ...base,
      status: "IN_REVIEW",
      updates: [{ status: "IN_REVIEW", message: null, created_at: "2026-12-02T00:00:00Z" }],
    });
    expect(steps[1]).toEqual({ key: "inReview", done: true, at: "2026-12-02T00:00:00Z" });
    expect(steps[2]!.done).toBe(false);
  });

  it("treats a ticket resolved directly as reviewed, without inventing a date", () => {
    const steps = ticketTimeline({ ...base, status: "RESOLVED", resolved_at: "2026-12-03T00:00:00Z" });
    expect(steps[1]).toEqual({ key: "inReview", done: true, at: null });
    expect(steps[2]).toEqual({ key: "resolved", done: true, at: "2026-12-03T00:00:00Z" });
  });

  it("names the last step Closed for a closed ticket", () => {
    expect(ticketTimeline({ ...base, status: "CLOSED" })[2]!.key).toBe("closed");
  });
});
