import { describe, expect, it } from "vitest";
import { buildFeedbackUpdate } from "./feedback-request";

describe("buildFeedbackUpdate", () => {
  it("leaves an empty reply out and keeps an empty note", () => {
    expect(buildFeedbackUpdate("t1", { status: "IN_REVIEW", reply: "  ", adminNote: "" })).toEqual({
      ok: true,
      path: "/admin/feedback/t1",
      body: { status: "IN_REVIEW", adminNote: "" },
    });
  });

  it("sends a trimmed reply", () => {
    const res = buildFeedbackUpdate("t1", { status: "RESOLVED", reply: " Fixed now. ", adminNote: "x" });
    expect(res.ok && res.body.reply).toBe("Fixed now.");
  });

  it("rejects an unknown status and an over-long reply", () => {
    const res = buildFeedbackUpdate("t1", { status: "DONE", reply: "a".repeat(2001), adminNote: "" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(Object.keys(res.errors).sort()).toEqual(["reply", "status"]);
  });
});
