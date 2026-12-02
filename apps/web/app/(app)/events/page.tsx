import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageCard } from "@rakhal/ui/shared/page-card";
import { EventsHubView } from "@/features/events/components/events-hub-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: `${t("events")} — Rakhal`, robots: { index: false } };
}

export default async function EventsPage() {
  const t = await getTranslations("nav");

  return (
    <PageCard title={t("events")}>
      <EventsHubView />
    </PageCard>
  );
}
