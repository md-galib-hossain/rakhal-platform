import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ReportRedirect } from "@/features/reports/components/report-redirect";

const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: `${t("reports")} — Rakhal`, robots: { index: false } };
}

export default async function ReportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ID_SHAPE.test(id)) redirect("/reports");
  return <ReportRedirect id={id} />;
}
