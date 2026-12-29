import type { Locale } from "@/lib/constants/i18n";
import { formatDate } from "@/lib/format";

/** "2026-11" (or any `YYYY-MM-DD`) -> "November 2026". Built from local parts so the month never shifts. */
export function monthLabel(value: string, locale: Locale): string {
  const m = /^(\d{4})-(\d{2})/.exec(value);
  if (!m) return value;
  return formatDate(new Date(Number(m[1]), Number(m[2]) - 1, 1), locale, { month: "long", year: "numeric" });
}
