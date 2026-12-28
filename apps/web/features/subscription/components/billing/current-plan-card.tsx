"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Settings2, Sparkles } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { MoneyText } from "@rakhal/ui/shared/money-text";
import { DateText } from "@/components/shared/date-text";
import { SettingsCard } from "@/features/settings/components/settings-ui";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { toast } from "sonner";
import { Can } from "@/lib/auth/permissions";
import { ApiError } from "@/lib/api/errors";
import { useSubscription } from "../../hooks/use-subscription";
import { useCancelScheduledDowngrade, usePlans } from "../../hooks/use-billing";
import type { PublicPlan, SubscriptionSummary } from "../../types";

/** ACTIVE/TRIALING/PAST_DUE still have a usable plan to show; EXPIRED/CANCELLED/NONE do not. */
const USABLE = new Set(["ACTIVE", "TRIALING", "PAST_DUE"]);

const emptySubscribe = () => () => {};

/**
 * The current plan: name, ৳ price and the Manage/Upgrade actions. Price isn't on `GET /subscription`, so it's
 * matched from `GET /plans` by `plan_id`. The mutating actions are Owner-only (`subscription.manage`); a
 * worker/manager sees the card without the buttons.
 */
export function CurrentPlanCard({ onManage, onUpgrade }: { onManage: () => void; onUpgrade: () => void }) {
  const t = useTranslations("billing");
  const { data: sub, isLoading, isError } = useSubscription();
  const { data: plans } = usePlans();
  // The shell may already hold the subscription when this hydrates, while the server rendered without it.
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  return (
    <SettingsCard title={t("currentPlan.title")}>
      <div className="px-4 py-4 sm:px-5">
        {!mounted || isLoading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-4 w-28" />
          </div>
        ) : isError || !sub ? (
          <p className="text-sm text-muted-foreground">{t("currentPlan.error")}</p>
        ) : (
          <PlanBanner sub={sub} plans={plans} onManage={onManage} onUpgrade={onUpgrade} />
        )}
      </div>
    </SettingsCard>
  );
}

function PlanBanner({
  sub,
  plans,
  onManage,
  onUpgrade,
}: {
  sub: SubscriptionSummary;
  plans: PublicPlan[] | undefined;
  onManage: () => void;
  onUpgrade: () => void;
}) {
  const t = useTranslations("billing");
  const active = USABLE.has(sub.status) && !!sub.plan_id;
  const plan = plans?.find((p) => p.id === sub.plan_id);
  const cancelDowngrade = useCancelScheduledDowngrade();

  async function onCancelPending() {
    try {
      await cancelDowngrade.mutateAsync();
      toast.success(t("currentPlan.pendingCancelled"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("planPicker.error"));
    }
  }

  return (
    <div className="flex flex-col gap-4 @lg:flex-row @lg:items-center @lg:justify-between">
      <div className="flex flex-col gap-1">
        {active ? (
          <>
            <p className="text-xl font-semibold text-foreground">{sub.plan_name}</p>
            {plan ? (
              <p className="text-sm text-muted-foreground">
                <MoneyText amount={plan.monthly_price} className="text-lg font-semibold text-foreground" />{" "}
                {t("currentPlan.perMonth")}
              </p>
            ) : null}
            {sub.expires_at ? (
              <p className="text-xs text-muted-foreground">
                {t("currentPlan.validUntil")} <DateText date={sub.expires_at} />
              </p>
            ) : null}
            {sub.pending_plan_name && sub.pending_effective_at ? (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>
                  {t("currentPlan.pendingSwitch", { plan: sub.pending_plan_name })}{" "}
                  <DateText date={sub.pending_effective_at} />
                </span>
                <Can I="subscription.manage">
                  <button
                    type="button"
                    onClick={() => void onCancelPending()}
                    disabled={cancelDowngrade.isPending}
                    className="underline underline-offset-2 hover:text-foreground disabled:opacity-50"
                  >
                    {t("currentPlan.cancelPending")}
                  </button>
                </Can>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <p className="text-xl font-semibold text-foreground">{t("currentPlan.none")}</p>
            <p className="text-sm text-muted-foreground">{t("currentPlan.noneDescription")}</p>
          </>
        )}
      </div>

      <Can I="subscription.manage">
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {active ? (
            <Button variant="outline" size="sm" onClick={onManage}>
              <Settings2 className="size-4" aria-hidden />
              {t("currentPlan.manage")}
            </Button>
          ) : null}
          <Button size="sm" onClick={onUpgrade}>
            <Sparkles className="size-4" aria-hidden />
            {active ? t("currentPlan.upgrade") : t("currentPlan.choosePlan")}
          </Button>
        </div>
      </Can>
    </div>
  );
}
