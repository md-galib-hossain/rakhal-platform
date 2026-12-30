import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageCard } from "@rakhal/ui/shared/page-card";
import { FarmProfileView } from "@/features/farm/components/farm-profile-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("farmProfile");
  return { title: `${t("title")} — Rakhal`, robots: { index: false } };
}

export default async function FarmProfilePage() {
  const t = await getTranslations("farmProfile");
  return (
    <PageCard title={t("title")}>
      <FarmProfileView />
    </PageCard>
  );
}
