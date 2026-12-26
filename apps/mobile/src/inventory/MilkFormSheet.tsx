/**
 * Add / Edit Milk Tank sheet (T-20261207-galib-07). Same proven anatomy as the medicine/feed/
 * equipment/semen forms: SheetModal 0.88, pinned title, px-4 scroll body, sticky footer, pinned
 * "Check the highlighted fields" summary + scroll-to-top on invalid submit (the galib-05
 * validation-visibility contract), online-only writes (offline disables Save with the amber note).
 *
 * Field order mirrors the DTO weight: name → tankType 2-chip row (existing inventory.milkType.*
 * labels) → capacity stepper (step 50 L, decimals allowed) → create-only starting-volume seed →
 * optional quality panel (fat/protein/snf, 0-100) → optional cooler-equipment panel (target temp,
 * stirring interval, sensor id). Edit hides the seed (volume moves only via adjust-volume) and
 * blocks a capacity shrink below the stored volume — the server rejects it with a 400.
 * assignedShedId is out of scope: no shed picker on mobile.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { StepperField } from '../components/forms/StepperField.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import type { MilkTankRow } from './inventory-model.ts';
import {
  EMPTY_MILK_FORM,
  MILK_TANK_TYPE_VALUES,
  buildMilkCreatePayload,
  buildMilkEditPayload,
  medicineErrorMessage,
  milkFormFromRow,
  validateMilkForm,
  type MilkErrors,
  type MilkFormValues,
} from './milk-write-model.ts';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';

export interface MilkFormSheetProps {
  visible: boolean;
  mode: 'create' | 'edit';
  initial?: MilkTankRow | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

/** Bordered optional-fieldset — fill + border separation only (ADR-007, no shadows). */
function Fieldset({ title, children }: { title: string; children: ReactNode }) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={{
        gap: tokens.spacing.md,
        borderRadius: tokens.radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.muted,
        padding: tokens.spacing.md,
      }}
    >
      <Text role="label" weight="semibold" color="foreground">
        {title}
      </Text>
      {children}
    </View>
  );
}

export function MilkFormSheet({ visible, mode, initial, onClose, onSuccess }: MilkFormSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const { client } = useAuth();
  const sync = useSync();
  const offline = sync.snapshot.state === 'offline';
  const litre = t('inventory.unit.litre');
  const bodyRef = useRef<ScrollViewInstance>(null);
  const [values, setValues] = useState<MilkFormValues>(EMPTY_MILK_FORM);
  const [errors, setErrors] = useState<MilkErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setValues(mode === 'edit' && initial ? milkFormFromRow(initial) : EMPTY_MILK_FORM);
    setErrors({});
    setFormError(null);
  }, [visible, mode, initial]);

  const set = useCallback(<K extends keyof MilkFormValues>(key: K, value: MilkFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);

  const submit = async () => {
    const errs = validateMilkForm(values, t, {
      mode,
      existingVolumeL: mode === 'edit' ? (initial?.currentVolumeL ?? null) : null,
      existingVolumeText: mode === 'edit' && initial ? format.numberSafe(initial.currentVolumeL) : undefined,
    });
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      // Pinned summary + scroll-to-first-error (galib-05 contract): a failed submit must never
      // read as an unresponsive button when the red field sits below the fold.
      setFormError(t('inventory.form.fixErrors'));
      bodyRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      if (mode === 'create') await client.post('/inventory/milk-tanks', buildMilkCreatePayload(values));
      else await client.patch(`/inventory/milk-tanks/${initial?.id ?? ''}`, buildMilkEditPayload(values));
      onSuccess(t('inventory.milk.form.saved'));
    } catch (error) {
      setFormError(
        medicineErrorMessage(error, { conflict: t('inventory.milk.form.conflict'), fallback: t('inventory.milk.form.failed') }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-milk-form" heightFraction={0.88} scrollable={false}>
      <View style={{ flex: 1, gap: tokens.spacing.md }}>
        <SheetTitle>{t(mode === 'create' ? 'inventory.milk.form.addTitle' : 'inventory.milk.form.editTitle')}</SheetTitle>
        {formError ? (
          <Text role="label" color="destructiveText" testID="inventory-milk-form-error">
            {formError}
          </Text>
        ) : null}
        <KeyboardScrollView
          ref={bodyRef}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md }}
          keyboardShouldPersistTaps="handled"
        >
          <TextField label={t('inventory.form.name')} value={values.name} onChangeText={(v) => set('name', v)} error={errors.name} autoCapitalize="none" testID="inventory-milk-field-name" />
          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="mutedForeground">
              {t('inventory.milk.form.tankType')}
            </Text>
            <ChipGroup accessibilityLabel={t('inventory.milk.form.tankType')}>
              {MILK_TANK_TYPE_VALUES.map((value) => (
                <Chip
                  key={value}
                  label={t(value === 'SELLABLE' ? 'inventory.milkType.sellable' : 'inventory.milkType.withholding')}
                  selected={values.tankType === value}
                  onPress={() => set('tankType', value)}
                  testID={`inventory-milk-field-type-${value}`}
                />
              ))}
            </ChipGroup>
            {errors.tankType ? (
              <Text role="caption" color="destructiveText">
                {errors.tankType}
              </Text>
            ) : null}
          </View>
          <StepperField
            label={t('inventory.milk.form.totalCapacity')}
            value={values.totalCapacityL}
            onChange={(v) => set('totalCapacityL', v)}
            min={0}
            step={0.1}
            decimals={1}
            unit={litre}
            error={errors.totalCapacityL}
            testID="inventory-milk-field-capacity"
          />
          {mode === 'create' ? (
            <StepperField
              label={t('inventory.milk.form.startVolume')}
              value={values.currentVolumeL}
              onChange={(v) => set('currentVolumeL', v)}
              min={0}
              step={0.1}
              decimals={1}
              unit={litre}
              error={errors.currentVolumeL}
              testID="inventory-milk-field-volume"
            />
          ) : null}
          <Fieldset title={t('inventory.milk.form.qualitySection')}>
            <StepperField label={t('inventory.milk.form.fatPct')} value={values.fatPct} onChange={(v) => set('fatPct', v)} min={0} max={100} step={0.5} decimals={1} error={errors.fatPct} testID="inventory-milk-field-fat" />
            <StepperField label={t('inventory.milk.form.proteinPct')} value={values.proteinPct} onChange={(v) => set('proteinPct', v)} min={0} max={100} step={0.5} decimals={1} error={errors.proteinPct} testID="inventory-milk-field-protein" />
            <StepperField label={t('inventory.milk.form.snfPct')} value={values.snfPct} onChange={(v) => set('snfPct', v)} min={0} max={100} step={0.5} decimals={1} error={errors.snfPct} testID="inventory-milk-field-snf" />
          </Fieldset>
          <Fieldset title={t('inventory.milk.form.equipmentSection')}>
            <StepperField label={t('inventory.milk.form.targetTemp')} value={values.targetTempC} onChange={(v) => set('targetTempC', v)} step={0.5} decimals={1} testID="inventory-milk-field-temp" />
            <StepperField label={t('inventory.milk.form.agitationInterval')} value={values.agitationIntervalMin} onChange={(v) => set('agitationIntervalMin', v)} min={0} step={5} decimals={0} error={errors.agitationIntervalMin} testID="inventory-milk-field-agitation" />
            <TextField label={t('inventory.milk.form.sensorId')} value={values.smartSensorId} onChangeText={(v) => set('smartSensorId', v)} optional autoCapitalize="none" testID="inventory-milk-field-sensor" />
          </Fieldset>
        </KeyboardScrollView>
        <View style={{ gap: tokens.spacing.sm }}>
          {offline ? (
            <Text role="caption" color="warningText" testID="inventory-milk-form-offline-note">
              {t('inventory.form.offlineDisabled')}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
            {/* Equal-width buttons filling the row (owner UX decision, galib-02). */}
            <View style={{ flex: 1 }}>
              <Button label={t('inventory.form.cancel')} variant="secondary" size="lg" onPress={onClose} testID="inventory-milk-form-cancel" />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={submitting ? t('inventory.form.saving') : t('inventory.form.save')} variant="primary" size="lg" loading={submitting} disabled={offline} onPress={() => void submit()} testID="inventory-milk-form-save" />
            </View>
          </View>
        </View>
      </View>
    </SheetModal>
  );
}
