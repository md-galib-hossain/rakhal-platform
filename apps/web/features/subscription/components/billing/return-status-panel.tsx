"use client"; // polls the subscription after the bKash return

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { qk } from "@/lib/query/keys";
import { subscriptionApi } from "../../api";
import { USABLE_STATUSES } from "./plan-utils";
import { LogoLoader } from "@rakhal/ui/shared/logo-loader";

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 30_000;

/** A `failed` return is final: an already active plan must not turn it into "Payment confirmed". Any other
 * value is never trusted as success: the subscription itself is polled. */
export function ReturnStatusPanel({ gatewayStatus, onBack }: { gatewayStatus: string; onBack: () => void }) {
  const t = useTranslations("billing");
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<"polling" | "success" | "failed">(
    gatewayStatus === "failed" ? "failed" : "polling",
  );
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (gatewayStatus === "failed") return;
    let cancelled = false;
    const startedAt = Date.now();

    async function poll() {
      while (!cancelled) {
        try {
          const sub = await subscriptionApi.current();
          if (USABLE_STATUSES.has(sub.status)) {
            if (!cancelled) {
              queryClient.setQueryData(qk.subscription.current(), sub);
              void queryClient.invalidateQueries({ queryKey: ["billing"] });
              setOutcome("success");
            }
            return;
          }
        } catch {
          // transient fetch failure: keep polling until the timeout
        }
        if (Date.now() - startedAt >= POLL_TIMEOUT_MS) {
          if (!cancelled) setOutcome("failed");
          return;
        }
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
    }

    void poll();
    return () => {
      cancelled = true;
    };
  }, [gatewayStatus, queryClient]);

  const title =
    outcome === "polling"
      ? t("return.polling")
      : outcome === "success"
        ? t("return.success")
        : t(gatewayStatus === "failed" ? "return.gatewayFailed" : "return.timeout");

  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-4 py-8 text-center">
      {outcome === "polling" ? (
        <LogoLoader className="min-h-0 w-auto" />
      ) : outcome === "success" ? (
        <CheckCircle2 className="size-10 text-success" aria-hidden />
      ) : (
        <XCircle className="size-10 text-destructive" aria-hidden />
      )}
      <div role="status" aria-live="polite" className="flex flex-col gap-1">
        <h3 ref={headingRef} tabIndex={-1} className="scroll-mt-28 text-base font-semibold text-foreground outline-none">
          {title}
        </h3>
        {outcome === "success" ? null : (
          <p className="max-w-prose text-sm text-muted-foreground">
            {t(outcome === "polling" ? "return.pollingDescription" : "return.failedDescription")}
          </p>
        )}
      </div>
      {outcome === "polling" ? null : (
        <Button type="button" onClick={onBack}>
          {t("return.backToSettings")}
        </Button>
      )}
    </div>
  );
}
