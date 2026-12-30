import type { ProtocolRound } from "./types";

/** Needs attention first: the most late steps, then the most due today, then the soonest next step (a round with
 * nothing scheduled last), then the newest round. Used for the Running view — the server pages by date, the screen
 * wants "what should I do first". */
export function roundUrgency(a: ProtocolRound, b: ProtocolRound): number {
  if (a.stepsOverdue !== b.stepsOverdue) return b.stepsOverdue - a.stepsOverdue;
  if (a.stepsDueToday !== b.stepsDueToday) return b.stepsDueToday - a.stepsDueToday;
  if (a.nextDueDate !== b.nextDueDate) {
    if (!a.nextDueDate) return 1;
    if (!b.nextDueDate) return -1;
    return a.nextDueDate < b.nextDueDate ? -1 : 1;
  }
  return a.startDate === b.startDate ? a.roundKey.localeCompare(b.roundKey) : a.startDate < b.startDate ? 1 : -1;
}

/** Does this round need anyone's attention today (a step due or late)? */
export const needsAttention = (round: ProtocolRound): boolean => round.stepsOverdue > 0 || round.stepsDueToday > 0;

/** 0–100 for the progress bar: done out of the steps that are not skipped. A round with no steps reads 0, never NaN. */
export function roundProgressPct(round: Pick<ProtocolRound, "stepsDone" | "stepsTotal">): number {
  return round.stepsTotal > 0 ? Math.min(100, Math.round((round.stepsDone / round.stepsTotal) * 100)) : 0;
}

/** `YYYY-MM-DD` (a farm calendar day) as a local `Date` at noon, so formatting it never slips a day across zones. */
export function farmDay(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

/** The Applied list's one status choice (replaces the old "Late only" + "Finished rounds" switches, which hid each other). */
export type AppliedStatus = "needs" | "upcoming" | "finished" | "all";
export const APPLIED_STATUSES: readonly AppliedStatus[] = ["needs", "upcoming", "finished", "all"];

/** `?status=` -> a status, or `null` for anything else (the page then uses its default). */
export function parseAppliedStatus(value: string | null | undefined): AppliedStatus | null {
  return (APPLIED_STATUSES as readonly string[]).includes(value ?? "") ? (value as AppliedStatus) : null;
}

/** Does a RUNNING round belong under this status? `finished` rounds come from their own query, so they never match here. */
export function roundMatchesStatus(round: ProtocolRound, status: AppliedStatus): boolean {
  if (status === "needs") return needsAttention(round);
  if (status === "upcoming") return !needsAttention(round);
  return status === "all";
}
