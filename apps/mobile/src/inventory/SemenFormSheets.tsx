/**
 * Add / Edit Semen Tank and Add / Edit Straw Batch sheets (T-20261207-galib-06).
 * Same proven anatomy as the medicine/feed/equipment forms: SheetModal 0.88, pinned title,
 * px-4 scroll body, sticky footer, pinned error summary on invalid submit (the galib-05
 * validation-visibility contract), online-only writes (offline disables Save with the note).
 * Date-free — no DTO field is a date. The batch form's tank picker is a row sheet over the
 * already-loaded tanks plus an explicit "No tank" row (edit un-assigns via tankId: null).
 * T-20261208-galib-07: canister/goblet are slot pickers ("C1".."Cn"/"G1".."Gn") when the selected
 * tank declares numCanisters/numGoblets, with an explicit no-placement row; a stored value that
 * does not fit the declared slots (or a tank without declared counts) falls back to the free-text
 * field, with an out-of-slots hint — no silent data loss. The cost field shows the ৳ prefix.
 * T-20261208-galib-08: with NO tank selected the placement fields are NOT free text — they render
 * as locked, disabled-looking select rows with a muted "pick a tank first" hint (the physical
 * model needs the tank before slots make sense); the tank field carries the same hint.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { StepperField } from '../components/forms/StepperField.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import type { SemenBatchRow, SemenTankRow } from './inventory-model.ts';
import { ListPickerSheet, OptionPickerSheet, SelectRow, type PickerOption } from './InventoryPickers.tsx';
import {
  EMPTY_BATCH_FORM,
  EMPTY_TANK_FORM,
  NO_TANK,
  SEMEN_TYPE_VALUES,
  TARGET_SEX_VALUES,
  batchFormFromRow,
  buildBatchPayload,
  buildTankPayload,
  medicineErrorMessage,
  placementFieldState,
  slotLabel,
  tankFormFromRow,
  validateBatchForm,
  validateTankForm,
  type BatchErrors,
  type BatchFormValues,
  type PlacementFieldKind,
  type PlacementFieldState,
  type TankErrors,
  type TankFormValues,
  type TankPickOption,
} from './semen-write-model.ts';
import { canisterSlotOptions, gobletSlotOptions } from './semen-storage.ts';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';

/* ------------------------------------------------------------------ tank */

export interface TankFormSheetProps {
  visible: boolean;
  mode: 'create' | 'edit';
  initial?: SemenTankRow | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function TankFormSheet({ visible, mode, initial, onClose, onSuccess }: TankFormSheetProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const { client } = useAuth();
  const sync = useSync();
  const offline = sync.snapshot.state === 'offline';
  const bodyRef = useRef<ScrollViewInstance>(null);
  const [values, setValues] = useState<TankFormValues>(EMPTY_TANK_FORM);
  const [errors, setErrors] = useState<TankErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setValues(mode === 'edit' && initial ? tankFormFromRow(initial) : EMPTY_TANK_FORM);
    setErrors({});
    setFormError(null);
  }, [visible, mode, initial]);

  const set = useCallback(<K extends keyof TankFormValues>(key: K, value: TankFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);

  const submit = async () => {
    const errs = validateTankForm(values, t);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setFormError(t('inventory.form.fixErrors'));
      bodyRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      if (mode === 'create') await client.post('/inventory/semen/tanks', buildTankPayload(values));
      else await client.patch(`/inventory/semen/tanks/${initial?.id ?? ''}`, buildTankPayload(values));
      onSuccess(t('inventory.semen.form.savedTank'));
    } catch (error) {
      setFormError(medicineErrorMessage(error, { conflict: t('inventory.form.conflict'), fallback: t('inventory.semen.form.tankFailed') }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-tank-form" heightFraction={0.88} scrollable={false}>
      <View style={{ flex: 1, gap: tokens.spacing.md }}>
        <SheetTitle>{t(mode === 'create' ? 'inventory.semen.form.addTankTitle' : 'inventory.semen.form.editTankTitle')}</SheetTitle>
        {formError ? (
          <Text role="label" color="destructiveText" testID="inventory-tank-form-error">
            {formError}
          </Text>
        ) : null}
        <KeyboardScrollView
          ref={bodyRef}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md }}
          keyboardShouldPersistTaps="handled"
        >
          <TextField label={t('inventory.form.name')} value={values.name} onChangeText={(v) => set('name', v)} error={errors.name} autoCapitalize="none" testID="inventory-tank-field-name" />
          <StepperField label={t('inventory.semen.form.strawCapacity')} value={values.strawCapacity} onChange={(v) => set('strawCapacity', v)} min={1} step={10} decimals={0} error={errors.strawCapacity} testID="inventory-tank-field-capacity" />
          <TextField label={t('inventory.semen.form.modelManufacturer')} value={values.modelManufacturer} onChangeText={(v) => set('modelManufacturer', v)} optional autoCapitalize="none" testID="inventory-tank-field-model" />
          <TextField label={t('inventory.semen.form.storageLocation')} value={values.storageLocation} onChangeText={(v) => set('storageLocation', v)} optional autoCapitalize="none" testID="inventory-tank-field-location" />
          <StepperField label={t('inventory.semen.form.numCanisters')} value={values.numCanisters} onChange={(v) => set('numCanisters', v)} min={0} step={1} decimals={0} error={errors.numCanisters} testID="inventory-tank-field-canisters" />
          <StepperField label={t('inventory.semen.form.numCanes')} value={values.numCanes} onChange={(v) => set('numCanes', v)} min={0} step={1} decimals={0} error={errors.numCanes} testID="inventory-tank-field-canes" />
          <StepperField label={t('inventory.semen.form.numGoblets')} value={values.numGoblets} onChange={(v) => set('numGoblets', v)} min={0} step={1} decimals={0} error={errors.numGoblets} testID="inventory-tank-field-goblets" />
        </KeyboardScrollView>
        <View style={{ gap: tokens.spacing.sm }}>
          {offline ? (
            <Text role="caption" color="warningText" testID="inventory-tank-form-offline-note">
              {t('inventory.form.offlineDisabled')}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
            {/* Equal-width buttons filling the row (owner UX decision, galib-02). */}
            <View style={{ flex: 1 }}>
              <Button label={t('inventory.form.cancel')} variant="secondary" size="lg" onPress={onClose} testID="inventory-tank-form-cancel" />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={submitting ? t('inventory.form.saving') : t('inventory.form.save')} variant="primary" size="lg" loading={submitting} disabled={offline} onPress={() => void submit()} testID="inventory-tank-form-save" />
            </View>
          </View>
        </View>
      </View>
    </SheetModal>
  );
}

/* ------------------------------------------------------------------ batch */

type BatchPickerKind = 'tank' | 'semenType' | 'targetSex' | 'canister' | 'goblet' | null;

/**
 * One canister/goblet field of the batch form (T-20261208-galib-07): a slot picker over the
 * selected tank's DECLARED counts when it declares them, else the legacy free-text field. A
 * stored value that does not fit the declared slots falls back to the text field with a hint —
 * never silently dropped. Both branches keep the caller's testID.
 * T-20261208-galib-08: with no tank selected (`noTank`) the field is a LOCKED select row with the
 * muted "pick a tank first" hint — never free text the user could type any number into, and not
 * an error style. Tapping does nothing (the hint points at the tank field above).
 */
function PlacementField(props: {
  kind: PlacementFieldKind;
  label: string;
  state: PlacementFieldState;
  rawValue: string;
  onPick: (value: string) => void;
  onText: (value: string) => void;
  onPress: () => void;
  testID: string;
}) {
  const { t } = useLocale();
  if (props.state.kind === 'noTank') {
    return (
      <SelectRow
        label={props.label}
        value={null}
        placeholder={t('inventory.semen.form.placementPlaceholder')}
        hint={t('inventory.semen.form.placementNeedsTank')}
        locked
        onPress={props.onPress}
        testID={props.testID}
      />
    );
  }
  if (props.state.kind === 'picker') {
    return (
      <SelectRow
        label={props.label}
        value={props.state.slot !== null ? slotLabel(props.kind, props.state.slot) : null}
        placeholder={t('inventory.semen.form.placementPlaceholder')}
        onPress={props.onPress}
        testID={props.testID}
      />
    );
  }
  return (
    <TextField
      label={props.label}
      value={props.rawValue}
      onChangeText={props.onText}
      optional
      hint={props.state.outsideSlots ? t('inventory.semen.form.placementOutsideSlots') : undefined}
      autoCapitalize="none"
      testID={props.testID}
    />
  );
}

export interface BatchFormSheetProps {
  visible: boolean;
  mode: 'create' | 'edit';
  initial?: SemenBatchRow | null;
  /** Currently known tanks (from the loaded list) for the placement picker. */
  tanks: readonly TankPickOption[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function BatchFormSheet({ visible, mode, initial, tanks, onClose, onSuccess }: BatchFormSheetProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const { client } = useAuth();
  const sync = useSync();
  const offline = sync.snapshot.state === 'offline';
  const bodyRef = useRef<ScrollViewInstance>(null);
  const [values, setValues] = useState<BatchFormValues>(EMPTY_BATCH_FORM);
  const [errors, setErrors] = useState<BatchErrors>({});
  const [picker, setPicker] = useState<BatchPickerKind>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setValues(mode === 'edit' && initial ? batchFormFromRow(initial) : EMPTY_BATCH_FORM);
    setErrors({});
    setFormError(null);
    setPicker(null);
  }, [visible, mode, initial]);

  const set = useCallback(<K extends keyof BatchFormValues>(key: K, value: BatchFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);

  const selectedTank = tanks.find((x) => x.id === values.tankId) ?? null;
  const hasTank = values.tankId !== NO_TANK;
  // T-20261208-galib-08: no tank selected -> locked placement rows (noTank); slot pickers when the
  // selected tank declares counts; free text (legacy/out-of-range) otherwise.
  const canisterState = placementFieldState(values.canister, selectedTank?.numCanisters, hasTank);
  const gobletState = placementFieldState(values.goblet, selectedTank?.numGoblets, hasTank);
  const canisterOptions = canisterSlotOptions(selectedTank?.numCanisters);
  const gobletOptions = gobletSlotOptions(selectedTank?.numGoblets);
  const typeOptions: PickerOption[] = SEMEN_TYPE_VALUES.map((value) => ({
    value,
    label: t(value === 'SEX_SORTED' ? 'inventory.semenType.sexSorted' : 'inventory.semenType.conventional'),
  }));
  const sexOptions: PickerOption[] = TARGET_SEX_VALUES.map((value) => ({
    value,
    label: t(value === 'FEMALE' ? 'inventory.targetSex.female' : 'inventory.targetSex.male'),
  }));

  const submit = async () => {
    const errs = validateBatchForm(values, t);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setFormError(t('inventory.form.fixErrors'));
      bodyRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      if (mode === 'create') await client.post('/inventory/semen/batches', buildBatchPayload(values, { hadTankId: null }));
      else await client.patch(`/inventory/semen/batches/${initial?.id ?? ''}`, buildBatchPayload(values, { hadTankId: initial?.tankId ?? null }));
      onSuccess(t('inventory.semen.form.savedBatch'));
    } catch (error) {
      setFormError(medicineErrorMessage(error, { conflict: t('inventory.form.conflict'), fallback: t('inventory.semen.form.batchFailed') }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-batch-form" heightFraction={0.88} scrollable={false}>
        <View style={{ flex: 1, gap: tokens.spacing.md }}>
          <SheetTitle>{t(mode === 'create' ? 'inventory.semen.form.addBatchTitle' : 'inventory.semen.form.editBatchTitle')}</SheetTitle>
          {formError ? (
            <Text role="label" color="destructiveText" testID="inventory-batch-form-error">
              {formError}
            </Text>
          ) : null}
          <KeyboardScrollView
            ref={bodyRef}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md }}
            keyboardShouldPersistTaps="handled"
          >
            <TextField label={t('inventory.form.name')} value={values.name} onChangeText={(v) => set('name', v)} error={errors.name} autoCapitalize="none" testID="inventory-batch-field-name" />
            <StepperField label={t('inventory.semen.form.strawQuantity')} value={values.strawQuantity} onChange={(v) => set('strawQuantity', v)} min={0} step={1} decimals={0} error={errors.strawQuantity} testID="inventory-batch-field-quantity" />
            <StepperField label={t('inventory.field.costPerUnit')} value={values.costPerUnit} onChange={(v) => set('costPerUnit', v)} min={0} step={1} decimals={2} prefix={t('inventory.field.currency')} error={errors.costPerUnit} testID="inventory-batch-field-cost" />
            <SelectRow label={t('inventory.semen.form.selectTank')} value={values.tankId ? selectedTank?.name ?? values.tankId : t('inventory.semen.noTank')} placeholder={t('inventory.semen.form.selectTank')} hint={hasTank ? undefined : t('inventory.semen.form.tankEnablesSlots')} onPress={() => setPicker('tank')} testID="inventory-batch-field-tank" />
            <SelectRow label={t('inventory.semen.type')} value={values.semenType ? t(values.semenType === 'SEX_SORTED' ? 'inventory.semenType.sexSorted' : 'inventory.semenType.conventional') : null} placeholder={t('inventory.semen.type')} onPress={() => setPicker('semenType')} testID="inventory-batch-field-type" />
            <SelectRow label={t('inventory.semen.targetSex')} value={values.targetSex ? t(values.targetSex === 'FEMALE' ? 'inventory.targetSex.female' : 'inventory.targetSex.male') : null} placeholder={t('inventory.semen.targetSex')} onPress={() => setPicker('targetSex')} testID="inventory-batch-field-sex" />
            <TextField label={t('inventory.form.batchCode')} value={values.batchCode} onChangeText={(v) => set('batchCode', v)} optional autoCapitalize="none" testID="inventory-batch-field-code" />
            <TextField label={t('inventory.semen.breed')} value={values.breed} onChangeText={(v) => set('breed', v)} optional autoCapitalize="none" testID="inventory-batch-field-breed" />
            <TextField label={t('inventory.semen.strawColor')} value={values.strawColor} onChangeText={(v) => set('strawColor', v)} optional autoCapitalize="none" testID="inventory-batch-field-color" />
            <StepperField label={t('inventory.semen.form.vitality')} value={values.initialVitalityPct} onChange={(v) => set('initialVitalityPct', v)} min={0} max={100} step={1} decimals={1} error={errors.initialVitalityPct} testID="inventory-batch-field-vitality" />
            <StepperField label={t('inventory.semen.form.lowStrawThreshold')} value={values.lowStrawThreshold} onChange={(v) => set('lowStrawThreshold', v)} min={0} step={1} decimals={0} error={errors.lowStrawThreshold} testID="inventory-batch-field-threshold" />
            <PlacementField kind="C" label={t('inventory.semen.canister')} state={canisterState} rawValue={values.canister} onPick={(v) => set('canister', v)} onText={(v) => set('canister', v)} onPress={() => setPicker('canister')} testID="inventory-batch-field-canister" />
            <PlacementField kind="G" label={t('inventory.semen.goblet')} state={gobletState} rawValue={values.goblet} onPick={(v) => set('goblet', v)} onText={(v) => set('goblet', v)} onPress={() => setPicker('goblet')} testID="inventory-batch-field-goblet" />
            <TextField label={t('inventory.field.notes')} value={values.notes} onChangeText={(v) => set('notes', v)} optional multiline autoCapitalize="none" testID="inventory-batch-field-notes" />
          </KeyboardScrollView>
          <View style={{ gap: tokens.spacing.sm }}>
            {offline ? (
              <Text role="caption" color="warningText" testID="inventory-batch-form-offline-note">
                {t('inventory.form.offlineDisabled')}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              {/* Equal-width buttons filling the row (owner UX decision, galib-02). */}
              <View style={{ flex: 1 }}>
                <Button label={t('inventory.form.cancel')} variant="secondary" size="lg" onPress={onClose} testID="inventory-batch-form-cancel" />
              </View>
              <View style={{ flex: 1 }}>
                <Button label={submitting ? t('inventory.form.saving') : t('inventory.form.save')} variant="primary" size="lg" loading={submitting} disabled={offline} onPress={() => void submit()} testID="inventory-batch-form-save" />
              </View>
            </View>
          </View>
        </View>
      </SheetModal>
      <ListPickerSheet
        visible={picker === 'tank'}
        title={t('inventory.semen.form.selectTank')}
        items={tanks.map((x) => ({ id: x.id, label: x.name }))}
        noneLabel={t('inventory.semen.noTank')}
        onSelect={(id) => set('tankId', id)}
        onClose={() => setPicker(null)}
        testID="inventory-batch-tank-picker"
      />
      <OptionPickerSheet visible={picker === 'semenType'} title={t('inventory.semen.type')} options={typeOptions} value={values.semenType} onSelect={(v) => set('semenType', v)} onClose={() => setPicker(null)} testID="inventory-batch-picker-type" />
      <OptionPickerSheet visible={picker === 'targetSex'} title={t('inventory.semen.targetSex')} options={sexOptions} value={values.targetSex} onSelect={(v) => set('targetSex', v)} onClose={() => setPicker(null)} testID="inventory-batch-picker-sex" />
      {/* Slot pickers (T-20261208-galib-07): canonical "C<n>"/"G<n>" values the storage map parses,
          first row clears the placement (placement stays optional). */}
      <ListPickerSheet
        visible={picker === 'canister'}
        title={t('inventory.semen.canister')}
        items={canisterOptions.map((v) => ({ id: v, label: v }))}
        noneLabel={t('inventory.semen.form.noPlacement')}
        onSelect={(id) => set('canister', id)}
        onClose={() => setPicker(null)}
        testID="inventory-batch-canister-picker"
      />
      <ListPickerSheet
        visible={picker === 'goblet'}
        title={t('inventory.semen.goblet')}
        items={gobletOptions.map((v) => ({ id: v, label: v }))}
        noneLabel={t('inventory.semen.form.noPlacement')}
        onSelect={(id) => set('goblet', id)}
        onClose={() => setPicker(null)}
        testID="inventory-batch-goblet-picker"
      />
    </>
  );
}
