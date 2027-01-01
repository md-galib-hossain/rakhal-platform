"use client"; // audited-adjust form + mutation

import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ApiError } from "@/lib/api/errors";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@rakhal/ui/ui/sheet";
import { LabeledInput } from "@rakhal/ui/ui/labeled-field";
import { Textarea } from "@rakhal/ui/ui/textarea";
import { Button } from "@rakhal/ui/ui/button";
import { useAdjustFeedItemStock } from "../hooks/use-inventory";
import { feedItemAdjustStockFormSchema, type FeedItemAdjustStockFormInput } from "../schemas";
import type { FeedItem, FeedItemAdjustReason } from "../types";
import { formatQuantity } from "@/lib/format";
import { Spinner } from "@rakhal/ui/ui/spinner";

const numberField = { setValueAs: (v: string) => (v === "" ? undefined : Number(v)) };
const REASONS: FeedItemAdjustReason[] = ["DISTRIBUTION", "ADJUSTMENT", "CORRECTION"];

/**
 * Audited "Adjust stock" drawer for a feed item — the tracked-correction counterpart of the
 * existing `FeedItemStockUpdateDialog` (which PATCHes `currentStock` outright). Same Sheet chrome
 * as that dialog, same "actual vs current → delta" form shape as `MilkSyncDialog`
 * (`milkTankSyncFormSchema` precedent): the user types the stock they actually count, this dialog
 * posts `adjustment = newStock − currentStock` with a manual reason + optional notes to the audited
 * `POST /inventory/feed-items/:id/adjust-stock` (`AdjustFeedItemStockPayload`). Reason chips carry
 * the manual set only — `DISTRIBUTION`/`ADJUSTMENT`/`CORRECTION` (`PURCHASE`/`SALE` are system
 * flows, rejected server-side via `@IsIn`).
 */
export function FeedItemAdjustStockDialog({
  feedItem,
  open,
  onOpenChange,
}: {
  feedItem: FeedItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {open ? <FeedItemAdjustStockDialogBody key={feedItem.id} feedItem={feedItem} onOpenChange={onOpenChange} /> : null}
    </Sheet>
  );
}

function FeedItemAdjustStockDialogBody({
  feedItem,
  onOpenChange,
}: {
  feedItem: FeedItem;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("inventory.feed.adjustStock");
  const adjustStock = useAdjustFeedItemStock();
  const unit = feedItem.unit?.symbol ?? "";

  const form = useForm<FeedItemAdjustStockFormInput>({
    resolver: zodResolver(feedItemAdjustStockFormSchema),
    defaultValues: { newStock: feedItem.currentStock, reason: "ADJUSTMENT", notes: "" },
  });

  async function onSubmit(values: FeedItemAdjustStockFormInput) {
    const adjustment = Math.round((values.newStock - feedItem.currentStock) * 100) / 100;
    if (adjustment === 0) {
      toast.error(t("noChangeError", { value: formatQuantity(feedItem.currentStock), unit }));
      return;
    }
    try {
      await adjustStock.mutateAsync({
        id: feedItem.id,
        dto: { adjustment, reason: values.reason, notes: values.notes || undefined },
      });
      toast.success(t("adjustedToast"));
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("genericError"));
    }
  }

  return (
    <SheetContent
      side="right"
      className="inset-y-0 right-0 flex h-full w-full flex-col gap-0 border-0 p-4 shadow-2xl sm:inset-y-2.5 sm:right-2.5 sm:h-[calc(100vh-20px)] sm:w-[calc(100%-20px)] sm:rounded-[20px] sm:border-2 sm:border-border sm:p-5 sm:max-w-md"
    >
      <SheetHeader>
        <SheetTitle>{t("title")}</SheetTitle>
        <SheetDescription>{t("description", { name: feedItem.name })}</SheetDescription>
      </SheetHeader>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{t("currentStock", { value: formatQuantity(feedItem.currentStock), unit })}</p>
        <LabeledInput
          id="feed-adjust-new-stock"
          type="number"
          min={0}
          step="0.01"
          label={t("newStock", { unit })}
          {...form.register("newStock", numberField)}
          error={form.formState.errors.newStock?.message}
        />
        <Controller
          control={form.control}
          name="reason"
          render={({ field }) => (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-foreground">{t("reason")}</span>
              <div className="flex gap-2">
                {REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => field.onChange(reason)}
                    aria-pressed={field.value === reason}
                    className={cn(
                      "flex-1 rounded-lg border px-2.5 py-2 text-center text-sm transition-colors",
                      field.value === reason ? "border-primary text-foreground" : "border-input text-foreground",
                    )}
                  >
                    {t(`reasons.${reason}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
        />
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">{t("notes")}</span>
          <Textarea id="feed-adjust-notes" className="h-20" placeholder={t("notesPlaceholder")} {...form.register("notes")} />
        </div>
        <SheetFooter className="border-t border-dashed border-border pt-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={adjustStock.isPending}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={adjustStock.isPending}>
            {adjustStock.isPending ? <Spinner /> : null}
            {t("apply")}
          </Button>
        </SheetFooter>
      </form>
    </SheetContent>
  );
}
