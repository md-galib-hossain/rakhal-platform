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
import { useAdjustEquipmentStock } from "../hooks/use-inventory";
import { equipmentAdjustStockFormSchema, type EquipmentAdjustStockFormInput } from "../schemas";
import type { Equipment, EquipmentAdjustReason } from "../types";
import { Spinner } from "@rakhal/ui/ui/spinner";

const numberField = { setValueAs: (v: string) => (v === "" ? undefined : Number(v)) };
const REASONS: EquipmentAdjustReason[] = ["ADJUSTMENT", "DISPOSED", "CORRECTION"];

/**
 * Audited "Adjust stock" drawer for equipment — same anatomy as `FeedItemAdjustStockDialog` (the
 * tracked-correction counterpart of the plain `currentStock` PATCH): the user types the stock they
 * actually count, this dialog posts `adjustment = newStock − currentStock` with a manual reason +
 * optional notes to the audited `POST /inventory/equipment/:id/adjust-stock`
 * (`AdjustEquipmentStockPayload`). Reason chips carry the manual set only —
 * `ADJUSTMENT`/`DISPOSED`/`CORRECTION` (`PURCHASE`/`SALE` are system flows, rejected server-side
 * via `@IsIn`). An equipment `unit` is nullable (`equipment.prisma`), so the unit suffix degrades
 * to an empty string.
 */
export function EquipmentAdjustStockDialog({
  equipment,
  open,
  onOpenChange,
}: {
  equipment: Equipment;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {open ? <EquipmentAdjustStockDialogBody key={equipment.id} equipment={equipment} onOpenChange={onOpenChange} /> : null}
    </Sheet>
  );
}

function EquipmentAdjustStockDialogBody({
  equipment,
  onOpenChange,
}: {
  equipment: Equipment;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("inventory.equipment.adjustStock");
  const adjustStock = useAdjustEquipmentStock();
  const unit = equipment.unit?.symbol ?? "";

  const form = useForm<EquipmentAdjustStockFormInput>({
    resolver: zodResolver(equipmentAdjustStockFormSchema),
    defaultValues: { newStock: equipment.currentStock, reason: "ADJUSTMENT", notes: "" },
  });

  async function onSubmit(values: EquipmentAdjustStockFormInput) {
    const adjustment = Math.round((values.newStock - equipment.currentStock) * 100) / 100;
    if (adjustment === 0) {
      toast.error(t("noChangeError", { value: equipment.currentStock, unit }));
      return;
    }
    try {
      await adjustStock.mutateAsync({
        id: equipment.id,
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
        <SheetDescription>{t("description", { name: equipment.name })}</SheetDescription>
      </SheetHeader>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{t("currentStock", { value: equipment.currentStock, unit })}</p>
        <LabeledInput
          id="equipment-adjust-new-stock"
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
          <Textarea id="equipment-adjust-notes" className="h-20" placeholder={t("notesPlaceholder")} {...form.register("notes")} />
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
