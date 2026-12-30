import { daysFromToday } from "./task-grouping";
import type { SafetyWithdrawalListItem } from "./types";

/** Pure helpers for the reshaped Sick Bay (RFE-134, EPIC_HEALTH_CENTER D11). No React. */

type WithholdingLike = Pick<SafetyWithdrawalListItem, "healthCaseId" | "cattleId" | "milkDaysRemaining" | "meatDaysRemaining">;

export type CaseHold = { milk: number | null; meat: number | null };

/** Days left per case, milk and meat apart (the longest of each) — the Sick animals "Milk hold" cell. */
export function holdByCase(items: WithholdingLike[]): Map<string, CaseHold> {
  const longest = (a: number | null, b: number | null) => (b === null ? a : Math.max(a ?? 0, b, 0));
  const byCase = new Map<string, CaseHold>();
  for (const item of items) {
    const previous = byCase.get(item.healthCaseId) ?? { milk: null, meat: null };
    const next = { milk: longest(previous.milk, item.milkDaysRemaining), meat: longest(previous.meat, item.meatDaysRemaining) };
    if (next.milk !== null || next.meat !== null) byCase.set(item.healthCaseId, next);
  }
  return byCase;
}

/** Which day of the illness it is; the report day is day 1. */
export function dayOfIllness(startDate: string, now: Date = new Date()): number {
  return Math.max(1, -daysFromToday(startDate, now) + 1);
}

export type NextStepTone = "overdue" | "today" | "upcoming";

/** How a case's next step relates to today, so the Sick Bay cell can word it ("2 days overdue") and colour it. */
export function nextStepStatus(dueDateTime: string, now: Date = new Date()): { days: number; tone: NextStepTone } {
  const days = daysFromToday(dueDateTime, now);
  return { days, tone: days < 0 ? "overdue" : days === 0 ? "today" : "upcoming" };
}
