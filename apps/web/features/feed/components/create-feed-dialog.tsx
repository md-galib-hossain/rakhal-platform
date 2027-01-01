"use client"; // multi-step wizard state + form

import { useEffect, useMemo, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowRightToLine } from "lucide-react";
import { cn } from "@/lib/utils";
import { ApiError } from "@/lib/api/errors";
import { Sheet, SheetContent, SheetTitle } from "@rakhal/ui/ui/sheet";
import { LabeledInput } from "@rakhal/ui/ui/labeled-field";
import { Button } from "@rakhal/ui/ui/button";
import { CardSkeleton } from "@rakhal/ui/shared/card-skeleton";
import { CattlePicker } from "@/components/shared/cattle-picker";
import { useAnimalGroups } from "@/features/cattle/hooks/use-cattle";
import { GroupTargetNote } from "./group-target-note";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rakhal/ui/ui/select";
import {
  useCattleOrGroupRequirements,
  useGroupRequirements,
  useConcentrationDetail,
  useCreateConcentration,
  useUpdateConcentration,
} from "../hooks/use-feed";
import { createFeedFormSchema, feedTargetTypes, type CreateFeedFormInput } from "../schemas";
import { FeedMixtureTable } from "./feed-mixture-table";
import { InventoryItemPicker } from "./inventory-item-picker";
import { RequirementTile } from "./requirement-tile";
import { fromApiRequirements, normalize as normalizeLines, type EffectiveNutrition } from "../lib/formula-math";
import { effectiveFromFigures, effectiveFromItem, formLineKey, itemStockKg } from "../lib/recipe-line";
import type { FeedItem } from "@/features/inventory/types";
import { useFeedItemsByIds } from "@/features/inventory/hooks/use-inventory";
import type {
  CreateFeedConcentrationPayload,
  FeedConcentrationKind,
  FeedTargetType,
  UpdateFeedConcentrationPayload,
} from "../types";
import { Spinner } from "@rakhal/ui/ui/spinner";

const numberField = { setValueAs: (v: string) => (v === "" ? undefined : Number(v)) };

function StepProgress({ step }: { step: 1 | 2 }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2].map((s) => (
        <div key={s} className={cn("h-1.5 flex-1 rounded-full", s <= step ? "bg-primary-hover" : "bg-muted")} />
      ))}
    </div>
  );
}

/**
 * "Create New Feed Formulator" wizard (Figma Step 1 `1065:35227` + Step 2 `1065:35817`, file
 * `SCfMPdxP6vgW1uTxfqCtz7`). Mirrors `CreateConcentrationDto` — the "Individual Cow"/"Whole Herd"
 * tab-pill (`1065:35268`) picks `targetType`, driving whether a `CattlePicker` renders. The "Estimated Daily Requirements" box
 * (`1065:35244`) is a live `GET /feed/requirements?cattleId=` call (merged in from
 * the standalone Nutrition Calculator, user request 2026-07-18 follow-up — `useCattleOrGroupRequirements`)
 * — auto-derives weight/BCS/gestation/milk-yield from the selected cow's real records,
 * with Avg. Weight/Avg. Milk Target as the fallback the backend uses when a record is incomplete
 * (never the primary source once a real cattle target is chosen, since a Total Mixed Ration
 * (TMR) always has one — Concentrate Mixer templates hide this box entirely and never reach here). The same
 * response also drives Step 2's "Daily Total Requirement" row in `feed-mixture-table.tsx` — no
 * separate calculator page needed anymore.
 * Step 2 builds the recipe from Inventory only (ADR-026): "Add Items" is the shared
 * `InventoryItemPicker` (zero-stock items included, a "Create Feed Item" action at its foot) and
 * "Normalize to 100%" is a real `POST /feed/concentrations/normalize` call. Stock never gates saving a
 * recipe; a TMR's stock is checked when it is finalized.
 *
 * Also doubles as the **edit** dialog (user request 2026-07-17, no Figma frame for an edit variant —
 * reuses this exact wizard, just prefilled): passing `editId` fetches that concentration's detail
 * (`GET /feed/concentrations/:id`), prefills every field once loaded, and submits via `PATCH`
 * (`useUpdateConcentration`) instead of `POST`. No new UI pattern, same form/validation/table.
 *
 * `kind` (user request 2026-07-18 — "Concentrate Mixer" vs "Total Mixed Ration (TMR)" as real distinct
 * flows, see `types.ts`'s `FeedConcentrationKind` doc comment) drives which Step 1 fields render: a
 * `CONCENTRATE_TEMPLATE` shows only Name (no target-type pill, group/cattle picker,
 * weight/milk inputs, or Estimated Daily Requirements box — a template is a recipe, not a
 * cow-targeted ration). The caller always knows `kind` up front, even in edit mode — `feed-view.tsx`
 * passes the card's own `kind` (already on `FeedConcentrationSummary`) rather than waiting on the
 * detail fetch, so Step 1 renders correctly from the first frame instead of flashing the wrong shape.
 */
export function CreateFeedDialog({
  open,
  onOpenChange,
  editId,
  kind,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When set, edits this concentration instead of creating a new one. */
  editId?: string;
  kind: FeedConcentrationKind;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      // `modal={false}` (user report 2026-07-18: can't mouse-wheel-scroll the item picker
      // inside this wizard). Root cause, confirmed live via a dispatched `wheel` event on the
      // picker's list (`ev.defaultPrevented === true` with the Sheet modal): Radix's modal Dialog
      // installs a document-level scroll lock (`react-remove-scroll`, surfaces as
      // `body[data-scroll-locked]`) that intercepts wheel events for anything outside its own
      // allow-list — including this wizard's `InventoryItemPicker`, whose `Popover` portals to
      // `document.body` as a *sibling* of the Sheet's own portal, not a registered descendant.
      // Setting `modal={false}` on the `Popover` alone (tried first) did **not** fix it — the lock
      // lives on the Sheet, not the Popover, so only removing it here actually stops the
      // interception. Non-modal here just means Radix skips the background-inert/focus-trap
      // behavior; the Sheet's own Esc/click-outside/close behavior is unaffected.
      modal={false}
    >
      {open ? <CreateFeedDialogBody onOpenChange={onOpenChange} editId={editId} kind={kind} /> : null}
    </Sheet>
  );
}

function CreateFeedDialogBody({
  onOpenChange,
  editId,
  kind,
}: {
  onOpenChange: (open: boolean) => void;
  editId?: string;
  kind: FeedConcentrationKind;
}) {
  const t = useTranslations("feed.create");
  const isEdit = Boolean(editId);
  /** Schema messages are i18n keys (errNameRequired...), never raw zod English in a Bangla UI. */
  const errText = (key?: string) => (key ? (t.has(key) ? t(key) : key) : undefined);
  const isTemplate = kind === "CONCENTRATE_TEMPLATE";
  const [step, setStep] = useState<1 | 2>(1);

  const editDetail = useConcentrationDetail(editId);
  const createConcentration = useCreateConcentration();
  const updateConcentration = useUpdateConcentration();

  const form = useForm<CreateFeedFormInput>({
    resolver: zodResolver(createFeedFormSchema),
    defaultValues: { kind, targetType: "INDIVIDUAL", items: [] },
  });
  const prefilledRef = useRef(false);
  useEffect(() => {
    if (!editDetail.data || prefilledRef.current) return;
    prefilledRef.current = true;
    const d = editDetail.data;
    form.reset({
      kind: d.kind,
      name: d.name,
      durationDays: d.duration_days ?? undefined,
      targetType: d.target_type,
      cattleId: d.cattle_id ?? undefined,
      groupId: d.animal_group_id ?? undefined,
      targetWeightKg: d.target_weight_kg ?? undefined,
      targetMilkL: d.target_milk_l ?? undefined,
      items: d.lines.map((i) => ({
        name: i.name ?? i.feed_item_id ?? i.feed_stock_id ?? "",
        amountKg: i.amount_kg,
        feedItemId: i.feed_item_id ?? undefined,
        feedItemBatchId: i.feed_item_batch_id ?? undefined,
        feedStockId: i.feed_stock_id ?? undefined,
        // Preview from the figures the server already computed for the line (per-kg rates).
        effective: effectiveFromFigures(i) ?? undefined,
      })),
    });
  }, [editDetail.data, form]);
  const targetType = form.watch("targetType");
  const cattleId = form.watch("cattleId");
  const groupId = form.watch("groupId");
  const targetWeightKg = form.watch("targetWeightKg");
  const targetMilkL = form.watch("targetMilkL");
  const items = form.watch("items");

  const groups = useAnimalGroups();
  // W1: a group is scored against the mean of ALL its current members, computed by the server.
  const groupRequirementsQuery = useGroupRequirements(targetType === "GROUP" ? groupId : undefined);
  const groupResult = groupRequirementsQuery.data ?? null;

  const effectiveCattleId = targetType === "INDIVIDUAL" ? cattleId : undefined;

  /** Cow or group-driven: derives requirements from real records */
  const requirementsQuery = useCattleOrGroupRequirements({
    cattleId: effectiveCattleId,
    weightKg: targetType === "HERD" ? targetWeightKg : undefined,
    milkTargetL: targetType === "HERD" ? targetMilkL : undefined,
  });
  const requirementsResult = requirementsQuery.data ?? null;
  const requirementsApi =
    targetType === "GROUP" ? (groupResult?.requirements ?? null) : (requirementsResult?.requirements ?? null);
  const requirements = requirementsApi ? fromApiRequirements(requirementsApi) : null;
  const dataSource = targetType === "GROUP" ? null : (requirementsResult?.data_source ?? null);

  /** Per-line nutrition + price for the live totals: the preview captured when the line was added (or
   * recovered from the server's figures on edit) — formulation never reads stock. */
  const effectiveById = useMemo(() => {
    const map = new Map<string, EffectiveNutrition>();
    for (const item of items) {
      if (item.effective) map.set(formLineKey(item), item.effective);
    }
    return map;
  }, [items]);

  /** A TMR must build on at least one finalized Concentrate Mixer (a promoted "concentrate mix" item or a
   * prepared concentrate batch) — the server enforces it; this only explains it before saving. */
  const lineItemIds = useMemo(() => items.flatMap((i) => (i.feedItemId ? [i.feedItemId] : [])), [items]);
  const lineItemsById = useFeedItemsByIds(lineItemIds);
  const hasConcentrateLine = useMemo(
    () =>
      items.some(
        (i) =>
          Boolean(i.feedStockId) ||
          Boolean(i.isConcentrateMix) ||
          Boolean(i.feedItemId && lineItemsById.get(i.feedItemId)?.sourceConcentrationId),
      ),
    [items, lineItemsById],
  );

  // Per-cow figures only — a herd-wide ration has no fixed head count here.
  const cowCount = 1;

  /** Add an inventory item as a recipe line. Zero stock is fine — nutrition and price come from the item's
   * own profile, never from stock on hand. */
  function addItem(item: FeedItem) {
    if (items.some((i) => i.feedItemId === item.id && !i.feedItemBatchId)) return;
    form.setValue("items", [
      ...items,
      {
        name: item.name,
        feedItemId: item.id,
        amountKg: 0,
        availableStockKg: Math.round(itemStockKg(item) * 100) / 100,
        effective: effectiveFromItem(item),
        isConcentrateMix: item.sourceConcentrationId != null,
      },
    ]);
  }

  /** Removes every line of this inventory item (the picker's own toggle-off). */
  function removeItem(feedItemId: string) {
    form.setValue(
      "items",
      items.filter((i) => i.feedItemId !== feedItemId),
    );
  }

  /** Table handlers address a line by its `formLineKey` — a lot-pinned line is keyed `item:lot`. */
  function removeLine(lineKey: string) {
    form.setValue(
      "items",
      items.filter((i) => formLineKey(i) !== lineKey),
    );
  }

  function updateAmount(lineKey: string, amountKg: number) {
    form.setValue(
      "items",
      items.map((i) => (formLineKey(i) === lineKey ? { ...i, amountKg } : i)),
    );
  }

  /** Scales every amount by one factor so total dry matter meets the requirement (same maths as the server's
   * normalize). It uses the requirement already on screen, so it works for a cow, a group and an average
   * animal alike (it used to return silently unless the herd weight/milk inputs were filled). */
  function handleNormalize() {
    if (!requirements || items.length === 0) return;
    const scaled = normalizeLines(
      items.map((i) => ({ lineKey: formLineKey(i), amountKg: i.amountKg })),
      requirements,
      effectiveById,
    );
    // Write the new amounts back onto the same rows: keeps every lot pin and preview.
    form.setValue(
      "items",
      items.map((item, index) => ({ ...item, amountKg: scaled[index]?.amountKg ?? item.amountKg })),
      { shouldDirty: true },
    );
  }

  async function goNext() {
    const fields: (keyof CreateFeedFormInput)[] = isTemplate
      ? ["name"]
      : ["name", "targetType", "cattleId"];
    const valid = await form.trigger(fields);
    if (valid) setStep(2);
  }

  /** Enter must never save: it moves to the next input (next item's amount on step 2, next
   * field on step 1). Saving is only via the explicit Save button. */
  // Native listener via ref (not JSX `onKeyDown`) — a handler on a non-interactive `<form>` trips
  // `jsx-a11y/no-noninteractive-element-interactions`.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const formEl = formRef.current;
    if (!formEl) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Enter") return;
      const target = e.target as HTMLElement;
      if (target.tagName !== "INPUT") return;
      e.preventDefault();
      const selector = step === 2 ? "input[data-amount-input]" : "input:not([type=hidden]):not([disabled])";
      const inputs = Array.from(formEl!.querySelectorAll<HTMLInputElement>(selector));
      inputs[inputs.indexOf(target as HTMLInputElement) + 1]?.focus();
    }
    formEl.addEventListener("keydown", onKeyDown);
    return () => formEl.removeEventListener("keydown", onKeyDown);
  }, [step, isEdit, editDetail.isLoading]);

  async function onSubmit(values: CreateFeedFormInput) {
    if (step !== 2) return;
    try {
      const durationDays = values.durationDays || 1;

      // Stock is deliberately not checked here: a recipe may use zero-stock items (ADR-026). A TMR's
      // stock is verified at finalize, where the shortfalls are listed.
      const items = values.items.map((i) => ({
        amountKg: i.amountKg,
        feedItemId: i.feedItemId,
        feedItemBatchId: i.feedItemBatchId,
        feedStockId: i.feedStockId,
      }));
      const resolvedTargetType: FeedTargetType | undefined = isTemplate ? undefined : values.targetType;
      const resolvedCattleId = !isTemplate && values.targetType === "INDIVIDUAL" ? values.cattleId : undefined;
      const resolvedGroupId = !isTemplate && values.targetType === "GROUP" ? values.groupId : undefined;
      const targetWeightKg = isTemplate ? undefined : values.targetWeightKg;
      const targetMilkL = isTemplate ? undefined : values.targetMilkL;

      if (isEdit && editId) {
        // `kind` is fixed at creation (immutable) — `UpdateConcentrationDto` doesn't declare it,
        // so sending it 400s with "property kind should not exist" (live bug found 2026-09-23).
        const dto: UpdateFeedConcentrationPayload = {
          name: values.name,
          durationDays,
          targetType: resolvedTargetType,
          cattleId: resolvedCattleId,
          animalGroupId: resolvedGroupId,
          targetWeightKg,
          targetMilkL,
          items,
        };
        await updateConcentration.mutateAsync({ id: editId, dto });
        toast.success(t("updatedToast"));
      } else {
        const dto: CreateFeedConcentrationPayload = {
          kind: values.kind,
          name: values.name,
          durationDays,
          targetType: resolvedTargetType ?? "HERD",
          cattleId: resolvedCattleId,
          animalGroupId: resolvedGroupId,
          targetWeightKg,
          targetMilkL,
          items,
        };
        await createConcentration.mutateAsync(dto);
        toast.success(t("createdToast"));
      }
      form.reset({ kind, targetType: "INDIVIDUAL", items: [] });
      setStep(1);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("genericError"));
    }
  }

  return (
    <SheetContent
      showClose={false}
      onInteractOutside={(event) => {
        // This Sheet has no `SheetTrigger` (fully externally controlled by `open`/`onOpenChange`),
        // so Radix's non-modal `Dialog` (see `modal={false}` above) never has a legitimate trigger
        // to exempt when something refocuses after it closes. Opening from `concentration-card.tsx`'s
        // "⋯" `DropdownMenu`'s Edit item was flash-closing this Sheet immediately: the dropdown's own
        // close cycle returns focus to its trigger button, which non-modal Dialog's `onInteractOutside`
        // misread as a dismiss-worthy outside interaction (user report 2026-07-18, "edit modals are
        // not opening properly"). Swallow only that focus-return case — a real pointer-down/keydown
        // outside must still close us.
        if (event.detail.originalEvent.type === "focusin") event.preventDefault();
      }}
      className={cn(
        "inset-y-2.5 right-2.5 flex h-[calc(100vh-20px)] flex-col gap-0 rounded-[20px] border-2 border-border p-5 shadow-2xl transition-[left,max-width] duration-200",
        // Figma sizes Step 1 (`1065:35227`, a short form) as a narrow ~600px panel but Step 2
        // (`1065:35817`/`1065:35331`, the wide item table) spans almost the full content
        // width up to the sidebar — confirmed via `1065:35331`'s screenshot, which shows the panel
        // in context next to the real sidebar. Same one `<Sheet>`, width just changes with `step`.
        // `SheetContent`'s own `side="right"` variant sets `sm:max-w-sm` (`sheet.tsx`) — a plain
        // unprefixed `max-w-[...]` here doesn't reliably beat that in the cascade, so the `sm:`
        // variant must be overridden explicitly too (same fix `record-transaction-dialog.tsx` needed).
        step === 1
          ? "left-auto w-[calc(100%-20px)] max-w-[640px] sm:max-w-[640px]"
          : "left-2.5 w-auto max-w-none sm:max-w-none lg:left-[16.25rem]",
      )}
    >
      <div className="flex items-start justify-between pb-5">
        <SheetTitle className="text-xl font-bold text-foreground">
          {t(
            isTemplate
              ? isEdit
                ? "titleConcentrateEdit"
                : "titleConcentrate"
              : isEdit
                ? "titleTmrEdit"
                : "titleTmr",
          )}
        </SheetTitle>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label={t("close")}
          className="flex size-5 shrink-0 items-center justify-center text-foreground transition-opacity hover:opacity-70"
        >
          <ArrowRightToLine className="size-5" aria-hidden />
        </button>
      </div>
      <div className="border-t border-dashed border-border" />

      {isEdit && editDetail.isLoading ? (
        <div className="flex-1 overflow-y-auto px-1 py-4">
          <CardSkeleton lines={6} />
        </div>
      ) : (
      <form ref={formRef} onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-1 py-4">
          <div className="flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">{t("stepOf", { step, total: 2 })}</p>
            <StepProgress step={step} />
          </div>

          {step === 1 ? (
            <div className="flex flex-col gap-5">
              <LabeledInput id="name" label={t("feedName")} placeholder={t("feedNamePlaceholder")} {...form.register("name")} error={errText(form.formState.errors.name?.message)} />

              {!isTemplate ? (
                <>
                  <div className="flex h-12 gap-1 rounded-xl border border-border bg-muted p-1">
                    {feedTargetTypes.map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => {
                          form.setValue("targetType", value);
                          if (value !== "INDIVIDUAL") form.setValue("cattleId", undefined);
                          if (value !== "GROUP") form.setValue("groupId", undefined);
                        }}
                        className={cn(
                          "flex flex-1 items-center justify-center rounded-lg text-sm font-bold transition-colors",
                          targetType === value ? "bg-card text-primary shadow-xs" : "text-muted-foreground",
                        )}
                      >
                        {t(`targetType.${value}`)}
                      </button>
                    ))}
                  </div>

                  {targetType === "INDIVIDUAL" ? (
                    <Controller
                      control={form.control}
                      name="cattleId"
                      render={({ field }) => (
                        <div className="flex flex-col gap-1.5">
                          <p className="text-xs text-muted-foreground">{t("selectAnimal")}</p>
                          <CattlePicker value={field.value} onValueChange={(id) => field.onChange(id)} />
                        </div>
                      )}
                    />
                  ) : targetType === "GROUP" ? (
                    <Controller
                      control={form.control}
                      name="groupId"
                      render={({ field }) => (
                        <div className="flex flex-col gap-2">
                          <div className="flex flex-col gap-1.5">
                            <p className="text-xs text-muted-foreground">{t("selectGroup")}</p>
                            <Select value={field.value ?? ""} onValueChange={(id) => field.onChange(id)}>
                              <SelectTrigger className="w-full">
                                <SelectValue placeholder={t("selectGroup")} />
                              </SelectTrigger>
                              <SelectContent>
                                {(groups.data?.items ?? []).map((g) => (
                                  <SelectItem key={g.id} value={g.id}>
                                    {g.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          {field.value && groupResult ? (
                            <GroupTargetNote
                              memberCount={groupResult.group_member_count}
                              removed={groupResult.group_removed}
                              warning={groupResult.mixed_group_warning}
                            />
                          ) : null}
                        </div>
                      )}
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">{t("herdTargetHint")}</p>
                  )}

                  {form.formState.errors.cattleId ? (
                    <p className="-mt-3 text-sm text-destructive">{errText(form.formState.errors.cattleId.message)}</p>
                  ) : null}
                  {form.formState.errors.groupId ? (
                    <p className="-mt-3 text-sm text-destructive">{errText(form.formState.errors.groupId.message)}</p>
                  ) : null}

                  {/* Manual inputs shown only for HERD mode where no specific animal or group record exists */}
                  {targetType === "HERD" ? (
                    <div className="flex gap-4">
                      <LabeledInput
                        id="targetWeightKg"
                        type="number"
                        step="0.01"
                        min={1}
                        label={t("avgWeight")}
                        {...form.register("targetWeightKg", numberField)}
                      />
                      <LabeledInput
                        id="targetMilkL"
                        type="number"
                        step="0.01"
                        min={0}
                        label={t("avgMilkTarget")}
                        {...form.register("targetMilkL", numberField)}
                      />
                    </div>
                  ) : null}

                  {requirements ? (
                    <div className="flex flex-col gap-4 rounded-2xl border border-border bg-muted p-5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm text-muted-foreground">{t("estimatedRequirements")}</p>
                        {dataSource ? (
                          <p className="text-xs text-muted-foreground">
                            {t("dataSourceWeight")}: {t(`dataSource.${dataSource.weight}`)} ·{" "}
                            {t("dataSourceMilk")}: {t(`dataSource.${dataSource.milk_yield}`)}
                          </p>
                        ) : null}
                      </div>
                      {/* Phase 12.3 (2026-07-18): weight/milk fields no longer block Save once a real
                          target is picked — this warns instead, when the backend genuinely has no
                          usable record (and no manual override was typed) for one of the two
                          metrics, so the farmer knows the numbers above may be inaccurate. */}
                      {dataSource?.weight === "assumed_zero" || dataSource?.milk_yield === "assumed_zero" ? (
                        <p className="text-xs text-warning">{t("assumedZeroWarning")}</p>
                      ) : null}
                      <div className="grid grid-cols-5 gap-4 text-center">
                        <RequirementTile label={t("dm")} value={requirements.dmKg} unit={t("kgPerDay")} tone="foreground" />
                        <RequirementTile label={t("protein")} value={requirements.cpKg} unit={t("kgPerDay")} tone="info" />
                        <RequirementTile label={t("energy")} value={requirements.meMj} unit={t("mjPerDay")} tone="warning" />
                        <RequirementTile label={t("fat")} value={requirements.fatKg} unit={t("kgPerDay")} tone="warning" />
                        <RequirementTile label={t("fiber")} value={requirements.ndfKg} unit={t("kgPerDay")} tone="success" />
                      </div>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}

          {step === 2 ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4">
                <p className="text-base font-medium text-foreground">{t(isTemplate ? "concentrateMixer" : "totalMixedRation")}</p>
                <InventoryItemPicker
                  selectedIds={items.map((i) => i.feedItemId).filter((id): id is string => Boolean(id))}
                  onSelect={addItem}
                  onRemove={removeItem}
                />
              </div>

              {!isTemplate && items.length > 0 && !hasConcentrateLine ? (
                <p className="rounded-xl border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">{t("tmrNeedsConcentrate")}</p>
              ) : null}

              {items.length === 0 ? (
                <div className="flex h-24 items-center justify-center rounded-2xl border border-dashed border-border text-sm text-muted-foreground">
                  {t("noItemsYet")}
                </div>
              ) : (
                <>
                  <FeedMixtureTable
                    items={items}
                    effectiveById={effectiveById}
                    requirements={requirements}
                    cowCount={cowCount}
                    durationDays={form.watch("durationDays") ?? 1}
                    onDurationDaysChange={(days) => form.setValue("durationDays", days, { shouldDirty: true })}
                    showPerCow={!isTemplate}
                    onAmountChange={updateAmount}
                    onRemove={removeLine}
                  />
                  {!isTemplate ? (
                    <div className="flex flex-col items-end gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-lg"
                        onClick={handleNormalize}
                        disabled={!requirements}
                      >
                        {t("normalize")}
                      </Button>
                      {!requirements ? <p className="text-xs text-muted-foreground">{t("normalizeNeedsTarget")}</p> : null}
                    </div>
                  ) : null}
                  {!isTemplate && targetType === "HERD" ? (
                    <p className="text-xs text-muted-foreground">{t("perAverageCow")}</p>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </div>

        <div className="border-t border-dashed border-border" />
        <div className="flex gap-2 pt-5">
          <Button
            type="button"
            variant="secondary"
            className="h-[52px] flex-1 rounded-xl"
            onClick={() => (step === 1 ? onOpenChange(false) : setStep(1))}
            disabled={createConcentration.isPending || updateConcentration.isPending}
          >
            {step === 1 ? t("cancel") : t("previous")}
          </Button>
          {step === 1 ? (
            <Button key="next" type="button" className="h-[52px] flex-1 rounded-xl" onClick={goNext}>
              {t("next")}
            </Button>
          ) : (
            <Button
              key="save"
              type="submit"
              className="h-[52px] flex-1 rounded-xl"
              disabled={createConcentration.isPending || updateConcentration.isPending || items.length === 0}
            >
              {createConcentration.isPending || updateConcentration.isPending ? <Spinner /> : null}
              {t(isEdit ? "saveFeedEdit" : "saveFeed")}
            </Button>
          )}
        </div>
      </form>
      )}
    </SheetContent>
  );
}
