"use client"; // form state + mutation

import { useEffect, useMemo, useRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowRightToLine, Wheat } from "lucide-react";
import { ApiError } from "@/lib/api/errors";
import { Sheet, SheetContent, SheetTitle } from "@rakhal/ui/ui/sheet";
import { LabeledInput, LabeledSelectTrigger } from "@rakhal/ui/ui/labeled-field";
import { DatePicker } from "@rakhal/ui/ui/date-picker";
import { Textarea } from "@rakhal/ui/ui/textarea";
import { Label } from "@rakhal/ui/ui/label";
import { Button } from "@rakhal/ui/ui/button";
import { Switch } from "@rakhal/ui/ui/switch";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel } from "@rakhal/ui/ui/select";
import { UnitPicker } from "./unit-picker";
import { useCreateFeedItem, useUnits, useUpdateFeedItem } from "../hooks/use-inventory";
import { FEED_CATEGORY_GROUPS, feedCategoryOption, feedCategoryValue } from "../feed-category";
import { feedItemFormSchema, type FeedItemFormInput } from "../schemas";
import type { FeedItem } from "../types";
import { profileToDraft, type NutritionDraft } from "../nutrition";
import { toCreatePayload, toUpdatePayload } from "../feed-item-payload";
import { NutritionFields } from "./nutrition-fields";
import type { NutritionFormInput } from "../schemas";
import { Spinner } from "@rakhal/ui/ui/spinner";

const numberField = { setValueAs: (v: string) => (v === "" ? undefined : Number(v)) };

/** Seed for a *create* opened from elsewhere (a picker's "Create Feed Item" action, the Quick Feed grid,
 * the TMR finalize "add to inventory" on a missing line). */
export interface FeedItemPrefill {
  name?: string;
  feedClass?: FeedItemFormInput["feedClass"] | null;
  feedSubType?: FeedItemFormInput["feedSubType"] | null;
}

function toFormDefaults(feedItem: FeedItem | undefined, prefill?: FeedItemPrefill): Partial<FeedItemFormInput> {
  if (!feedItem) {
    return {
      addStock: false,
      nutrition: {} as NutritionFormInput,
      purchaseDate: new Date().toISOString().slice(0, 10),
      ...(prefill?.name ? { name: prefill.name } : {}),
      ...(prefill?.feedClass ? { feedClass: prefill.feedClass } : {}),
      ...(prefill?.feedSubType ? { feedSubType: prefill.feedSubType } : {}),
    };
  }
  return {
    name: feedItem.name,
    feedClass: feedItem.feedClass,
    feedSubType: feedItem.feedSubType ?? undefined,
    unitId: feedItem.unit.id,
    kgPerUnit: feedItem.kgPerUnit ?? undefined,
    lowStockThreshold: feedItem.lowStockThreshold,
    supplier: feedItem.supplier ?? "",
    notes: feedItem.notes ?? "",
    nutrition: profileToDraft(feedItem.nutrition) as NutritionFormInput,
    defaultCostPerUnit: feedItem.defaultCostPerUnit ?? undefined,
    addStock: false,
  };
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl bg-muted px-4 py-2.5 text-sm font-semibold text-foreground">{children}</div>;
}

/** Static stand-in for the Figma "+ Add Forage Image" dropzone (732:13198) — **not** a real upload
 * control. A feed item has no photo column/endpoint at all (see `types.ts#FeedItem` doc comment),
 * unlike Medicine which got one added specifically for this modal, so wiring a clickable file
 * picker here would silently do nothing on save. Keeps the same 140px visual slot for layout
 * fidelity without implying a capability that doesn't exist. */
function PhotoPlaceholder({ label }: { label: string }) {
  return (
    <div className="flex size-[140px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-input bg-muted text-center">
      <Wheat className="size-[18px] text-muted-foreground" aria-hidden />
      <span className="px-3 text-sm leading-tight text-muted-foreground">{label}</span>
    </div>
  );
}

/**
 * "Create Feed Item" / Edit Feed Item drawer — the ONE shared flow for making a feed item (ADR-026, M28):
 * opened from the Inventory feed tab and from the Mixer / TMR / Formulator pickers, which then auto-select
 * the created item (`onCreated`). Floating-card chrome as `MedicineFormDialog` (10px inset, 20px radius,
 * 2px border, `arrow-right-03` header icon), dashed section dividers.
 *
 * It collects the item details, the COMPLETE nutrition profile (`NutritionFields`, shared with the restock
 * and batch-nutrition dialogs — never duplicated), a reference price, and an OPTIONAL opening stock that is
 * off by default so the default creates a zero-stock item that is immediately usable in formulation. In
 * edit mode the same nutrition block is prefilled from the item; saving sends `nutrition` only when it was
 * changed, which appends a new profile (history is kept). Stock is never edited here (restock / adjust).
 *
 * No photo upload (a feed item has no photo column), no Item Type switcher (same as Medicine).
 */
export function FeedItemFormDialog({
  open,
  onOpenChange,
  feedItem,
  onCreated,
  prefill,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  feedItem?: FeedItem;
  /** Called with the newly created item right before the sheet closes. Only fires on create, not edit
   * — used by callers that auto-select the item they just created (pickers, Quick Feed). */
  onCreated?: (item: FeedItem) => void;
  /** Create-mode seed (name/class) — ignored when editing. */
  prefill?: FeedItemPrefill;
}) {
  return (
    // `modal={false}` — same fix as `create-feed-dialog.tsx`'s Sheet: the modal Dialog's
    // document-level scroll lock (`react-remove-scroll`) intercepts wheel events for anything
    // portaled outside it, including this form's `UnitPicker` popover, even with `modal={false}`
    // set on the popover itself. See that file's doc comment for the confirmed root cause.
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      {open ? (
        <FeedItemFormDialogBody
          key={feedItem?.id ?? `create-${prefill?.name ?? ""}`}
          onOpenChange={onOpenChange}
          feedItem={feedItem}
          onCreated={onCreated}
          prefill={prefill}
        />
      ) : null}
    </Sheet>
  );
}

function FeedItemFormDialogBody({
  onOpenChange,
  feedItem,
  onCreated,
  prefill,
}: {
  onOpenChange: (open: boolean) => void;
  feedItem?: FeedItem;
  onCreated?: (item: FeedItem) => void;
  prefill?: FeedItemPrefill;
}) {
  const t = useTranslations("inventory.feed.form");
  const tOptions = useTranslations("inventory.feed");
  const isEdit = Boolean(feedItem);
  const createFeedItem = useCreateFeedItem();
  const updateFeedItem = useUpdateFeedItem();
  const pending = createFeedItem.isPending || updateFeedItem.isPending;
  const { data: units } = useUnits();

  const form = useForm<FeedItemFormInput>({
    resolver: zodResolver(feedItemFormSchema),
    defaultValues: toFormDefaults(feedItem, prefill),
  });
  const addStock = form.watch("addStock");

  // "Kg Per Unit" converts one unit of stock into kg for cost/feed-math. For a WEIGHT-dimension unit
  // (kg, g, ton…) that conversion is already known from the unit catalog (`Unit.conversionToBase`), so
  // the farmer is never asked to re-type it (user report 2026-09-09). Only a COUNT unit (bag, sack…) or
  // a VOLUME unit is a genuine farm-specific fact. `useEffect` keeps `kgPerUnit` in lockstep with the
  // selected WEIGHT unit without fighting user input for COUNT/VOLUME.
  const unitId = form.watch("unitId");
  const selectedUnit = useMemo(() => units?.find((u) => u.id === unitId), [units, unitId]);
  const isWeightUnit = selectedUnit?.dimension === "WEIGHT";

  // `undefined` until the first time `selectedUnit` resolves (units load async) — deliberately not
  // treated as "was non-weight", so this never clears a farmer's real saved `kgPerUnit` on edit.
  const wasWeightUnitRef = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (!selectedUnit) return;
    if (isWeightUnit) {
      if (selectedUnit.conversionToBase != null) {
        form.setValue("kgPerUnit", selectedUnit.conversionToBase);
      }
    } else if (wasWeightUnitRef.current === true) {
      form.setValue("kgPerUnit", undefined);
    }
    wasWeightUnitRef.current = isWeightUnit;
  }, [isWeightUnit, selectedUnit, form]);

  async function onSubmit(values: FeedItemFormInput) {
    try {
      if (isEdit && feedItem) {
        await updateFeedItem.mutateAsync({ id: feedItem.id, dto: toUpdatePayload(values, feedItem) });
      } else {
        const created = await createFeedItem.mutateAsync(toCreatePayload(values));
        onCreated?.(created);
      }
      toast.success(isEdit ? t("updatedToast") : t("createdToast"));
      onOpenChange(false);
    } catch (err) {
      // This backend sends no per-field `details` (see `lib/api/errors.ts`), so the message is form-level.
      toast.error(err instanceof ApiError ? err.message : t("genericError"));
    }
  }

  const nutritionErrors = form.formState.errors.nutrition;
  const required = t("nutritionRequired");

  return (
    <SheetContent
      showClose={false}
      onInteractOutside={(event) => {
        // Same focus-return fix as `create-feed-dialog.tsx`: opening this Sheet from a source that itself
        // closes on click (a picker popover, a `Select` option) returns focus to that trigger right after
        // mount, and non-modal Dialog's `onInteractOutside` misreads it as a dismiss. Swallow only that.
        if (event.detail.originalEvent.type === "focusin") event.preventDefault();
      }}
      className="inset-y-2.5 right-2.5 flex h-[calc(100vh-20px)] w-[calc(100%-20px)] max-w-[680px] flex-col gap-0 rounded-[20px] border-2 border-border p-5 sm:max-w-[680px]"
    >
      <div className="flex items-center justify-between pb-5">
        <SheetTitle className="text-xl font-bold text-foreground">{isEdit ? t("editTitle") : t("createTitle")}</SheetTitle>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label={t("close")}
          className="flex size-5 items-center justify-center text-foreground transition-opacity hover:opacity-70"
        >
          <ArrowRightToLine className="size-5" aria-hidden />
        </button>
      </div>
      <div className="border-t border-dashed border-border" />

      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 py-4">
          <SectionHeader>{t("basicInfo")}</SectionHeader>
          <div className="flex flex-col gap-4 sm:flex-row">
            <PhotoPlaceholder label={t("noPhoto")} />
            <div className="grid flex-1 grid-cols-2 gap-3">
              <LabeledInput id="name" label={t("feedName")} className="col-span-2" {...form.register("name")} error={form.formState.errors.name ? t("nameRequired") : undefined} />
              <Controller
                control={form.control}
                name="unitId"
                render={({ field, fieldState }) => (
                  <UnitPicker value={field.value} onChange={field.onChange} error={fieldState.error ? t("unitRequired") : undefined} />
                )}
              />
              {!isWeightUnit ? (
                <LabeledInput
                  id="kgPerUnit"
                  type="number"
                  min={0}
                  step="0.01"
                  label={t("kgPerUnit")}
                  placeholder={t("kgPerUnitHint")}
                  {...form.register("kgPerUnit", numberField)}
                />
              ) : selectedUnit ? (
                // WEIGHT unit — the kg conversion is already known from the unit itself.
                <p className="self-center text-xs text-muted-foreground">
                  {t("kgPerUnitAuto", {
                    unit: `${selectedUnit.name} (${selectedUnit.symbol})`,
                    kg: selectedUnit.conversionToBase ?? 1,
                  })}
                </p>
              ) : null}
              <LabeledInput
                id="defaultCostPerUnit"
                type="number"
                min={0}
                step="0.01"
                label={t("referencePrice")}
                className="col-span-2"
                {...form.register("defaultCostPerUnit", numberField)}
              />
              <p className="col-span-2 -mt-1 text-xs text-muted-foreground">{t("referencePriceHint")}</p>
            </div>
          </div>

          <SectionHeader>{t("feedDetails")}</SectionHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 flex flex-col gap-1.5">
              <Select
                value={feedCategoryValue(form.watch("feedClass"), form.watch("feedSubType"))}
                onValueChange={(value) => {
                  const option = feedCategoryOption(value);
                  if (!option) return;
                  form.setValue("feedClass", option.feedClass, { shouldValidate: true });
                  form.setValue("feedSubType", option.feedSubType, { shouldValidate: true });
                }}
              >
                <LabeledSelectTrigger label={t("category")} placeholder={t("categoryPlaceholder")} />
                <SelectContent>
                  {FEED_CATEGORY_GROUPS.map((group) => (
                    <SelectGroup key={group.feedClass}>
                      <SelectLabel>{tOptions(`classOptions.${group.feedClass}`)}</SelectLabel>
                      {group.options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.feedSubType
                            ? tOptions(`subTypeOptions.${option.feedSubType}`)
                            : tOptions(`categoryOptions.${option.value}`)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
              {form.formState.errors.feedClass ? (
                <p className="text-xs text-destructive">{t("categoryRequired")}</p>
              ) : null}
            </div>
            <LabeledInput id="supplier" label={t("supplier")} placeholder={t("supplierPlaceholder")} {...form.register("supplier")} />
            <LabeledInput
              id="lowStockThreshold"
              type="number"
              min={0}
              label={t("lowStockAlert")}
              {...form.register("lowStockThreshold", numberField)}
            />
          </div>

          <SectionHeader>{t("nutritionSection")}</SectionHeader>
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">{isEdit ? t("nutritionEditIntro") : t("nutritionIntro")}</p>
            <Controller
              control={form.control}
              name="nutrition"
              render={({ field }) => (
                <NutritionFields
                  value={(field.value ?? {}) as NutritionDraft}
                  onChange={(next) => field.onChange(next)}
                  errors={{
                    dmPct: nutritionErrors?.dmPct ? required : undefined,
                    cpPct: nutritionErrors?.cpPct ? required : undefined,
                    meMjPerKgDm: nutritionErrors?.meMjPerKgDm ? required : undefined,
                  }}
                />
              )}
            />
          </div>

          {isEdit ? null : (
            <>
              <SectionHeader>{t("stockSection")}</SectionHeader>
              <div className="flex items-start justify-between gap-4 rounded-xl border border-border px-4 py-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <Label htmlFor="addStock" className="text-sm font-medium text-foreground">
                    {t("addStockSwitch")}
                  </Label>
                  <p className="text-xs text-muted-foreground">{addStock ? t("addStockOnHint") : t("addStockOffHint")}</p>
                </div>
                <Controller
                  control={form.control}
                  name="addStock"
                  render={({ field }) => (
                    <Switch id="addStock" checked={field.value} onCheckedChange={field.onChange} aria-label={t("addStockSwitch")} />
                  )}
                />
              </div>
              {addStock ? (
                <div className="grid grid-cols-2 gap-3">
                  <LabeledInput
                    id="initialStock"
                    type="number"
                    min={0}
                    step="0.01"
                    label={t("initialStock")}
                    error={form.formState.errors.initialStock ? t("initialStockRequired") : undefined}
                    {...form.register("initialStock", numberField)}
                  />
                  <LabeledInput
                    id="costPerUnit"
                    type="number"
                    min={0}
                    step="0.01"
                    label={t("costPerUnit")}
                    error={form.formState.errors.costPerUnit ? required : undefined}
                    {...form.register("costPerUnit", numberField)}
                  />
                  <Controller
                    control={form.control}
                    name="purchaseDate"
                    render={({ field, fieldState }) => (
                      <DatePicker
                        id="purchaseDate"
                        label={t("purchaseDate")}
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        error={fieldState.error ? required : undefined}
                        disabledDates={{ after: new Date() }}
                      />
                    )}
                  />
                  <LabeledInput id="batchCode" label={t("batchCode")} placeholder={t("batchCodePlaceholder")} {...form.register("batchCode")} />
                </div>
              ) : null}
            </>
          )}

          <SectionHeader>{t("note")}</SectionHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="notes">{t("additionalNotes")}</Label>
            <Textarea id="notes" {...form.register("notes")} />
          </div>
        </div>

        <div className="border-t border-dashed border-border" />
        <div className="flex gap-3 pt-5">
          <Button type="button" variant="secondary" className="h-12 flex-1" onClick={() => onOpenChange(false)} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button type="submit" className="h-12 flex-1" disabled={pending}>
            {pending ? <Spinner /> : null}
            {isEdit ? t("save") : t("add")}
          </Button>
        </div>
      </form>
    </SheetContent>
  );
}
