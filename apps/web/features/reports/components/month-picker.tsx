"use client"; // Radix select + buttons

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rakhal/ui/ui/select";
import { monthLabel } from "../lib/month";
import { useReportI18n } from "./use-report-i18n";

/** The screen's only control. `months` is newest first, as the API sends it. */
export function MonthPicker({
  months,
  value,
  onChange,
}: {
  months: string[];
  value: string;
  onChange: (month: string) => void;
}) {
  const { t, locale } = useReportI18n();
  const index = months.indexOf(value);
  const older = months[index + 1];
  const newer = index > 0 ? months[index - 1] : undefined;

  return (
    <div className="flex items-center justify-center gap-2">
      <Button
        variant="outline"
        size="icon"
        className="size-11 shrink-0"
        aria-label={t("month.previous")}
        disabled={!older}
        onClick={() => older && onChange(older)}
      >
        <ChevronLeft aria-hidden />
      </Button>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={t("month.label")} className="h-11 w-52 text-base font-semibold">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {months.map((m) => (
            <SelectItem key={m} value={m}>
              {monthLabel(m, locale)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant="outline"
        size="icon"
        className="size-11 shrink-0"
        aria-label={t("month.next")}
        disabled={!newer}
        onClick={() => newer && onChange(newer)}
      >
        <ChevronRight aria-hidden />
      </Button>
    </div>
  );
}
