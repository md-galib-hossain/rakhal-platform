import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageCard } from "@rakhal/ui/shared/page-card";
import { SettingsTabs } from "@/features/settings/components/settings-tabs";
import { PageLoader } from "@/components/shared/loading-states";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: `${t("title")} — Rakhal`, robots: { index: false } };
}

/** Settings: a section nav and the chosen section (`?tab=`), on the same white page card as Animals. */
export default async function SettingsPage() {
  const t = await getTranslations("settings");
  return (
    <PageCard title={t("title")}>
      <p className="-mt-3 text-sm text-muted-foreground">{t("description")}</p>
      {/* SettingsTabs reads `?tab=` (useSearchParams), so Next requires a Suspense boundary. */}
      <Suspense fallback={<PageLoader />}>
        <SettingsTabs />
      </Suspense>
    </PageCard>
  );
}
