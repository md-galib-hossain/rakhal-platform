"use client"; // multi-filter animal selection state + infinite cattle query

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckSquare, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/lib/hooks/use-media-query";
import { Button } from "@rakhal/ui/ui/button";
import { Checkbox } from "@rakhal/ui/ui/checkbox";
import { Input } from "@rakhal/ui/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@rakhal/ui/ui/sheet";
import { InfiniteScrollFooter } from "@rakhal/ui/shared/infinite-scroll-footer";
import { cattleApi } from "@/features/cattle/api";
import { useAnimalGroups, useCattleInfiniteList, useSheds } from "@/features/cattle/hooks/use-cattle";
import type { AnimalCategory, CattleListFilters, CattleListItem } from "@/features/cattle/types";

const CATEGORIES: AnimalCategory[] = ["COW", "HEIFER", "CALF", "BULL", "STEER"];
const SMART_STATUS_FILTERS = ["all", "sick", "inseminated", "pregnant", "milking", "open", "calves"] as const;
type SmartStatusFilter = (typeof SMART_STATUS_FILTERS)[number];

const SELECT_CLS =
  "h-10 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

export interface MultiAnimalPickerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (animals: CattleListItem[]) => void;
}

/**
 * Multi-animal picker for farm-wide bulk event recording: filter by Shed, Animal Group, Category,
 * and search, or click "Select all matching" (up to 100), then hand the chosen `CattleListItem[]`
 * straight into `BulkEventSheet`.
 */
export function MultiAnimalPickerSheet({ open, onOpenChange, onConfirm }: MultiAnimalPickerSheetProps) {
  const t = useTranslations("events.multiPicker");
  const tBulk = useTranslations("events.bulk");
  const tCat = useTranslations("cattle.categories");
  const isPhone = useMediaQuery("(max-width: 767px)");

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [shedId, setShedId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [category, setCategory] = useState<AnimalCategory | "">("");
  const [statusFilter, setStatusFilter] = useState<SmartStatusFilter>("all");
  const [selected, setSelected] = useState<Record<string, CattleListItem>>({});
  const [selectingAll, setSelectingAll] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(id);
  }, [search]);

  const filters: CattleListFilters = {
    search: debouncedSearch || undefined,
    shedId: shedId || undefined,
    animalGroupId: groupId || undefined,
    animalCategory: statusFilter === "calves" ? "CALF" : category || undefined,
    healthStatus: statusFilter === "sick" ? "SICK" : undefined,
    reproductiveStatus:
      statusFilter === "inseminated"
        ? "BRED_AWAITING_CONFIRMATION"
        : statusFilter === "pregnant"
          ? "PREGNANT"
          : statusFilter === "open"
            ? "OPEN"
            : undefined,
    productionStatus: statusFilter === "milking" ? "MILKING" : undefined,
    status: "ACTIVE",
  };

  const sheds = useSheds();
  const groups = useAnimalGroups();
  const list = useCattleInfiniteList(filters);
  const items = list.items;
  const selectedList = Object.values(selected);

  function handleOpenChange(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setSearch("");
      setDebouncedSearch("");
      setShedId("");
      setGroupId("");
      setCategory("");
      setStatusFilter("all");
    }
  }

  function selectStatusChip(next: SmartStatusFilter) {
    setStatusFilter(next);
    if (next === "calves") setCategory("");
  }

  function toggleOne(item: CattleListItem) {
    setSelected((prev) => {
      if (prev[item.id]) {
        const next = { ...prev };
        delete next[item.id];
        return next;
      }
      return { ...prev, [item.id]: item };
    });
  }

  async function selectAllMatching() {
    setSelectingAll(true);
    try {
      const page = await cattleApi.list(filters, undefined, 100);
      setSelected((prev) => {
        const next = { ...prev };
        for (const item of page.items) next[item.id] = item;
        return next;
      });
      toast.success(tBulk("selectedMatching", { count: page.items.length }));
    } catch {
      toast.error(tBulk("selectMatchingFailed"));
    } finally {
      setSelectingAll(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side={isPhone ? "bottom" : "right"}
        className={cn(
          "flex flex-col gap-0 p-4",
          isPhone ? "max-h-[92dvh] rounded-t-2xl" : "inset-y-0 right-0 h-full w-full sm:max-w-lg sm:p-5",
        )}
      >
        <SheetHeader>
          <SheetTitle>{t("title")}</SheetTitle>
          <SheetDescription>{t("description")}</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-2.5 border-b border-border py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchPlaceholder")}
              className="pl-9 pr-8"
            />
            {search ? (
              <button
                type="button"
                aria-label={t("clearSearch")}
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              aria-label={t("shedFilter")}
              value={shedId}
              onChange={(e) => setShedId(e.target.value)}
              className={SELECT_CLS}
            >
              <option value="">{t("allSheds")}</option>
              {(sheds.data?.items ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              aria-label={t("groupFilter")}
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className={SELECT_CLS}
            >
              <option value="">{t("allGroups")}</option>
              {(groups.data?.items ?? []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>

            <select
              aria-label={t("categoryFilter")}
              value={category}
              onChange={(e) => {
                setCategory((e.target.value as AnimalCategory) || "");
                if (statusFilter === "calves") setStatusFilter("all");
              }}
              className={SELECT_CLS}
            >
              <option value="">{t("allCategories")}</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {tCat(c)}
                </option>
              ))}
            </select>
          </div>

          <div role="group" aria-label={t("statusFilter")} className="flex flex-wrap gap-1.5">
            {SMART_STATUS_FILTERS.map((chip) => {
              const active = statusFilter === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectStatusChip(chip)}
                  className={cn(
                    "min-h-8 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    active
                      ? "border-primary bg-primary/10 font-semibold text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {t(`status.${chip}`)}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {t("selectedCount", { count: selectedList.length })}
            </span>
            <div className="flex items-center gap-2">
              {selectedList.length > 0 ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelected({})}>
                  {t("clearSelection")}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={selectingAll}
                onClick={() => void selectAllMatching()}
              >
                {selectingAll ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
                ) : (
                  <CheckSquare className="mr-1.5 size-3.5" aria-hidden />
                )}
                {tBulk("selectMatching")}
              </Button>
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto py-3">
          {list.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {t("loading")}
            </div>
          ) : list.isError ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <p className="text-sm text-destructive">{t("error")}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => void list.refetch()}>
                {t("retry")}
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t("noAnimals")}</p>
          ) : (
            <>
              <ul className="flex flex-col gap-1">
                {items.map((item) => {
                  const checked = Boolean(selected[item.id]);
                  const checkboxId = `multi-picker-${item.id}`;
                  return (
                    <li key={item.id}>
                      <label
                        htmlFor={checkboxId}
                        className={cn(
                          "flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 transition-colors",
                          checked ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Checkbox id={checkboxId} checked={checked} onCheckedChange={() => toggleOne(item)} />
                          <div className="flex min-w-0 flex-col">
                            <span className="truncate text-sm font-medium text-foreground">
                              {item.tagNumber}
                              {item.name ? ` · ${item.name}` : ""}
                            </span>
                            <span className="truncate text-xs text-muted-foreground">
                              {tCat(item.animalCategory)}
                              {item.shed?.name ? ` · ${item.shed.name}` : ""}
                            </span>
                          </div>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <InfiniteScrollFooter
                hasNextPage={list.hasNextPage}
                isFetchingNextPage={list.isFetchingNextPage}
                isError={list.isNextPageError}
                onLoadMore={list.fetchNextPage}
                loadedCount={items.length}
              />
            </>
          )}
        </div>

        <div className="flex gap-2 border-t border-dashed border-border pt-3">
          <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => handleOpenChange(false)}>
            {tBulk("cancel")}
          </Button>
          <Button
            type="button"
            className="min-h-11 flex-1"
            disabled={selectedList.length === 0}
            onClick={() => {
              onConfirm(selectedList);
              handleOpenChange(false);
            }}
          >
            {t("continue", { count: selectedList.length })}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
