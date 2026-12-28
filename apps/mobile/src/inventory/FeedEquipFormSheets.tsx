/**
 * Add / Edit Feed Item and Add / Edit Equipment sheets (T-20261207-galib-05). Same anatomy as
 * MedicineFormSheet (merged galib-04, where nested pickers proved testable): SheetModal 0.88,
 * pinned title, scrollable body with px-4, sticky footer; SelectRow + OptionPickerSheet for
 * enums, UnitPickerSheet for units, DatePickerSheet (date-only) for the purchase date.
 *
 * Feed (ADR-026, T-20261219-galib-03): ONE Create Feed Item sheet, shared by Inventory and the feeding picker. Details,
 * the complete nutrition profile (short required block + collapsible "More nutrients"), a reference price and an
 * OPTIONAL opening stock that is off by default (the default creates a zero-stock item). Edit mode changes the details
 * and the reference price only; nutrition is its own sheet (`FeedNutritionSheet`) and stock goes through Adjust stock.
 * Equipment: name/stock/cost/date required; type/unit/asset/threshold/notes optional.
 * Neither category has an adjust-stock route over HTTP — no Adjust action exists for them.
 * Online-only writes; offline disables Save with the note (ADR-006 D6).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { StepperField } from '../components/forms/StepperField.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { DatePickerSheet } from '../components/picker/DatePickerSheet.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { CalendarIcon } from '../cattle/CattleIcons.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { NumberField } from './NumberField.tsx';
import { NutritionFields } from './NutritionFields.tsx';
import { NUTRIENT_KEYS, type NutrientKey } from './inventory-model.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FEED_CLASS_KEYS, EQUIPMENT_TYPE_KEYS, FEED_SUBTYPE_KEYS, type EquipmentRow, type FeedRow } from './inventory-model.ts';
import { OptionPickerSheet, SelectRow, UnitPickerSheet, type PickerOption } from './InventoryPickers.tsx';
import {
  EMPTY_EQUIPMENT_FORM,
  EMPTY_FEED_FORM,
  EQUIPMENT_TYPE_VALUES,
  FEED_CLASS_VALUES,
  FEED_SUBTYPE_VALUES,
  buildEquipmentPayload,
  buildFeedCreatePayload,
  buildFeedUpdatePayload,
  equipmentFormFromRow,
  feedFormFromRow,
  medicineErrorMessage,
  toUnitOptions,
  validateEquipmentForm,
  validateFeedForm,
  type EquipmentErrors,
  type EquipmentFormValues,
  type FeedErrors,
  type FeedFormValues,
  type UnitOption,
} from './feed-equip-write-model.ts';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';

type PickerKind = 'class' | 'subType' | 'unit' | 'purchaseDate' | null;

function useUnits(onOpen: boolean) {
  const { client } = useAuth();
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsLoaded, setUnitsLoaded] = useState(false);
  useEffect(() => {
    if (!onOpen || unitsLoaded || unitsLoading) return;
    setUnitsLoading(true);
    void client
      .get<unknown>('/inventory/units')
      .then((res) => {
        setUnits(toUnitOptions(res.data));
        setUnitsLoaded(true);
      })
      .catch(() => setUnitsLoaded(true))
      .finally(() => setUnitsLoading(false));
  }, [onOpen, unitsLoaded, unitsLoading, client]);
  return { units, unitsLoading };
}

/* ------------------------------------------------------------------ Feed */

export interface CreatedFeedItem {
  id: string;
  name: string;
}

export interface FeedFormSheetProps {
  visible: boolean;
  mode: 'create' | 'edit';
  initial?: FeedRow | null;
  onClose: () => void;
  /** `created` is set after a successful create (the id of the new item), so a picker can select it at once. */
  onSuccess: (message: string, created?: CreatedFeedItem) => void;
  /** Prefill the name (the search text of the picker the sheet was opened from). */
  initialName?: string;
}

function createdFrom(data: unknown, fallbackName: string): CreatedFeedItem | undefined {
  const rec = data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const id = rec && typeof rec.id === 'string' ? rec.id : null;
  if (!id) return undefined;
  return { id, name: typeof rec?.name === 'string' && rec.name ? rec.name : fallbackName };
}

export function FeedFormSheet({ visible, mode, initial, onClose, onSuccess, initialName }: FeedFormSheetProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const { client } = useAuth();
  const sync = useSync();
  const offline = sync.snapshot.state === 'offline';
  const { units, unitsLoading } = useUnits(visible);

  const bodyRef = useRef<ScrollViewInstance>(null);
  const [values, setValues] = useState<FeedFormValues>(EMPTY_FEED_FORM);
  const [errors, setErrors] = useState<FeedErrors>({});
  const [picker, setPicker] = useState<PickerKind>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitGuard = useRef(false); // synchronous: a double tap must not double-POST (LESSONS 2026-12-07)
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setValues(
      mode === 'edit' && initial ? feedFormFromRow(initial) : { ...EMPTY_FEED_FORM, name: initialName?.trim() ?? '' },
    );
    setErrors({});
    setFormError(null);
    setPicker(null);
  }, [visible, mode, initial, initialName]);

  const set = useCallback(<K extends keyof FeedFormValues>(key: K, value: FeedFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);
  const setNutrient = useCallback((key: NutrientKey, value: number | null) => {
    setValues((prev) => ({ ...prev, nutrition: { ...prev.nutrition, [key]: value } }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);

  const selectedUnit = units.find((u) => u.id === values.unitId) ?? null;
  const classOptions: PickerOption[] = FEED_CLASS_VALUES.map((value) => ({
    value,
    label: t(FEED_CLASS_KEYS[value] ?? FEED_CLASS_KEYS['OTHER']!),
  }));
  const subTypeOptions: PickerOption[] = FEED_SUBTYPE_VALUES.map((value) => ({
    value,
    label: t(FEED_SUBTYPE_KEYS[value] ?? FEED_SUBTYPE_KEYS['OTHER']!),
  }));

  const submit = async () => {
    if (submitGuard.current) return;
    // Edit mode never sends nutrition (own sheet), so only the create flow checks it.
    const errs = validateFeedForm(values, t);
    if (mode === 'edit') for (const key of NUTRIENT_KEYS) delete errs[key];
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      // A failed submit whose only feedback is a field error below the fold reads as an unresponsive button.
      setFormError(t('inventory.form.fixErrors'));
      bodyRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    submitGuard.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      if (mode === 'create') {
        const res = await client.post<unknown>('/inventory/feed-items', buildFeedCreatePayload(values));
        onSuccess(t('inventory.form.createdFeed'), createdFrom(res.data, values.name.trim()));
      } else {
        await client.patch(`/inventory/feed-items/${initial?.id ?? ''}`, buildFeedUpdatePayload(values));
        onSuccess(t('inventory.form.savedFeed'));
      }
    } catch (error) {
      setFormError(medicineErrorMessage(error, { conflict: t('inventory.form.conflict'), fallback: t('inventory.form.feedFailed') }));
    } finally {
      submitGuard.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-feed-form" heightFraction={0.92} scrollable={false}>
        <View style={{ flex: 1, gap: tokens.spacing.md }}>
          <SheetTitle>{t(mode === 'create' ? 'inventory.form.addFeedTitle' : 'inventory.form.editFeedTitle')}</SheetTitle>
          {formError ? (
            <Text role="label" color="destructiveText" testID="inventory-feed-form-error">
              {formError}
            </Text>
          ) : null}
          <KeyboardScrollView
            ref={bodyRef}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md }}
            keyboardShouldPersistTaps="handled"
          >
            <Text role="label" weight="semibold">
              {t('inventory.form.sectionDetails')}
            </Text>
            <TextField label={t('inventory.form.name')} value={values.name} onChangeText={(v) => set('name', v)} error={errors.name} autoCapitalize="none" testID="inventory-feed-field-name" />
            <SelectRow label={t('inventory.form.feedClassLabel')} value={values.feedClass ? t(FEED_CLASS_KEYS[values.feedClass] ?? FEED_CLASS_KEYS['OTHER']!) : null} placeholder={t('inventory.form.feedClassLabel')} error={errors.feedClass} onPress={() => setPicker('class')} testID="inventory-feed-field-class" />
            <SelectRow label={t('inventory.form.unit')} value={selectedUnit ? `${selectedUnit.symbol} — ${selectedUnit.name}` : null} placeholder={t('inventory.form.selectUnit')} error={errors.unitId} onPress={() => setPicker('unit')} testID="inventory-feed-field-unit" />
            {mode === 'create' ? (
              <NutritionFields value={values.nutrition} onChange={setNutrient} errors={errors} testIDPrefix="inventory-feed-field" />
            ) : null}

            <Text role="label" weight="semibold">
              {t('inventory.form.sectionPrice')}
            </Text>
            <NumberField label={t('inventory.form.referencePrice')} value={values.defaultCostPerUnit} onChange={(v) => set('defaultCostPerUnit', v)} hint={t('inventory.form.referencePriceHint')} error={errors.defaultCostPerUnit} optional testID="inventory-feed-field-price" />

            {mode === 'create' ? (
              <>
                <PressableSurface
                  accessibilityRole="switch"
                  accessibilityState={{ checked: values.openingStock }}
                  accessibilityLabel={t('inventory.form.openingStock')}
                  pressedStyle="overlay"
                  onPress={() => set('openingStock', !values.openingStock)}
                  testID="inventory-feed-field-opening-toggle"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: tokens.spacing.sm,
                    minHeight: tokens.touchTarget.min,
                    paddingHorizontal: tokens.spacing.sm,
                    paddingVertical: tokens.spacing.xs,
                    borderRadius: tokens.radius.md,
                    borderWidth: 1,
                    borderColor: values.openingStock ? colors.primary : colors.border,
                    backgroundColor: colors.card,
                  }}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text role="label" weight="semibold">
                      {t('inventory.form.openingStock')}
                    </Text>
                    <Text role="caption" color="mutedForeground">
                      {t('inventory.form.openingStockHint')}
                    </Text>
                  </View>
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: tokens.radius.sm,
                      borderWidth: 2,
                      borderColor: values.openingStock ? colors.primary : colors.inputBorder,
                      backgroundColor: values.openingStock ? colors.primary : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {values.openingStock ? <Glyph name="check" size={16} color="primaryForeground" /> : null}
                  </View>
                </PressableSurface>
                {values.openingStock ? (
                  <>
                    <NumberField label={t('inventory.form.openingQuantity')} value={values.openingQuantity} onChange={(v) => set('openingQuantity', v)} unit={selectedUnit?.symbol} error={errors.openingQuantity} testID="inventory-feed-field-stock" />
                    <NumberField label={t('inventory.field.costPerUnit')} value={values.openingCostPerUnit} onChange={(v) => set('openingCostPerUnit', v)} error={errors.openingCostPerUnit} testID="inventory-feed-field-cost" />
                    <FormDateRow label={t('inventory.form.purchaseDate')} value={values.purchaseDate} error={errors.purchaseDate} onPress={() => setPicker('purchaseDate')} testID="inventory-feed-field-date" />
                    <TextField label={t('inventory.form.batchCode')} value={values.batchCode} onChangeText={(v) => set('batchCode', v)} optional autoCapitalize="none" testID="inventory-feed-field-batch" />
                  </>
                ) : null}
              </>
            ) : null}
            <Text role="label" weight="semibold">
              {t('inventory.form.sectionMore')}
            </Text>
            <SelectRow label={t('inventory.form.feedSubTypeLabel')} value={values.feedSubType ? t(FEED_SUBTYPE_KEYS[values.feedSubType] ?? FEED_SUBTYPE_KEYS['OTHER']!) : null} placeholder={t('inventory.form.selectFeedSubType')} error={undefined} onPress={() => setPicker('subType')} testID="inventory-feed-field-subtype" />
            <NumberField label={t('inventory.form.kgPerUnit')} value={values.kgPerUnit} onChange={(v) => set('kgPerUnit', v)} error={errors.kgPerUnit} optional testID="inventory-feed-field-kg" />
            <NumberField label={t('inventory.form.lowStockThreshold')} value={values.lowStockThreshold} onChange={(v) => set('lowStockThreshold', v)} error={errors.lowStockThreshold} optional testID="inventory-feed-field-threshold" />
            <NumberField label={t('inventory.form.moisturePct')} value={values.moisturePct} onChange={(v) => set('moisturePct', v)} decimals={1} error={errors.moisturePct} optional testID="inventory-feed-field-moisture" />
            <TextField label={t('inventory.field.supplier')} value={values.supplier} onChangeText={(v) => set('supplier', v)} optional autoCapitalize="none" testID="inventory-feed-field-supplier" />
            <TextField label={t('inventory.field.notes')} value={values.notes} onChangeText={(v) => set('notes', v)} optional multiline autoCapitalize="none" testID="inventory-feed-field-notes" />

          </KeyboardScrollView>
          {/* Pinned footer: never scrolls with the form. */}
          <View style={{ gap: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
            {offline ? (
              <Text role="caption" color="warningText" testID="inventory-feed-form-offline-note">
                {t('inventory.form.offlineDisabled')}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Button label={t('inventory.form.cancel')} variant="secondary" size="lg" onPress={onClose} testID="inventory-feed-form-cancel" />
              </View>
              <View style={{ flex: 1 }}>
                <Button label={submitting ? t('inventory.form.saving') : t(mode === 'create' ? 'inventory.form.create' : 'inventory.form.save')} variant="primary" size="lg" loading={submitting} disabled={offline} onPress={() => void submit()} testID="inventory-feed-form-save" />
              </View>
            </View>
          </View>
        </View>
      </SheetModal>
      <OptionPickerSheet visible={picker === 'class'} title={t('inventory.form.feedClassLabel')} options={classOptions} value={values.feedClass} onSelect={(v) => set('feedClass', v)} onClose={() => setPicker(null)} testID="inventory-feed-picker-class" />
      <OptionPickerSheet visible={picker === 'subType'} title={t('inventory.form.selectFeedSubType')} options={subTypeOptions} value={values.feedSubType} onSelect={(v) => set('feedSubType', v)} onClose={() => setPicker(null)} testID="inventory-feed-picker-subtype" />
      <UnitPickerSheet visible={picker === 'unit'} title={t('inventory.form.selectUnit')} loading={unitsLoading} units={units} emptyLabel={t('inventory.form.unitsEmpty')} loadingLabel={t('inventory.form.unitsLoading')} onSelect={(unit) => set('unitId', unit.id)} onClose={() => setPicker(null)} />
      <DatePickerSheet visible={picker === 'purchaseDate'} mode="single" value={values.purchaseDate || null} onClose={() => setPicker(null)} onConfirmSingle={(d) => { if (d) set('purchaseDate', d); setPicker(null); }} />
    </>
  );
}

/* ------------------------------------------------------------------ Equipment */

type EquipPickerKind = 'type' | 'unit' | 'purchaseDate' | null;

export interface EquipmentFormSheetProps {
  visible: boolean;
  mode: 'create' | 'edit';
  initial?: EquipmentRow | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function EquipmentFormSheet({ visible, mode, initial, onClose, onSuccess }: EquipmentFormSheetProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const { client } = useAuth();
  const sync = useSync();
  const offline = sync.snapshot.state === 'offline';
  const { units, unitsLoading } = useUnits(visible);

  const bodyRef = useRef<ScrollViewInstance>(null);
  const [values, setValues] = useState<EquipmentFormValues>(EMPTY_EQUIPMENT_FORM);
  const [errors, setErrors] = useState<EquipmentErrors>({});
  const [picker, setPicker] = useState<EquipPickerKind>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setValues(mode === 'edit' && initial ? equipmentFormFromRow(initial) : EMPTY_EQUIPMENT_FORM);
    setErrors({});
    setFormError(null);
    setPicker(null);
  }, [visible, mode, initial]);

  const set = useCallback(<K extends keyof EquipmentFormValues>(key: K, value: EquipmentFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);

  const selectedUnit = units.find((u) => u.id === values.unitId) ?? null;
  const typeOptions: PickerOption[] = EQUIPMENT_TYPE_VALUES.map((value) => ({
    value,
    label: t(EQUIPMENT_TYPE_KEYS[value] ?? EQUIPMENT_TYPE_KEYS['OTHER']!),
  }));

  const submit = async () => {
    const errs = validateEquipmentForm(values, t);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      // Same visible-failure contract as the feed form (see the device-findings note above).
      setFormError(t('inventory.form.fixErrors'));
      bodyRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setSubmitting(true);
    setFormError(null);
    const payload = buildEquipmentPayload(values);
    try {
      if (mode === 'create') await client.post('/inventory/equipment', payload);
      else await client.patch(`/inventory/equipment/${initial?.id ?? ''}`, payload);
      onSuccess(t('inventory.form.savedEquipment'));
    } catch (error) {
      setFormError(medicineErrorMessage(error, { conflict: t('inventory.form.conflict'), fallback: t('inventory.form.equipmentFailed') }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-equipment-form" heightFraction={0.88} scrollable={false}>
        <View style={{ flex: 1, gap: tokens.spacing.md }}>
          <SheetTitle>{t(mode === 'create' ? 'inventory.form.addEquipmentTitle' : 'inventory.form.editEquipmentTitle')}</SheetTitle>
          {formError ? (
            <Text role="label" color="destructiveText" testID="inventory-equipment-form-error">
              {formError}
            </Text>
          ) : null}
          <KeyboardScrollView
            ref={bodyRef}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md }}
            keyboardShouldPersistTaps="handled"
          >
            <TextField label={t('inventory.form.name')} value={values.name} onChangeText={(v) => set('name', v)} error={errors.name} autoCapitalize="none" testID="inventory-equipment-field-name" />
            <StepperField label={t('inventory.field.stock')} value={values.currentStock} onChange={(v) => set('currentStock', v)} min={0} step={1} decimals={2} unit={selectedUnit?.symbol} error={errors.currentStock} testID="inventory-equipment-field-stock" />
            <StepperField label={t('inventory.field.costPerUnit')} value={values.costPerUnit} onChange={(v) => set('costPerUnit', v)} min={0} step={1} decimals={2} error={errors.costPerUnit} testID="inventory-equipment-field-cost" />
            <FormDateRow label={t('inventory.form.purchaseDate')} value={values.purchaseDate} error={errors.purchaseDate} onPress={() => setPicker('purchaseDate')} testID="inventory-equipment-field-date" />
            <SelectRow label={t('inventory.filters.equipmentType')} value={values.type ? t(EQUIPMENT_TYPE_KEYS[values.type] ?? EQUIPMENT_TYPE_KEYS['OTHER']!) : null} placeholder={t('inventory.filters.equipmentType')} error={undefined} onPress={() => setPicker('type')} testID="inventory-equipment-field-type" />
            <SelectRow label={t('inventory.form.unit')} value={selectedUnit ? `${selectedUnit.symbol} — ${selectedUnit.name}` : null} placeholder={t('inventory.form.selectUnit')} error={undefined} onPress={() => setPicker('unit')} testID="inventory-equipment-field-unit" />
            <TextField label={t('inventory.field.assetId')} value={values.assetId} onChangeText={(v) => set('assetId', v)} optional autoCapitalize="none" testID="inventory-equipment-field-asset" />
            <StepperField label={t('inventory.form.lowStockThreshold')} value={values.lowStockThreshold} onChange={(v) => set('lowStockThreshold', v)} min={0} step={1} decimals={2} error={errors.lowStockThreshold} testID="inventory-equipment-field-threshold" />
            <TextField label={t('inventory.field.notes')} value={values.notes} onChangeText={(v) => set('notes', v)} optional multiline autoCapitalize="none" testID="inventory-equipment-field-notes" />
          </KeyboardScrollView>
          <View style={{ gap: tokens.spacing.sm }}>
            {offline ? (
              <Text role="caption" color="warningText" testID="inventory-equipment-form-offline-note">
                {t('inventory.form.offlineDisabled')}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              {/* Equal-width buttons filling the row (owner UX decision, galib-02). */}
              <View style={{ flex: 1 }}>
                <Button label={t('inventory.form.cancel')} variant="secondary" size="lg" onPress={onClose} testID="inventory-equipment-form-cancel" />
              </View>
              <View style={{ flex: 1 }}>
                <Button label={submitting ? t('inventory.form.saving') : t('inventory.form.save')} variant="primary" size="lg" loading={submitting} disabled={offline} onPress={() => void submit()} testID="inventory-equipment-form-save" />
              </View>
            </View>
          </View>
        </View>
      </SheetModal>
      <OptionPickerSheet visible={picker === 'type'} title={t('inventory.filters.equipmentType')} options={typeOptions} value={values.type} onSelect={(v) => set('type', v)} onClose={() => setPicker(null)} testID="inventory-equipment-picker-type" />
      <UnitPickerSheet visible={picker === 'unit'} title={t('inventory.form.selectUnit')} loading={unitsLoading} units={units} emptyLabel={t('inventory.form.unitsEmpty')} loadingLabel={t('inventory.form.unitsLoading')} onSelect={(unit) => set('unitId', unit.id)} onClose={() => setPicker(null)} />
      <DatePickerSheet visible={picker === 'purchaseDate'} mode="single" value={values.purchaseDate || null} onClose={() => setPicker(null)} onConfirmSingle={(d) => { if (d) set('purchaseDate', d); setPicker(null); }} />
    </>
  );
}

/** Shared date trigger row (same feel as the medicine form). */
function FormDateRow({
  label,
  value,
  error,
  onPress,
  testID,
}: {
  label: string;
  value: string;
  error?: string;
  onPress: () => void;
  testID: string;
}) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  return (
    <View style={{ gap: tokens.spacing.xs }}>
      <Text role="label" color="mutedForeground">
        {label}
      </Text>
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={label}
        pressedStyle="overlay"
        onPress={onPress}
        testID={testID}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: tokens.spacing.sm,
          minHeight: tokens.touchTarget.min,
          paddingHorizontal: tokens.spacing.sm,
          borderRadius: tokens.radius.md,
          borderWidth: 1,
          borderColor: error ? colors.destructive : colors.border,
          backgroundColor: colors.card,
        }}
      >
        <Text role="body" color={value ? 'foreground' : 'mutedForeground'}>
          {value || t('inventory.form.dateNotSet')}
        </Text>
        <CalendarIcon size={18} color={colors.mutedForeground} />
      </PressableSurface>
      {error ? (
        <Text role="caption" color="destructiveText">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
