"use client"; // queries + uploads

import { useRef } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@rakhal/ui/ui/button";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { settingsApi } from "@/features/settings/api";
import { useFarmSettings } from "@/features/settings/hooks/use-workspace";
import { apiFetch } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { useCan } from "@/lib/auth/permissions";
import { qk } from "@/lib/query/keys";
import { districtByName } from "../districts";
import { Spinner } from "@rakhal/ui/ui/spinner";

type Kind = "logo" | "cover";

interface Summary {
  score: number | null;
  streak_days: number;
  min_logged_days: number;
}

const BADGES = [
  "STREAK_7",
  "STREAK_30",
  "STREAK_100",
  "HEALTHY_90",
  "HEALTHY_CALVING",
  "TOP_MILKER",
  "MOST_IMPROVED",
  "SEASON_TOP3",
];

/** The farm's own profile. Nothing here is shown to other farms. */
export function FarmProfileView() {
  const t = useTranslations("farmProfile");
  const locale = useLocale();
  const board = useCan()("scoreboard.read");
  const farm = useFarmSettings();
  const summary = useQuery({
    queryKey: ["scoreboard", "summary"],
    queryFn: () => apiFetch<Summary>("/scoreboard/summary"),
    enabled: board,
  });
  const badges = useQuery({
    queryKey: ["scoreboard", "badges"],
    queryFn: () => apiFetch<{ entries: { code: string }[] }>("/scoreboard/badges"),
    enabled: board,
  });

  // One message and one retry for the whole page.
  const failed = farm.isError || (board && (summary.isError || badges.isError));
  const retry = () => {
    void farm.refetch();
    if (board) {
      void summary.refetch();
      void badges.refetch();
    }
  };

  if (farm.isLoading) return <Skeleton className="aspect-[3/1] w-full" />;
  if (!farm.data) return <ErrorState description={t("loadError")} onRetry={retry} />;

  const data = farm.data;
  const district = districtByName(data.district);
  const place = [data.upazila, district && locale === "bn" ? district.bn : data.district].filter(Boolean).join(", ");
  const earned = [...new Set(badges.data?.entries.map((b) => b.code))].filter((code) => BADGES.includes(code));
  const number = (value: number) => value.toLocaleString(locale === "bn" ? "bn-BD" : "en-IN", { maximumFractionDigits: 1 });

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {failed ? <ErrorState description={t("loadError")} onRetry={retry} /> : null}

      <section className="flex flex-col gap-2">
        <div className="aspect-[3/1] w-full overflow-hidden rounded-xl border border-border bg-success-tint">
          {data.cover?.full_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable
            <img src={data.cover.full_url} alt={t("cover")} className="size-full object-cover" />
          ) : null}
        </div>
        {data.can_edit ? <ImageControls kind="cover" hasImage={data.cover !== null} /> : null}
      </section>

      <section className="flex flex-wrap items-center gap-4">
        <div className="flex size-22 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-success-tint text-2xl font-bold">
          {data.logo ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable
            <img src={data.logo.full_url ?? data.logo.thumb_url} alt={t("logo")} className="size-full object-cover" />
          ) : (
            <span aria-hidden>{Array.from(data.farm_name)[0]}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-xl font-bold">{data.farm_name}</h2>
          <p className="text-sm text-muted-foreground">{[data.public_id, place].filter(Boolean).join(" · ")}</p>
        </div>
        {data.can_edit ? (
          <Button asChild variant="outline">
            <Link href="/settings?tab=general">{t("editDetails")}</Link>
          </Button>
        ) : null}
        {data.can_edit ? (
          <div className="w-full">
            <ImageControls kind="logo" hasImage={data.logo !== null} />
          </div>
        ) : null}
      </section>

      {data.description ? <p className="whitespace-pre-line break-words">{data.description}</p> : null}

      {summary.data ? (
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border p-4">
            <dt className="text-sm text-muted-foreground">{t("score")}</dt>
            <dd className="text-2xl font-bold">
              {summary.data.score === null ? "—" : `${number(summary.data.score)} / ${number(100)}`}
            </dd>
            {summary.data.score === null ? (
              <dd className="text-sm text-muted-foreground">{t("noScore", { days: number(summary.data.min_logged_days) })}</dd>
            ) : null}
          </div>
          <div className="rounded-xl border border-border p-4">
            <dt className="text-sm text-muted-foreground">{t("streak")}</dt>
            <dd className="text-2xl font-bold">{t("days", { count: number(summary.data.streak_days) })}</dd>
          </div>
        </dl>
      ) : null}

      {badges.data ? (
        <section className="rounded-xl border border-border p-4">
          <h3 className="text-sm text-muted-foreground">{t("badges")}</h3>
          {earned.length === 0 ? (
            <p>{t("noBadges")}</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-2">
              {earned.map((code) => (
                <li key={code} className="rounded-full border border-border px-3 py-1 text-sm">
                  {t(`badge.${code}`)}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

function ImageControls({ kind, hasImage }: { kind: Kind; hasImage: boolean }) {
  const t = useTranslations("farmProfile");
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const change = useMutation<unknown, unknown, File | null>({
    mutationFn: (file) => (file ? settingsApi.setFarmImage(kind, file) : settingsApi.removeFarmImage(kind)),
    onSuccess: async (_data, file) => {
      await queryClient.invalidateQueries({ queryKey: qk.settings.farm() });
      toast.success(t(file ? "saved" : "removed"));
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : t("saveFailed")),
  });
  const label = t(kind === "logo" ? "changeLogo" : "changeCover");

  return (
    <div className="flex flex-wrap gap-2">
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-label={label}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) change.mutate(file);
          event.target.value = "";
        }}
      />
      <Button variant="outline" disabled={change.isPending} onClick={() => input.current?.click()}>
        {change.isPending ? <Spinner /> : null}
        {label}
      </Button>
      {hasImage ? (
        <Button variant="ghost" disabled={change.isPending} onClick={() => change.mutate(null)}>
          {t(kind === "logo" ? "removeLogo" : "removeCover")}
        </Button>
      ) : null}
    </div>
  );
}
