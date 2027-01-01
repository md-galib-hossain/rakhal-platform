"use client"; // click handlers

import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { HealthSummary } from "../types";

function Card({ label, value, detail, warn, onClick }: { label: string; value: string; detail?: string; warn?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-14 min-w-0 flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition-colors hover:bg-muted",
        warn ? "border-warning bg-warning-tint" : "border-border",
      )}
    >
      <span className="flex flex-wrap items-center gap-1.5">
        {warn ? <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden /> : null}
        <span className="text-xl font-bold text-foreground">{value}</span>
        {detail ? <span className="text-xs text-muted-foreground">{detail}</span> : null}
      </span>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
    </button>
  );
}

/** The four figures above the Healthcare tabs. Each one opens where that number can be acted on. */
export function HealthCards({
  summary,
  onHealthy,
  onSick,
  onDue,
  onHeld,
}: {
  summary: HealthSummary | undefined;
  onHealthy: () => void;
  onSick: () => void;
  onDue: () => void;
  onHeld: () => void;
}) {
  const t = useTranslations("health.overviewCards");
  const show = (n: number | undefined) => (n === undefined ? "—" : String(n));
  const herd = summary?.herd;
  const held = summary?.withholding?.animals;
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <Card
        label={t("healthy")}
        value={herd?.healthyPct == null ? "—" : `${herd.healthyPct}%`}
        detail={herd ? t("healthyOf", { healthy: herd.healthy, total: herd.animals }) : undefined}
        onClick={onHealthy}
      />
      <Card label={t("sick")} value={show(summary?.sick?.animals)} onClick={onSick} />
      <Card label={t("due")} value={show(summary?.due?.animals)} onClick={onDue} />
      <Card label={t("held")} value={show(held)} warn={(held ?? 0) > 0} onClick={onHeld} />
    </div>
  );
}
