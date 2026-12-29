import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MonthlyReportView } from "@/features/reports/components/monthly-report-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: `${t("reports")} — Rakhal`, robots: { index: false } };
}

export default function ReportsPage() {
  return <MonthlyReportView />;
}
