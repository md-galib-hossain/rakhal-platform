"use client"; // live query + release

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ApiError } from "@/lib/api/errors";
import { Can } from "@/lib/auth/permissions";
import { AnimalLink } from "@/components/shared/animal-link";
import { DateText } from "@/components/shared/date-text";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { Button } from "@rakhal/ui/ui/button";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { useReleaseHolds, useWithholding } from "../hooks/use-health";
import type { WithholdingAnimal } from "../types";
import { SafetyWithdrawalSection } from "./safety-withdrawal-tab";
import { SideSheet } from "./side-sheet";

function HeldList() {
  const t = useTranslations("health.held");
  const query = useWithholding(true);
  const release = useReleaseHolds();

  async function onRelease(animal: WithholdingAnimal) {
    try {
      await release.mutateAsync(animal.withdrawalIds);
      toast.success(t("releasedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("releaseError"));
    }
  }

  if (query.isLoading) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (query.isError) return <ErrorState description={t("error")} onRetry={() => void query.refetch()} />;
  const animals = query.data?.pages.flatMap((page) => page.items) ?? [];
  if (animals.length === 0) return <EmptyState title={t("emptyTitle")} description={t("emptyDescription")} />;

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {animals.map((animal) => (
          <li key={animal.cattle.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
            <div className="flex min-w-0 flex-col items-start">
              <AnimalLink id={animal.cattle.id} animalName={animal.cattle.name} tagNumber={animal.cattle.tagNumber} showTag className="text-sm font-semibold text-foreground" />
              {animal.milkUntil ? (
                <span className="text-sm text-muted-foreground">
                  {t("milkUntil")} <DateText date={animal.milkUntil} />
                </span>
              ) : null}
              {animal.meatUntil ? (
                <span className="text-sm text-muted-foreground">
                  {t("meatUntil")} <DateText date={animal.meatUntil} />
                </span>
              ) : null}
            </div>
            {animal.releasable ? (
              <Can I="healthcare.update">
                <Button type="button" variant="outline" className="h-11" disabled={release.isPending} onClick={() => void onRelease(animal)}>
                  {t("release")}
                </Button>
              </Can>
            ) : null}
          </li>
        ))}
      </ul>
      {query.hasNextPage ? (
        <Button type="button" variant="outline" className="self-center" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          {t("more")}
        </Button>
      ) : null}
    </div>
  );
}

/** Animals whose milk or meat must not be sold, with release. "All records" is the full history, released ones too. */
export function HeldAnimalsSheet({ open, onClose, initialAll }: { open: boolean; onClose: () => void; initialAll?: boolean }) {
  const t = useTranslations("health.held");
  const [choice, setChoice] = useState<boolean | null>(null);
  const all = choice ?? Boolean(initialAll);
  return (
    <SideSheet open={open} onClose={onClose} title={t("title")} wide={all}>
      <div className="flex flex-col gap-3">
        <Button type="button" variant="ghost" size="sm" className="self-end" onClick={() => setChoice(!all)}>
          {all ? t("showHeld") : t("showAll")}
        </Button>
        {all ? <SafetyWithdrawalSection filter="all" hideFilterSwitch /> : <HeldList />}
      </div>
    </SideSheet>
  );
}
