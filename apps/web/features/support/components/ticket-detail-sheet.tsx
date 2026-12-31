"use client"; // sheet + query + clipboard

import Image from "next/image";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Circle, Copy } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@rakhal/ui/ui/sheet";
import { Button } from "@rakhal/ui/ui/button";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { DateText } from "@/components/shared/date-text";
import { useTicket } from "../hooks/use-support";
import { ticketTimeline } from "../timeline";
import { TicketStatusBadge } from "./ticket-status-badge";

const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export function TicketDetailSheet({ ticketId, onClose }: { ticketId: string | null; onClose: () => void }) {
  const t = useTranslations("support.tickets");
  const tc = useTranslations("support.feedback.categoryOptions");
  const query = useTicket(ticketId);
  const ticket = query.data;
  const replies = ticket?.updates.filter((u) => u.message) ?? [];

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(t("detail.copied"));
    } catch {
      toast.error(t("detail.copyFailed"));
    }
  }

  return (
    <Sheet open={!!ticketId} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex w-full flex-col gap-5 sm:max-w-lg">
        <div className="flex flex-col gap-1 pr-8">
          <SheetTitle>{t("detail.title")}</SheetTitle>
          <SheetDescription>{t("detail.description")}</SheetDescription>
        </div>

        {query.isLoading ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : !ticket ? (
          <ErrorState title={t("detail.errorTitle")} description={t("detail.errorDescription")} onRetry={() => void query.refetch()} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-base font-semibold">{ticket.ticket_code}</span>
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void copy(ticket.ticket_code)}>
                <Copy className="size-3.5" aria-hidden />
                {t("detail.copy")}
              </Button>
              <TicketStatusBadge status={ticket.status} />
            </div>

            <ol className="flex flex-col gap-3" aria-label={t("detail.progress")}>
              {ticketTimeline(ticket).map((step) => (
                <li key={step.key} className="flex items-start gap-3">
                  {step.done ? (
                    <Check className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
                  ) : (
                    <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <div className="flex flex-col">
                    <span className={step.done ? "text-sm font-medium" : "text-sm text-muted-foreground"}>
                      {t(`timeline.${step.key}`)}
                      <span className="sr-only">: {t(step.done ? "timeline.done" : "timeline.pending")}</span>
                    </span>
                    {step.at ? <DateText date={step.at} options={DATE_TIME} className="text-xs text-muted-foreground" /> : null}
                  </div>
                </li>
              ))}
            </ol>

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t("detail.replies")}</h3>
              {replies.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("detail.noReplies")}</p>
              ) : (
                replies.map((reply) => (
                  <div key={reply.created_at} className="rounded-xl border border-border bg-muted/40 p-3">
                    <p className="whitespace-pre-wrap break-words text-sm">{reply.message}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("detail.from")} · <DateText date={reply.created_at} options={DATE_TIME} />
                    </p>
                  </div>
                ))
              )}
            </section>

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t("detail.yourMessage")}</h3>
              <p className="text-xs text-muted-foreground">
                {tc(ticket.category)} · <DateText date={ticket.created_at} />
              </p>
              <p className="whitespace-pre-wrap break-words text-sm">{ticket.message}</p>
              {ticket.screenshot ? (
                <a href={ticket.screenshot.full_url ?? ticket.screenshot.thumb_url} target="_blank" rel="noreferrer">
                  <Image
                    src={ticket.screenshot.thumb_url}
                    alt={t("detail.screenshot")}
                    width={320}
                    height={240}
                    unoptimized
                    className="h-auto max-w-full rounded-lg border border-border"
                  />
                </a>
              ) : null}
            </section>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
