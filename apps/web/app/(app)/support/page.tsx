import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageCard } from "@rakhal/ui/shared/page-card";
import { TicketsView } from "@/features/support/components/tickets-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("support.tickets");
  return { title: `${t("title")} — Rakhal`, robots: { index: false } };
}

/** The signed-in user's own support tickets; `?ticket=<id>` opens one (the notification link). */
export default async function SupportPage() {
  const t = await getTranslations("support.tickets");

  return (
    <PageCard title={t("title")}>
      <TicketsView />
    </PageCard>
  );
}
