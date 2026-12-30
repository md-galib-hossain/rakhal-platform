import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageCard } from "@rakhal/ui/shared/page-card";
import { HealthcareView } from "@/features/health/components/healthcare-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: `${t("healthcare")} — Rakhal`, robots: { index: false } };
}

/**
 * Healthcare (PRD §13): three tabs (Sick animals, Medicine work, Plans), a "Herd health" sheet with
 * the key figures and charts, and the case sheet (Log Treatment / Health Update / Close Case incl.
 * Log Mortality). All real backend routes, verified against
 * `health.controller.ts`/`cattle-health.controller.ts`/`health.service.ts`.
 */
export default async function HealthcarePage() {
  const t = await getTranslations("nav");

  return (
    <PageCard title={t("healthcare")}>
      <HealthcareView />
    </PageCard>
  );
}
