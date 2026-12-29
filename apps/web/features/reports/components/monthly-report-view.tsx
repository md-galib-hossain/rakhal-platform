"use client"; // session permissions, URL month, live queries

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { parseAsString, useQueryState } from "nuqs";
import { toast } from "sonner";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { PageCard } from "@rakhal/ui/shared/page-card";
import { Button } from "@rakhal/ui/ui/button";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { useDownloadReport } from "../hooks/use-download-report";
import { useMakeReport } from "../hooks/use-make-report";
import { useReport } from "../hooks/use-report";
import { useReportMonths } from "../hooks/use-report-months";
import { useReportsAccessState } from "../hooks/use-reports-access";
import { isReportAccessDenied, reportErrorCategoryKey, reportErrorKeyFor } from "../lib/errors";
import { monthLabel } from "../lib/month";
import { MonthPicker } from "./month-picker";
import { ReportDocument } from "./report-document";
import { useReportI18n } from "./use-report-i18n";

function DocumentSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-busy="true">
      <Skeleton className="mx-auto h-11 w-72" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-52 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function Message({ title, body, children }: { title: string; body?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 py-14 text-center">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      {body ? <p className="max-w-md text-sm text-muted-foreground">{body}</p> : null}
      {children}
    </div>
  );
}

/** `/reports`: pick a finished month, read its report, download it. */
export function MonthlyReportView() {
  const { t, tr, locale } = useReportI18n();
  const access = useReportsAccessState();
  const months = useReportMonths(access.ready && access.canRead);
  const [param, setParam] = useQueryState("month", parseAsString);
  const items = months.data?.items ?? [];
  const selected = items.find((m) => m.month === param) ?? items[0];
  const report = useReport(selected?.report?.id);
  const make = useMakeReport();
  const download = useDownloadReport();

  // A mutation error belongs to the month it was made for.
  const resetMake = useRef(make.reset);
  useEffect(() => resetMake.current(), [selected?.month]);

  const detail = selected?.report ? report.data : undefined;
  const status = detail?.status ?? selected?.report?.status;
  // A failed background refetch never replaces what is already on screen.
  const loaded = detail?.status === "COMPLETED" && !!detail.payload;
  const loadError = (months.data ? null : months.error) ?? (selected?.report && !loaded ? report.error : null);
  const month = selected ? monthLabel(selected.month, locale) : "";

  const onDownload = (id: string) =>
    download.mutate(id, {
      onSuccess: () => toast.success(t("actions.downloadStarted")),
      onError: (e) => toast.error(tr(reportErrorKeyFor(e))),
    });

  const downloadButton =
    detail?.status === "COMPLETED" && detail.hasPdf && !loadError ? (
      <Button
        onClick={() => onDownload(detail.id)}
        disabled={download.isPending}
        aria-busy={download.isPending}
        aria-label={download.isPending ? t("actions.downloading") : t("actions.download")}
        className="shrink-0"
      >
        {download.isPending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Download aria-hidden />}
        <span className="sm:hidden">{t("actions.downloadShort")}</span>
        <span className="hidden sm:inline">{download.isPending ? t("actions.downloading") : t("actions.download")}</span>
      </Button>
    ) : null;

  const makeError = make.isError ? (
    <p role="alert" className="text-sm text-destructive">
      {tr(reportErrorKeyFor(make.error))}
    </p>
  ) : null;

  const makeAction = (label: string) => {
    // Permission first: someone who may not prepare reports is never asked to upgrade the plan.
    if (!access.canCreate) return <p className="text-sm text-muted-foreground">{t("missing.noPermission")}</p>;
    if (access.planBlocked) {
      return (
        <p className="text-sm text-muted-foreground">
          {t("plan.body")}{" "}
          <Link href="/settings?tab=billing" className="font-medium text-foreground underline underline-offset-4">
            {t("plan.cta")}
          </Link>
        </p>
      );
    }
    return (
      <>
        <Button onClick={() => selected && make.mutate({ month: selected.month })} disabled={make.isPending} aria-busy={make.isPending}>
          {make.isPending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {make.isPending ? t("actions.making") : label}
        </Button>
        {makeError}
      </>
    );
  };

  /** Rebuilds a finished report, so records entered late are counted. */
  const updateAction =
    access.canCreate && access.canUseFeature && selected ? (
      <>
        <Button
          variant="ghost"
          size="sm"
          className="h-11 sm:h-8"
          onClick={() => make.mutate({ month: selected.month, refresh: true })}
          disabled={make.isPending}
          aria-busy={make.isPending}
        >
          <RefreshCw className={make.isPending ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
          {t("actions.update")}
        </Button>
        {makeError}
      </>
    ) : null;

  function body() {
    if (!access.ready) return <DocumentSkeleton />;
    if (!access.canRead || isReportAccessDenied(months.error)) {
      return <EmptyState title={t("access.title")} description={t("access.body")} />;
    }
    if (months.isPending) return <DocumentSkeleton />;
    if (months.data && !selected) return <Message title={t("empty.title")} body={t("empty.body")} />;

    return (
      <>
        {selected ? (
          <MonthPicker months={items.map((m) => m.month)} value={selected.month} onChange={(m) => void setParam(m)} />
        ) : null}
        {content()}
      </>
    );
  }

  function content() {
    if (loadError) {
      return (
        <ErrorState
          title={t("loadError.title")}
          description={tr(reportErrorKeyFor(loadError))}
          onRetry={() => {
            void months.refetch();
            if (selected?.report) void report.refetch();
          }}
        />
      );
    }
    if (!selected?.report) {
      return (
        <Message title={t("missing.title", { month })} body={t("missing.body")}>
          {makeAction(t("actions.make", { month }))}
        </Message>
      );
    }
    if (status === "FAILED") {
      return (
        <Message title={t("failed.title", { month })} body={tr(reportErrorCategoryKey((detail ?? selected.report).errorCategory))}>
          {makeAction(t("actions.retry"))}
        </Message>
      );
    }
    if (detail?.status === "COMPLETED" && detail.payload) {
      return <ReportDocument payload={detail.payload} canViewFinance={access.canViewFinance} action={updateAction} />;
    }
    if (status === "QUEUED" || status === "PROCESSING") {
      return report.pollTimedOut ? (
        <Message title={t("pending.title", { month })} body={t("pending.timedOut")}>
          <Button variant="outline" onClick={() => void report.refetch()} disabled={report.isFetching}>
            {t("actions.refresh")}
          </Button>
        </Message>
      ) : (
        <div role="status" aria-live="polite">
          <Message title={t("pending.title", { month })} body={t("pending.hint")}>
            <Loader2 className="size-6 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
          </Message>
        </div>
      );
    }
    return <DocumentSkeleton />;
  }

  return (
    <PageCard title={t("title")} actions={downloadButton}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">{body()}</div>
    </PageCard>
  );
}
