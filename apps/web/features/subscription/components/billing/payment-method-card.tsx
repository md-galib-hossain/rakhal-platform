"use client"; // shared by the settings billing view

import { useTranslations } from "next-intl";
import { Smartphone } from "lucide-react";

/**
 * Rakhal's only gateway is **bKash**, tokenized per checkout: nothing is stored on file
 * (`GET /settings/billing` returns `payment_method: null`), so there is nothing to "update".
 */
export function PaymentMethodCard() {
  const t = useTranslations("billing");
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 sm:px-5">
      <Smartphone className="size-5 shrink-0 text-primary" aria-hidden />
      <div className="flex min-w-0 flex-col">
        <p className="text-sm font-semibold text-foreground">
          {t("paymentMethod.title")}: {t("paymentMethod.bkash")}
        </p>
        <p className="text-xs text-muted-foreground">{t("paymentMethod.description")}</p>
      </div>
    </div>
  );
}
