import { useTranslations } from "next-intl";
import { AlertTriangle, Package, PackageX } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FeedItem } from "@/features/inventory/types";
import { itemStockKg } from "../lib/recipe-line";
import { itemStockState } from "../lib/item-picker-model";

const numberFmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));

/**
 * Stock status of an inventory item as icon + text (colour is never the only signal). Informational only:
 * a zero-stock or low item stays fully selectable in the Mixer, TMR and Formulator (ADR-026).
 */
export function FeedItemStockBadge({ item, className }: { item: FeedItem; className?: string }) {
  const t = useTranslations("feed");
  const state = itemStockState(item);
  const stockKg = Math.round(itemStockKg(item) * 100) / 100;
  const Icon = state === "out" ? PackageX : state === "low" ? AlertTriangle : Package;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium",
        state === "out" ? "text-destructive" : state === "low" ? "text-warning" : "text-success",
        className,
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden />
      {state === "out" ? t("outOfStockBadge") : state === "low" ? t("lowStockBadge", { stock: numberFmt(stockKg) }) : t("inStockBadge", { stock: numberFmt(stockKg) })}
    </span>
  );
}
