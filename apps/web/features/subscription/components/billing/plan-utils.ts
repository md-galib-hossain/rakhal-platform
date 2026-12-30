import type { useTranslations } from "next-intl";
import type { BillingPeriod, PublicPlan, SubscriptionSummary } from "../../types";

/** ACTIVE/TRIALING/PAST_DUE still have a usable plan; EXPIRED/CANCELLED/NONE do not. */
export const USABLE_STATUSES = new Set(["ACTIVE", "TRIALING", "PAST_DUE"]);

/** The plan the farm is on now. A lapsed subscription has none: there is nothing to downgrade from. */
export function activePlanId(sub: SubscriptionSummary | undefined): string | null {
  return sub && USABLE_STATUSES.has(sub.status) ? sub.plan_id : null;
}

export function priceFor(plan: PublicPlan, period: BillingPeriod): number {
  if (period === "YEARLY") return plan.yearly_price ?? plan.monthly_price * 12;
  return plan.monthly_price;
}

/** Real bullets only: limits and feature count straight from `GET /plans`. */
export function planBullets(plan: PublicPlan, t: ReturnType<typeof useTranslations>): string[] {
  const cattle =
    plan.limits.max_cattle === null ? t("planPicker.unlimitedCattle") : t("planPicker.maxCattle", { n: plan.limits.max_cattle });
  const members =
    plan.limits.max_farm_members === null
      ? t("planPicker.unlimitedMembers")
      : t("planPicker.maxMembers", { n: plan.limits.max_farm_members });
  return [cattle, members, t("planPicker.featureCount", { n: plan.features.length })];
}

/** The one dark card: the tier above the current plan, the top tier once on it, the middle plan when there is none. */
export function highlightedPlanId(sorted: PublicPlan[], currentId: string | null): string | null {
  const current = sorted.find((p) => p.id === currentId);
  if (!current) return sorted[Math.floor((sorted.length - 1) / 2)]?.id ?? null;
  return sorted.find((p) => p.monthly_price > current.monthly_price)?.id ?? current.id;
}
