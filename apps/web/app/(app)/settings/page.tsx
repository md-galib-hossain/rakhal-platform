import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@rakhal/ui/shared/page-header";
import { SettingsTabs } from "@/features/settings/components/settings-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: `${t("title")} — Rakhal`, robots: { index: false } };
}

/** Settings: a grouped section nav and the chosen section (`?tab=`). */
export default async function SettingsPage() {
  const t = await getTranslations("settings");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      {/* SettingsTabs reads `?tab=` (useSearchParams), so Next requires a Suspense boundary. */}
      <Suspense fallback={null}>
        <SettingsTabs />
      </Suspense>
    </div>
  );
}
