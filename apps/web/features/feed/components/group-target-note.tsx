"use client"; // reads translations only; shown inside client dialogs/cards

import { useTranslations } from "next-intl";
import { AlertTriangle, Info } from "lucide-react";
import type { MixedGroupWarning } from "../types";

/**
 * W1: what a group-targeted recipe is scored against, in words. "Average of N animals" while the group is fine, a
 * "group removed" note when it was deleted, and the mixed-group warning (text + icon, never colour alone) when the
 * average ration may underfeed the hungriest members. Warning only: saving and feeding are never blocked.
 */
export function GroupTargetNote({
  memberCount,
  removed,
  warning,
}: {
  memberCount: number | null;
  removed: boolean;
  warning: MixedGroupWarning | null;
}) {
  const t = useTranslations("feed.group");
  if (removed) {
    return (
      <p role="status" className="flex items-start gap-2 text-xs text-destructive">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t("removed")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {memberCount != null ? (
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("average", { count: memberCount })}
        </p>
      ) : null}
      {warning ? (
        <p role="status" className="flex items-start gap-2 text-xs text-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("mixed", {
            pct: warning.max_over_mean_pct,
            nutrient: t(`nutrient.${warning.nutrient}`),
            count: warning.underfed_members,
            total: warning.member_count,
          })}
        </p>
      ) : null}
    </div>
  );
}
