import Image from "next/image";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { PageHeader } from "@rakhal/ui/shared/page-header";
import { DetailSection, pageSurface } from "@/components/directory/detail-list";
import { StatusBadge } from "@/components/directory/status-badge";
import { FeedbackForm } from "@/components/support/feedback-form";
import { FEEDBACK_STATUSES } from "@/lib/actions/feedback-request";
import { listFeedback } from "@/lib/api/directory";
import { PermissionGate } from "@/lib/auth/permission-gate";
import { getSession } from "@/lib/auth/session";
import { formatDateTime, humanizeEnum, TIME_ZONE_LABEL } from "@/lib/format";
import { canDo } from "@/lib/permissions";

type SearchParams = Promise<{ status?: string }>;

export default function FeedbackPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <PermissionGate perm="feedback.read">
      <FeedbackInbox searchParams={searchParams} />
    </PermissionGate>
  );
}

async function FeedbackInbox({ searchParams }: { searchParams: SearchParams }) {
  const { status } = await searchParams;
  const filter = FEEDBACK_STATUSES.find((s) => s === status);
  const [tickets, session] = await Promise.all([listFeedback(filter), getSession()]);
  const canManage = canDo(session?.permissions ?? [], "feedback.manage");

  return (
    <div className={pageSurface}>
      <PageHeader
        title="Feedback"
        description={`Reports from users, newest first (up to 200). Times are ${TIME_ZONE_LABEL}.`}
      />

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {[undefined, ...FEEDBACK_STATUSES].map((s) => (
          <Link
            key={s ?? "all"}
            href={s ? `/feedback?status=${s}` : "/feedback"}
            aria-current={filter === s ? "page" : undefined}
            className={`rounded-full border px-3 py-1.5 text-sm capitalize ${filter === s ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"}`}
          >
            {s ? humanizeEnum(s) : "All"}
          </Link>
        ))}
      </nav>

      {tickets.length === 0 ? (
        <EmptyState icon={MessageSquare} title="No tickets here" description={filter ? "Try another status." : "User reports appear here."} />
      ) : (
        tickets.map((ticket) => (
          <DetailSection key={ticket.id} title={`${ticket.ticket_code} · ${humanizeEnum(ticket.category)}`}>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <StatusBadge status={ticket.status} />
                <span>{formatDateTime(ticket.created_at)}</span>
                <Link href={`/farms/${ticket.farm_id}`} className="underline underline-offset-2">
                  Farm
                </Link>
                <Link href={`/users/${ticket.user_id}`} className="underline underline-offset-2">
                  Reporter
                </Link>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm">{ticket.message}</p>
              {ticket.screenshot ? (
                <a href={ticket.screenshot.full_url ?? ticket.screenshot.thumb_url} target="_blank" rel="noreferrer" className="inline-block">
                  <Image
                    src={ticket.screenshot.thumb_url}
                    alt={`Screenshot for ${ticket.ticket_code}`}
                    width={240}
                    height={180}
                    unoptimized
                    className="h-auto max-w-full rounded-lg border border-border"
                  />
                </a>
              ) : null}
              <div>
                <h3 className="text-sm font-semibold">History</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  <li className="text-muted-foreground">Received, {formatDateTime(ticket.created_at)}</li>
                  {ticket.updates.map((u) => (
                    <li key={u.created_at}>
                      <span className="capitalize text-muted-foreground">
                        {humanizeEnum(u.status)}, {formatDateTime(u.created_at)}
                      </span>
                      {u.message ? <p className="whitespace-pre-wrap break-words">Reply: {u.message}</p> : null}
                    </li>
                  ))}
                </ul>
              </div>
              {canManage ? (
                <details className="rounded-lg border border-border p-3">
                  <summary className="cursor-pointer text-sm font-medium">Update or reply</summary>
                  <div className="mt-3">
                    <FeedbackForm id={ticket.id} status={ticket.status} adminNote={ticket.admin_note} />
                  </div>
                </details>
              ) : ticket.admin_note ? (
                <p className="text-sm text-muted-foreground">Internal note: {ticket.admin_note}</p>
              ) : null}
            </div>
          </DetailSection>
        ))
      )}
    </div>
  );
}
