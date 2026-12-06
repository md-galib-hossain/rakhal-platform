"use client"; // the one themed dropdown shared by every select in the events feature

import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rakhal/ui/ui/select";

/**
 * Radix `Select` forbids an empty-string item value (it is reserved for "no value"), so every
 * "All …" / "Choose …" reset in this feature uses this sentinel internally and maps back to `""`
 * on the way out. Same trick as `FilterSelect` in `@rakhal/ui/shared/filter-bar`.
 */
export const SELECT_RESET = "__events_reset__";

export interface FilterSelectOption {
  value: string;
  label: string;
}

/**
 * A themed filter dropdown (owner feedback 2026-12-06: no native `<select>` on the events page).
 * `value` is the plain filter string (`""` = unset), so callers keep their existing state shape and
 * hook contract; `resetLabel` is both the placeholder and the reset item, as in FilterBar.
 */
export function EventsFilterSelect({
  label,
  value,
  options,
  onChange,
  resetLabel,
  className,
  size = "sm",
}: {
  /** Accessible name of the control (also what tests query). */
  label: string;
  /** Current filter value; `""` means "no filter". */
  value: string;
  options: FilterSelectOption[];
  onChange: (value: string) => void;
  /** Shown when nothing is selected and offered as the first item to clear the filter. */
  resetLabel: string;
  className?: string;
  /** `sm` (36px) for the hub filter row, `default` (44px) inside sheets and forms. */
  size?: "default" | "sm";
}) {
  return (
    <Select
      value={value === "" ? SELECT_RESET : value}
      onValueChange={(next) => onChange(next === SELECT_RESET ? "" : next)}
    >
      <SelectTrigger
        aria-label={label}
        size={size}
        className={cn(
          "w-auto min-w-40 shrink-0 rounded-lg",
          size === "sm" && "text-xs sm:text-sm",
          value !== "" && "border-primary/50 bg-primary/5 font-medium text-foreground",
          className,
        )}
      >
        <SelectValue placeholder={resetLabel} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={SELECT_RESET} className="text-muted-foreground">
          {resetLabel}
        </SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
