"use client"; // next-intl hooks

import { useLocale, useTranslations } from "next-intl";
import type { Locale } from "@/lib/constants/i18n";
import type { ReportTranslator } from "../lib/labels";

/** Own namespace `t`, root translator `tr` (metric labels, units, errors), locale. */
export function useReportI18n() {
  const t = useTranslations("reportsMonthly");
  const tr = useTranslations() as unknown as ReportTranslator;
  const locale = useLocale() as Locale;
  return { t, tr, locale };
}
