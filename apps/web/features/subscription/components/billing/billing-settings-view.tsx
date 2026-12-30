"use client"; // owns the inline plan -> checkout flow

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { Can } from "@/lib/auth/permissions";
import { useMounted } from "@/lib/hooks/use-mounted";
import { cn } from "@/lib/utils";
import { SettingsSection } from "@/features/settings/components/settings-ui";
import type { BillingPeriod } from "../../types";
import { CurrentPlanStatus } from "./current-plan-status";
import { InvoiceHistoryTable } from "./invoice-history-table";
import { PaymentMethodCard } from "./payment-method-card";
import { PlanGrid } from "./plan-grid";
import { ReturnStatusPanel } from "./return-status-panel";

/** Checkout carries the heaviest deps (react-hook-form + zod), so it never lands in the route's initial JS. */
const CheckoutPanel = dynamic(() => import("./checkout-panel").then((m) => m.CheckoutPanel), {
  ssr: false,
  loading: () => <Skeleton className="h-72 w-full rounded-xl" />,
});

/**
 * Settings › Billing & Subscription. Everything happens on the page: the plan cards are replaced by the checkout
 * panel once a plan is picked, and the bKash return (`?status=`) shows a status panel in the same place.
 */
export function BillingSettingsView() {
  const t = useTranslations("billing");
  const router = useRouter();
  const gatewayStatus = useSearchParams().get("status");
  const mounted = useMounted();
  const [period, setPeriod] = useState<BillingPeriod>("MONTHLY");
  const [planId, setPlanId] = useState<string | null>(null);
  // The plan whose button gets focus back after leaving the checkout panel.
  const [returnFocusId, setReturnFocusId] = useState<string | null>(null);
  const returned = mounted && !!gatewayStatus;

  function closeCheckout() {
    setReturnFocusId(planId);
    setPlanId(null);
  }

  const grid = (
    <PlanGrid
      period={period}
      focusPlanId={returnFocusId}
      onChoose={(id) => {
        setReturnFocusId(null);
        setPlanId(id);
      }}
    />
  );

  return (
    <SettingsSection
      title={t("header.title")}
      description={t("header.description")}
      action={planId || returned ? undefined : <PeriodSwitch period={period} onChange={setPeriod} />}
    >
      <CurrentPlanStatus />

      {returned ? (
        // Only the Owner starts a payment, so only the Owner gets a payment result.
        <Can I="subscription.manage" fallback={grid}>
          <ReturnStatusPanel
            gatewayStatus={gatewayStatus}
            onBack={() => router.replace("/settings?tab=billing")}
          />
        </Can>
      ) : planId ? (
        <Can I="subscription.manage">
          <CheckoutPanel key={planId} planId={planId} period={period} onClose={closeCheckout} />
        </Can>
      ) : (
        grid
      )}

      <Can I="subscription.read">
        <InvoiceHistoryTable />
      </Can>

      <PaymentMethodCard />
    </SettingsSection>
  );
}

function PeriodSwitch({ period, onChange }: { period: BillingPeriod; onChange: (next: BillingPeriod) => void }) {
  const t = useTranslations("billing.planPicker");
  return (
    <div role="group" aria-label={t("periodLabel")} className="flex gap-1 rounded-lg border border-border bg-muted p-1">
      {(["MONTHLY", "YEARLY"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={period === value}
          onClick={() => onChange(value)}
          className={cn(
            "min-h-9 rounded-md border px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
            period === value
              ? "border-border bg-card font-semibold text-foreground"
              : "border-transparent font-medium text-muted-foreground hover:text-foreground",
          )}
        >
          {t(value === "MONTHLY" ? "monthly" : "yearly")}
        </button>
      ))}
    </div>
  );
}
