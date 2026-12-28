"use client"; // plan cards, fed by GET /plans

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { CircleCheck } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { MoneyText } from "@rakhal/ui/shared/money-text";
import { Can } from "@/lib/auth/permissions";
import { useMounted } from "@/lib/hooks/use-mounted";
import { cn } from "@/lib/utils";
import { usePlans } from "../../hooks/use-billing";
import { useSubscription } from "../../hooks/use-subscription";
import type { BillingPeriod } from "../../types";
import { activePlanId, highlightedPlanId, planBullets, priceFor } from "./plan-utils";

const GRID = "grid grid-cols-[repeat(auto-fit,minmax(min(13rem,100%),1fr))] gap-4";

export function PlanGrid({
  period,
  focusPlanId,
  onChoose,
}: {
  period: BillingPeriod;
  focusPlanId: string | null;
  onChoose: (planId: string) => void;
}) {
  const t = useTranslations("billing");
  const plansQuery = usePlans();
  const { data: sub } = useSubscription();
  const mounted = useMounted();
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    // Coming back from checkout: focus returns to the button that opened it.
    if (focusPlanId) listRef.current?.querySelector<HTMLButtonElement>(`[data-plan="${focusPlanId}"]:enabled`)?.focus();
    // Only on mount: a later prop change must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!mounted || plansQuery.isLoading) {
    return (
      <div className={GRID} aria-busy="true">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-72 rounded-xl" />
        ))}
      </div>
    );
  }
  if (plansQuery.isError) {
    return <ErrorState description={t("planPicker.error")} onRetry={() => void plansQuery.refetch()} />;
  }

  const plans = [...(plansQuery.data ?? [])].sort((a, b) => a.monthly_price - b.monthly_price);
  if (plans.length === 0) return <EmptyState title={t("planPicker.empty")} />;

  const currentId = activePlanId(sub);
  const current = plans.find((p) => p.id === currentId);
  // Without the subscription we cannot tell which plan is current, so nothing is highlighted or offered.
  const highlightId = sub ? highlightedPlanId(plans, currentId) : null;
  const hasDescriptions = plans.some((p) => p.description);

  return (
    <ul ref={listRef} className={GRID}>
      {plans.map((plan) => {
        const isCurrent = plan.id === currentId;
        const inverted = plan.id === highlightId;
        const muted = inverted ? "text-sidebar-foreground/75" : "text-muted-foreground";
        const upgrade = !!current && plan.monthly_price > current.monthly_price;
        const badge = isCurrent ? t("planPicker.currentBadge") : inverted ? t("planPicker.recommendedBadge") : null;
        // TRIALING and PAST_DUE still have to pay for the plan they are on.
        const payCurrent = isCurrent && sub?.status !== "ACTIVE";
        return (
          <li
            key={plan.id}
            aria-label={plan.name}
            className={cn(
              "flex min-w-0 flex-col gap-4 rounded-xl border p-5",
              inverted ? "border-sidebar bg-sidebar text-sidebar-foreground" : "border-border bg-card text-foreground",
              isCurrent && "border-primary",
            )}
          >
            <div className="flex min-h-6 items-center justify-between gap-2">
              <h3 className="text-base font-semibold">{plan.name}</h3>
              {badge ? (
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    inverted ? "bg-sidebar-foreground/15" : "bg-success-tint text-primary-text",
                  )}
                >
                  {badge}
                </span>
              ) : null}
            </div>

            <div className="flex flex-col gap-1">
              <p className="flex flex-wrap items-baseline gap-x-1">
                <MoneyText amount={priceFor(plan, period)} className="text-3xl font-bold tabular-nums" />
                <span className={cn("text-sm", muted)}>
                  {t(period === "MONTHLY" ? "planPicker.perMonth" : "planPicker.perYear")}
                </span>
              </p>
              {hasDescriptions ? (
                <p className={cn("line-clamp-2 min-h-8 text-xs", muted)}>{plan.description}</p>
              ) : null}
            </div>

            <Can I="subscription.manage">
              {sub ? (
                <div className="flex flex-col gap-1">
                  <Button
                    data-plan={plan.id}
                    type="button"
                    variant={inverted || upgrade || payCurrent ? "primary" : "outline"}
                    disabled={isCurrent && !payCurrent}
                    onClick={() => onChoose(plan.id)}
                    className={cn(
                      "h-auto min-h-11 w-full whitespace-normal py-2 transition-[background-color,transform] duration-150 motion-safe:active:scale-[0.98]",
                      inverted && "bg-sidebar-foreground text-sidebar hover:bg-sidebar-foreground/90",
                      isCurrent && !payCurrent && "border-border bg-muted text-muted-foreground disabled:opacity-100",
                      inverted && isCurrent && !payCurrent && "border-transparent bg-sidebar-foreground/15 text-sidebar-foreground",
                    )}
                  >
                    {isCurrent
                      ? payCurrent
                        ? t("planPicker.renew")
                        : t("planPicker.currentButton")
                      : t(current ? (upgrade ? "planPicker.upgradeTo" : "planPicker.switchTo") : "planPicker.choose", {
                          plan: plan.name,
                        })}
                  </Button>
                  {/* An active paid plan can still be paid ahead, or moved between monthly and yearly. */}
                  {isCurrent && !payCurrent && plan.monthly_price > 0 ? (
                    <button
                      data-plan={plan.id}
                      type="button"
                      onClick={() => onChoose(plan.id)}
                      className={cn(
                        "self-center rounded-sm text-xs font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                        muted,
                        inverted ? "hover:text-sidebar-foreground" : "hover:text-foreground",
                      )}
                    >
                      {t("planPicker.renewEarly")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </Can>

            <ul className="flex flex-col gap-2 text-sm">
              {planBullets(plan, t).map((bullet) => (
                <li key={bullet} className="flex items-start gap-2">
                  <CircleCheck className={cn("mt-0.5 size-4 shrink-0", inverted ? "" : "text-success")} aria-hidden />
                  <span className="min-w-0">{bullet}</span>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}
