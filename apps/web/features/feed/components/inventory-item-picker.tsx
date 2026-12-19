"use client"; // popover search state + the Create Feed Item sheet it opens

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronsUpDown, Plus, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@rakhal/ui/ui/button";
import { Chip } from "@rakhal/ui/ui/chip";
import { Popover, PopoverContent, PopoverTrigger } from "@rakhal/ui/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@rakhal/ui/ui/command";
import { Can } from "@/lib/auth/permissions";
import { FeedItemFormDialog } from "@/features/inventory/components/feed-item-form-dialog";
import { useFormulationFeedItems } from "@/features/inventory/hooks/use-inventory";
import type { FeedItem } from "@/features/inventory/types";
import { groupItemsByClass, isConcentrateMix } from "../lib/item-picker-model";
import { effectiveFromItem } from "../lib/recipe-line";
import { FeedItemStockBadge } from "./feed-item-stock-badge";

/**
 * The ONE item picker for the Concentrate Mixer, TMR, Feed Formulator and "Feed Today" extra lines
 * (ADR-026, M28): every live Inventory item — zero stock included — grouped by feed class, searchable,
 * with a stock badge (icon + text, informational only) and a "concentrate mix" tag on items promoted from
 * a finalized Mixer. The footer's "Create Feed Item" opens the shared Create Feed Item sheet and
 * auto-selects the item it creates. There is no second source and no source filter.
 */
export function InventoryItemPicker({
  selectedIds,
  onSelect,
  onRemove,
  excludeIds,
  label,
  className,
}: {
  /** Item ids already in the recipe (shown ticked). */
  selectedIds: readonly string[];
  onSelect: (item: FeedItem) => void;
  /** When given, picking a ticked item removes it (toggle). Omit for "add only" pickers. */
  onRemove?: (itemId: string) => void;
  /** Items hidden from the list (e.g. lines already in a fixed recipe). */
  excludeIds?: readonly string[];
  label?: string;
  className?: string;
}) {
  const t = useTranslations("feed");
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const query = useFormulationFeedItems();

  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const groups = useMemo(() => groupItemsByClass(query.data ?? [], search, excludeIds), [query.data, search, excludeIds]);

  function toggle(item: FeedItem) {
    if (selected.has(item.id) && onRemove) onRemove(item.id);
    else if (!selected.has(item.id)) onSelect(item);
  }

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
        modal={false}
      >
        <PopoverTrigger asChild>
          <Button type="button" variant="primary" size="sm" className={cn("gap-2 rounded-lg font-medium", className)}>
            <Plus className="size-4" aria-hidden />
            {label ?? t("addItems")}
            <ChevronsUpDown className="size-3.5 opacity-70" aria-hidden />
          </Button>
        </PopoverTrigger>

        <PopoverContent className="w-[calc(100vw-2rem)] max-w-[460px] p-0 sm:w-[460px]" align="end">
          <Command shouldFilter={false} className="rounded-xl">
            <div className="border-b border-border p-2.5">
              <CommandInput placeholder={t("searchItem")} value={search} onValueChange={setSearch} className="h-9" />
            </div>

            <CommandList className="max-h-80 overflow-y-auto p-1">
              {groups.length === 0 ? (
                <CommandEmpty>
                  {query.isLoading ? t("loading") : query.isError ? t("itemsLoadError") : t("noItemsFound")}
                </CommandEmpty>
              ) : null}

              {groups.map(({ feedClass, labelKey, items }) => (
                <CommandGroup key={feedClass} heading={t(labelKey)}>
                  {items.map((item) => {
                    const isSelected = selected.has(item.id);
                    const eff = effectiveFromItem(item);
                    return (
                      <CommandItem
                        key={item.id}
                        value={`${item.name} ${item.id}`}
                        onSelect={() => toggle(item)}
                        className="flex cursor-pointer items-center justify-between gap-2 py-2"
                      >
                        <div className="flex min-w-0 items-start gap-2">
                          <div
                            className={cn(
                              "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm border transition-colors",
                              isSelected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40 bg-transparent",
                            )}
                            aria-hidden
                          >
                            <Check className={cn("size-3 text-current", isSelected ? "opacity-100" : "opacity-0")} />
                          </div>
                          <div className="flex min-w-0 flex-col">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-medium text-foreground">{item.name}</span>
                              {isConcentrateMix(item) ? (
                                <Chip variant="purple" className="gap-1 px-1.5 py-0 text-xs font-normal">
                                  <Sparkles className="size-2.5 shrink-0" aria-hidden />
                                  {t("concentrateMixTag")}
                                </Chip>
                              ) : null}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                              <FeedItemStockBadge item={item} />
                              <span>·</span>
                              <span>DM {eff.dmPct}%</span>
                              <span>CP {eff.cpPct}%</span>
                              <span>৳{Math.round(eff.pricePerKg * 100) / 100}/kg</span>
                            </div>
                          </div>
                        </div>
                        {isSelected ? (
                          <Chip variant="primary" className="shrink-0 px-1.5 py-0 text-xs">
                            {t("addedBadge")}
                          </Chip>
                        ) : null}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              ))}
            </CommandList>

            <Can I="inventory.create">
              <div className="border-t border-border bg-muted/30 p-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setCreating(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/10"
                >
                  <Plus className="size-4" aria-hidden />
                  {t("createFeedItem")}
                </button>
              </div>
            </Can>
          </Command>
        </PopoverContent>
      </Popover>

      <FeedItemFormDialog
        open={creating}
        onOpenChange={setCreating}
        prefill={search.trim() ? { name: search.trim() } : undefined}
        onCreated={(created) => {
          setSearch("");
          onSelect(created);
        }}
      />
    </>
  );
}
