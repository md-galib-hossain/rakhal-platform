"use client";

import { useTranslations } from "next-intl";
import { CheckCircle2, Eye, Inbox, XCircle } from "lucide-react";
import { Badge } from "@rakhal/ui/ui/badge";
import type { FeedbackStatus } from "../types";

const STYLE = {
  OPEN: { icon: Inbox, variant: "info" },
  IN_REVIEW: { icon: Eye, variant: "warning" },
  RESOLVED: { icon: CheckCircle2, variant: "success" },
  CLOSED: { icon: XCircle, variant: "secondary" },
} as const;

export function TicketStatusBadge({ status }: { status: FeedbackStatus }) {
  const t = useTranslations("support.tickets.status");
  const { icon: Icon, variant } = STYLE[status];
  return (
    <Badge variant={variant}>
      <Icon className="size-3" aria-hidden />
      {t(status)}
    </Badge>
  );
}
