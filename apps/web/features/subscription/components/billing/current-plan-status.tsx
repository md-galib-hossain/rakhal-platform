"use client"; // live subscription state + cancel action

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { MoneyText } from "@rakhal/ui/shared/money-text";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { DateText } from "@/components/shared/date-text";
import { Can } from "@/lib/auth/permissions";
import { ApiError } from "@/lib/api/errors";
import { useMounted } from "@/lib/hooks/use-mounted";
import { useSubscription } from "../../hooks/use-subscription";
import { useCancelScheduledDowngrade, usePlans } from "../../hooks/use-billing";
import { activePlanId } from "./plan-utils";

/**
 * One compact strip: the current plan, how long it is valid and any scheduled switch. Price isn't on
 * `GET /subscription`, so it's matched from `GET /plans` by `plan_id`.
 */
export function CurrentPlanStatus() {
  const t = useTranslations("billing");
  const { data: sub, isLoading, isError } = useSubscription();
  const { data: plans } = usePlans();
  const cancelDowngrade = useCancelScheduledDowngrade();
  // The shell may already hold the subscription when this hydrates, while the server rendered without it.
  const mounted = useMounted();

  async function onCancelPending() {
    try {
      await cancelDowngrade.mutateAsync();
      toast.success(t("currentPlan.pendingCancelled"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("planPicker.error"));
    }
  }

  if (!mounted || isLoading) return <Skeleton className="h-16 w-full rounded-xl" />;

  const planId = activePlanId(sub);
  const plan = plans?.find((p) => p.id === planId);

  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted px-4 py-3 text-sm sm:px-5">
      {isError || !sub ? (
        <p role="alert" className="text-muted-foreground">{t("currentPlan.error")}</p>
      ) : planId ? (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2 text-foreground">
            <span className="text-muted-foreground">{t("currentPlan.title")}:</span>
            <span className="font-semibold">{sub.plan_name}</span>
            {plan ? (
              <span className="text-muted-foreground">
                <MoneyText amount={plan.monthly_price} /> {t("currentPlan.perMonth")}
              </span>
            ) : null}
          </p>
          {sub.expires_at ? (
            <p className="text-muted-foreground">
              {t("currentPlan.validUntil")} <DateText date={sub.expires_at} />
            </p>
          ) : null}
          {sub.pending_plan_name && sub.pending_effective_at ? (
            <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
              <span>
                {t("currentPlan.pendingSwitch", { plan: sub.pending_plan_name })}{" "}
                <DateText date={sub.pending_effective_at} />
              </span>
              <Can I="subscription.manage">
                <button
                  type="button"
                  onClick={() => void onCancelPending()}
                  disabled={cancelDowngrade.isPending}
                  className="rounded-sm font-medium text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:min-h-11"
                >
                  {t("currentPlan.cancelPending")}
                </button>
              </Can>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <p className="font-semibold text-foreground">{t("currentPlan.none")}</p>
          <p className="text-muted-foreground">{t("currentPlan.noneDescription")}</p>
        </>
      )}
    </div>
  );
}
