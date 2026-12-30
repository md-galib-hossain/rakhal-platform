/**
 * Add / Edit Medicine sheet (T-20261207-galib-04). One form, two modes — mirrors the Animal
 * page's AddAnimalModal treatment (SheetModal heightFraction 0.88, scrollable={false}, pinned
 * title + sticky footer, body paddingHorizontal 4 so focus rings are never cut; TextField /
 * StepperField / ChipGroup sheets; date-only DatePickerSheet).
 *
 * Submit sends ONLY CreateMedicineDto/UpdateMedicineDto fields through `useAuth().client`
 * (whitelist pipe). Writes are ONLINE-ONLY (ADR-006 D6): while the sync snapshot says offline
 * the Save button is disabled with an explicit message; nothing is ever enqueued.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { StepperField } from '../components/forms/StepperField.tsx';
import { AMOUNT_STEP, isWeightOrLitre } from '../components/forms/Stepped.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { DatePickerSheet } from '../components/picker/DatePickerSheet.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { CalendarIcon } from '../cattle/CattleIcons.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { MEDICINE_CATEGORY_KEYS, MEDICINE_TYPE_KEYS, type MedicineRow } from './inventory-model.ts';
import { OptionPickerSheet, SelectRow, UnitPickerSheet, type PickerOption } from './InventoryPickers.tsx';
import {
  EMPTY_MEDICINE_FORM,
  MEDICINE_CATEGORY_VALUES,
  MEDICINE_TYPE_VALUES,
  buildMedicinePayload,
  medicineErrorMessage,
  medicineFormFromRow,
  toUnitOptions,
  validateMedicineForm,
  type MedicineErrors,
  type MedicineFormValues,
  type UnitOption,
} from './medicine-write-model.ts';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';

export interface MedicineFormSheetProps {
  visible: boolean;
  mode: 'create' | 'edit';
  /** The row being edited (ignored in create mode). */
  initial?: MedicineRow | null;
  onClose: () => void;
  /** Called after a successful POST/PATCH with the translated success message. */
  onSuccess: (message: string) => void;
}

type PickerKind = 'type' | 'category' | 'unit' | 'purchaseDate' | 'expiryDate' | null;

export function MedicineFormSheet({ visible, mode, initial, onClose, onSuccess }: MedicineFormSheetProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const { client } = useAuth();
  const sync = useSync();
  // Writes are online-only (ADR-006 D6): offline disables the submit with a clear message —
  // nothing is ever queued to the outbox.
  const offline = sync.snapshot.state === 'offline';

  const bodyRef = useRef<ScrollViewInstance>(null);
  const [values, setValues] = useState<MedicineFormValues>(EMPTY_MEDICINE_FORM);
  const [errors, setErrors] = useState<MedicineErrors>({});
  const [picker, setPicker] = useState<PickerKind>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsLoaded, setUnitsLoaded] = useState(false);

  // (Re)initialise every time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setValues(mode === 'edit' && initial ? medicineFormFromRow(initial) : EMPTY_MEDICINE_FORM);
    setErrors({});
    setFormError(null);
    setPicker(null);
  }, [visible, mode, initial]);

  // Units load once per mount on first open (system + farm rows from the API).
  const loadUnits = useCallback(() => {
    if (unitsLoaded || unitsLoading) return;
    setUnitsLoading(true);
    void client
      .get<unknown>('/inventory/units')
      .then((res) => {
        setUnits(toUnitOptions(res.data));
        setUnitsLoaded(true);
      })
      .catch(() => {
        setUnitsLoaded(true);
      })
      .finally(() => setUnitsLoading(false));
  }, [client, unitsLoaded, unitsLoading]);

  useEffect(() => {
    if (visible) loadUnits();
  }, [visible, loadUnits]);

  const set = useCallback(<K extends keyof MedicineFormValues>(key: K, value: MedicineFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);

  const selectedUnit = units.find((u) => u.id === values.unitId) ?? null;
  const typeLabel = values.type ? t(MEDICINE_TYPE_KEYS[values.type] ?? MEDICINE_TYPE_KEYS['OTHER']!) : null;
  const categoryLabel = values.category ? t(MEDICINE_CATEGORY_KEYS[values.category] ?? MEDICINE_CATEGORY_KEYS['OTHER']!) : null;

  const typeOptions: PickerOption[] = MEDICINE_TYPE_VALUES.map((value) => ({
    value,
    label: t(MEDICINE_TYPE_KEYS[value] ?? MEDICINE_TYPE_KEYS['OTHER']!),
  }));
  const categoryOptions: PickerOption[] = MEDICINE_CATEGORY_VALUES.map((value) => ({
    value,
    label: t(MEDICINE_CATEGORY_KEYS[value] ?? MEDICINE_CATEGORY_KEYS['OTHER']!),
  }));

  const submit = async () => {
    const errs = validateMedicineForm(values, t);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      // Visible failure even when the offending field is below the scroll fold (device finding,
      // T-20261207-galib-05 review) — same contract as the feed/equipment forms.
      setFormError(t('inventory.form.fixErrors'));
      bodyRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setSubmitting(true);
    setFormError(null);
    const payload = buildMedicinePayload(values);
    try {
      if (mode === 'create') await client.post('/inventory/medicines', payload);
      else await client.patch(`/inventory/medicines/${initial?.id ?? ''}`, payload);
      onSuccess(t('inventory.form.saved'));
    } catch (error) {
      setFormError(
        medicineErrorMessage(error, {
          conflict: t('inventory.form.conflict'),
          fallback: t(mode === 'create' ? 'inventory.form.createFailed' : 'inventory.form.updateFailed'),
        }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-medicine-form" heightFraction={0.88} scrollable={false}>
        <View style={{ flex: 1, gap: tokens.spacing.md }}>
          <SheetTitle>{t(mode === 'create' ? 'inventory.form.addTitle' : 'inventory.form.editTitle')}</SheetTitle>
          {formError ? (
            <Text role="label" color="destructiveText" testID="inventory-form-error">
              {formError}
            </Text>
          ) : null}
          <KeyboardScrollView
            ref={bodyRef}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md }}
            keyboardShouldPersistTaps="handled"
          >
            <TextField
              label={t('inventory.form.name')}
              value={values.name}
              onChangeText={(v) => set('name', v)}
              error={errors.name}
              autoCapitalize="none"
              testID="inventory-field-name"
            />
            <SelectRow
              label={t('inventory.form.type')}
              value={typeLabel}
              placeholder={t('inventory.form.selectType')}
              error={errors.type}
              onPress={() => setPicker('type')}
              testID="inventory-field-type"
            />
            <SelectRow
              label={t('inventory.form.category')}
              value={categoryLabel}
              placeholder={t('inventory.form.selectCategory')}
              error={errors.category}
              onPress={() => setPicker('category')}
              testID="inventory-field-category"
            />
            <SelectRow
              label={t('inventory.form.unit')}
              value={selectedUnit ? `${selectedUnit.symbol} — ${selectedUnit.name}` : values.unitId ? values.unitId : null}
              placeholder={t('inventory.form.selectUnit')}
              error={errors.unitId}
              onPress={() => setPicker('unit')}
              testID="inventory-field-unit"
            />
            <StepperField
              label={t('inventory.field.stock')}
              value={values.currentStock}
              onChange={(v) => set('currentStock', v)}
              min={0}
              step={isWeightOrLitre(selectedUnit?.symbol) ? AMOUNT_STEP : 1}
              decimals={2}
              unit={selectedUnit?.symbol}
              error={errors.currentStock}
              testID="inventory-field-stock"
            />
            <StepperField
              label={t('inventory.field.costPerUnit')}
              value={values.costPerUnit}
              onChange={(v) => set('costPerUnit', v)}
              min={0}
              step={1}
              decimals={2}
              error={errors.costPerUnit}
              testID="inventory-field-cost"
            />
            <DateRow
              label={t('inventory.field.received')}
              value={values.purchaseDate}
              error={errors.purchaseDate}
              onPress={() => setPicker('purchaseDate')}
              testID="inventory-field-purchase-date"
            />
            <DateRow
              label={t('inventory.field.expiry')}
              value={values.expiryDate}
              error={errors.expiryDate}
              onPress={() => setPicker('expiryDate')}
              testID="inventory-field-expiry-date"
            />
            <StepperField
              label={t('inventory.form.lowStockThreshold')}
              value={values.lowStockThreshold}
              onChange={(v) => set('lowStockThreshold', v)}
              min={0}
              step={1}
              decimals={2}
              error={errors.lowStockThreshold}
              testID="inventory-field-threshold"
            />
            <StepperField
              label={t('inventory.form.milkWithdrawalDays')}
              value={values.milkWithdrawalDays}
              onChange={(v) => set('milkWithdrawalDays', v)}
              min={0}
              step={1}
              decimals={0}
              error={errors.milkWithdrawalDays}
              testID="inventory-field-milk-days"
            />
            <StepperField
              label={t('inventory.form.meatWithdrawalDays')}
              value={values.meatWithdrawalDays}
              onChange={(v) => set('meatWithdrawalDays', v)}
              min={0}
              step={1}
              decimals={0}
              error={errors.meatWithdrawalDays}
              testID="inventory-field-meat-days"
            />
            <TextField
              label={t('inventory.field.manufacturer')}
              value={values.manufacturer}
              onChangeText={(v) => set('manufacturer', v)}
              optional
              autoCapitalize="none"
              testID="inventory-field-manufacturer"
            />
            <TextField
              label={t('inventory.form.batchId')}
              value={values.batchId}
              onChangeText={(v) => set('batchId', v)}
              optional
              autoCapitalize="none"
              testID="inventory-field-batch"
            />
            <TextField
              label={t('inventory.field.notes')}
              value={values.notes}
              onChangeText={(v) => set('notes', v)}
              optional
              multiline
              autoCapitalize="none"
              testID="inventory-field-notes"
            />
          </KeyboardScrollView>
          <View style={{ gap: tokens.spacing.sm }}>
            {offline ? (
              <Text role="caption" color="warningText" testID="inventory-form-offline-note">
                {t('inventory.form.offlineDisabled')}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              {/* Equal-width buttons filling the row (owner UX decision, galib-02). */}
              <View style={{ flex: 1 }}>
                <Button label={t('inventory.form.cancel')} variant="secondary" size="lg" onPress={onClose} testID="inventory-form-cancel" />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={submitting ? t('inventory.form.saving') : t('inventory.form.save')}
                  variant="primary"
                  size="lg"
                  loading={submitting}
                  disabled={offline}
                  onPress={() => void submit()}
                  testID="inventory-form-save"
                />
              </View>
            </View>
          </View>
        </View>
      </SheetModal>

      <OptionPickerSheet
        visible={picker === 'type'}
        title={t('inventory.form.selectType')}
        options={typeOptions}
        value={values.type}
        onSelect={(v) => set('type', v)}
        onClose={() => setPicker(null)}
        testID="inventory-picker-type"
      />
      <OptionPickerSheet
        visible={picker === 'category'}
        title={t('inventory.form.selectCategory')}
        options={categoryOptions}
        value={values.category}
        onSelect={(v) => set('category', v)}
        onClose={() => setPicker(null)}
        testID="inventory-picker-category"
      />
      <UnitPickerSheet
        visible={picker === 'unit'}
        title={t('inventory.form.selectUnit')}
        loading={unitsLoading}
        units={units}
        emptyLabel={t('inventory.form.unitsEmpty')}
        loadingLabel={t('inventory.form.unitsLoading')}
        onSelect={(unit) => set('unitId', unit.id)}
        onClose={() => setPicker(null)}
      />
      <DatePickerSheet
        visible={picker === 'purchaseDate'}
        mode="single"
        value={values.purchaseDate || null}
        onClose={() => setPicker(null)}
        onConfirmSingle={(d) => {
          if (d) set('purchaseDate', d);
          setPicker(null);
        }}
      />
      <DatePickerSheet
        visible={picker === 'expiryDate'}
        mode="single"
        value={values.expiryDate || null}
        minDate={values.purchaseDate || undefined}
        onClose={() => setPicker(null)}
        onConfirmSingle={(d) => {
          if (d) set('expiryDate', d);
          setPicker(null);
        }}
      />
    </>
  );
}

/** Date trigger (label + calendar glyph) matching the SelectRow feel. */
function DateRow({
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
