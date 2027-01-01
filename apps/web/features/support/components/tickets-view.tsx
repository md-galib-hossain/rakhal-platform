"use client"; // list query + ?ticket= url state + dialog state

import { useState } from "react";
import { useTranslations } from "next-intl";
import { parseAsString, useQueryState } from "nuqs";
import { MessageSquare } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { InfiniteScrollFooter } from "@rakhal/ui/shared/infinite-scroll-footer";
import { DateText } from "@/components/shared/date-text";
import { useTickets } from "../hooks/use-support";
import { FeedbackDialog } from "./feedback-dialog";
import { TicketDetailSheet } from "./ticket-detail-sheet";
import { TicketStatusBadge } from "./ticket-status-badge";

export function TicketsView() {
  const t = useTranslations("support.tickets");
  const tc = useTranslations("support.feedback.categoryOptions");
  const query = useTickets();
  const [ticketId, setTicketId] = useQueryState("ticket", parseAsString);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const sendButton = (
    <Button className="gap-1.5" onClick={() => setFeedbackOpen(true)}>
      <MessageSquare className="size-4" aria-hidden />
      {t("send")}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      {query.isError ? (
        <ErrorState title={t("errorTitle")} onRetry={() => void query.refetch()} />
      ) : query.isLoading ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : query.items.length === 0 ? (
        <EmptyState icon={MessageSquare} title={t("emptyTitle")} description={t("emptyDescription")} action={sendButton} />
      ) : (
        <>
          <div className="flex justify-end">{sendButton}</div>
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card">
            {query.items.map((ticket) => (
              <li key={ticket.id}>
                <button
                  type="button"
                  onClick={() => void setTicketId(ticket.id)}
                  className="flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold">{ticket.ticket_code}</span>
                    <TicketStatusBadge status={ticket.status} />
                  </span>
                  <span className="line-clamp-1 break-all text-sm">{ticket.message}</span>
                  <span className="text-xs text-muted-foreground">
                    {tc(ticket.category)} · <DateText date={ticket.created_at} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <InfiniteScrollFooter
            hasNextPage={query.hasNextPage}
            isFetchingNextPage={query.isFetchingNextPage}
            isError={query.isNextPageError}
            onLoadMore={query.fetchNextPage}
            loadedCount={query.items.length}
          />
        </>
      )}

      <TicketDetailSheet ticketId={ticketId} onClose={() => void setTicketId(null)} />
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </div>
  );
}
