/**
 * Adjust Milk Tank Volume sheet (T-20261207-galib-07). Same anatomy as the medicine AdjustStockSheet:
 * an EXPLICIT increase/decrease direction (never inferred from the typed sign), the amount stepper,
 * the four MANUAL activities only — COLLECTION / ADJUSTMENT / TRANSFER / CALF_ALLOCATION. SALE is
 * excluded on purpose: SellMilkUseCase writes SALE itself (milk-tank.service.ts), so the sheet must
 * never fabricate a sale. Optional source + notes, a live "after" preview, and client guards that
 * mirror the server (resulting volume >= 0, <= capacity; delta never 0). Server 400/409 copy is
 * surfaced in the pinned header line. Online-only: offline disables Apply with the amber note
 * (ADR-006 D6 — never enqueued).
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { StepperField } from '../components/forms/StepperField.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import type { MilkTankRow } from './inventory-model.ts';
import {
  EMPTY_MILK_ADJUST_FORM,
  MILK_ADJUST_ACTIVITY_KEYS,
  MILK_ADJUST_ACTIVITY_VALUES,
  buildMilkAdjustPayload,
  medicineErrorMessage,
  milkVolumeAfter,
  validateMilkAdjustForm,
  type MilkAdjustActivity,
  type MilkAdjustFormValues,
} from './milk-write-model.ts';

export interface MilkAdjustSheetProps {
  visible: boolean;
  row: MilkTankRow | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

interface MilkAdjustErrors {
  amount?: string;
  activity?: string;
}

export function MilkAdjustSheet({ visible, row, onClose, onSuccess }: MilkAdjustSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const { client } = useAuth();
  const sync = useSync();
  const offline = sync.snapshot.state === 'offline';
  const litre = t('inventory.unit.litre');

  const [values, setValues] = useState<MilkAdjustFormValues>(EMPTY_MILK_ADJUST_FORM);
  const [errors, setErrors] = useState<MilkAdjustErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setValues(EMPTY_MILK_ADJUST_FORM);
    setErrors({});
    setFormError(null);
  }, [visible, row]);

  const set = useCallback(<K extends keyof MilkAdjustFormValues>(key: K, value: MilkAdjustFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key === 'amount' || key === 'sign' ? 'amount' : key === 'activity' ? 'activity' : '']: undefined }));
  }, []);

  const current = row?.currentVolumeL ?? 0;
  const capacity = row?.totalCapacityL ?? 0;
  // Live "after" preview (null until a usable amount is typed); the bounds errors keep it honest.
  const after = row ? milkVolumeAfter(current, values.amount, values.sign) : null;
  const headroom = Math.max(0, capacity - current);

  const submit = async () => {
    if (!row) return;
    const errs = validateMilkAdjustForm(values, { currentVolumeL: current, totalCapacityL: capacity });
    const boundsMsg = errs.negative
      ? t('inventory.adjust.wouldGoNegative', { value: `${format.numberSafe(current)} ${litre}` })
      : errs.overflow
        ? t('inventory.milk.adjust.wouldOverflow', { value: format.numberSafe(headroom) })
        : undefined;
    setErrors({
      amount: errs.amount ? t(errs.amount) : boundsMsg,
      activity: errs.activity ? t(errs.activity) : undefined,
    });
    if (Object.keys(errs).length > 0) {
      // Same visible-failure contract as the forms: pinned summary, never a silent button.
      setFormError(t('inventory.form.fixErrors'));
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      await client.post(`/inventory/milk-tanks/${row.id}/adjust-volume`, buildMilkAdjustPayload(values));
      onSuccess(t('inventory.milk.adjust.saved'));
    } catch (error) {
      setFormError(
        medicineErrorMessage(error, { conflict: t('inventory.milk.form.conflict'), fallback: t('inventory.milk.adjust.failed') }),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SheetModal visible={visible && row !== null} onRequestClose={onClose} testID="inventory-milk-adjust-sheet">
      <View style={{ gap: tokens.spacing.md }}>
        <SheetTitle>{t('inventory.milk.adjust.title')}</SheetTitle>
        {formError ? (
          <Text role="label" color="destructiveText" testID="inventory-milk-adjust-error">
            {formError}
          </Text>
        ) : null}
        {row ? (
          <View style={{ gap: 2 }}>
            <Text role="label" color="mutedForeground" testID="inventory-milk-adjust-current">
              {t('inventory.milk.adjust.current', { value: format.numberSafe(current) })}
            </Text>
            <Text role="caption" color="mutedForeground" testID="inventory-milk-adjust-capacity">
              {t('inventory.milk.adjust.capacity', { value: format.numberSafe(capacity) })}
            </Text>
          </View>
        ) : null}

        <View style={{ gap: tokens.spacing.xs }}>
          <Text role="label" color="mutedForeground">
            {t('inventory.adjust.direction')}
          </Text>
          <ChipGroup accessibilityLabel={t('inventory.adjust.direction')}>
            <Chip
              label={t('inventory.adjust.increase')}
              selected={values.sign === 1}
              onPress={() => set('sign', 1)}
              testID="inventory-milk-adjust-increase"
            />
            <Chip
              label={t('inventory.adjust.decrease')}
              selected={values.sign === -1}
              onPress={() => set('sign', -1)}
              testID="inventory-milk-adjust-decrease"
            />
          </ChipGroup>
        </View>

        <StepperField
          label={t('inventory.milk.adjust.amount')}
          value={values.amount}
          onChange={(v) => set('amount', v)}
          min={0}
          step={0.1}
          decimals={1}
          unit={litre}
          error={errors.amount}
          testID="inventory-milk-adjust-amount"
        />

        {after !== null ? (
          <Text role="label" color="foreground" testID="inventory-milk-adjust-after">
            {t('inventory.milk.adjust.after', { value: format.numberSafe(after) })}
          </Text>
        ) : null}

        <View style={{ gap: tokens.spacing.xs }}>
          <Text role="label" color="mutedForeground">
            {t('inventory.adjust.reason')}
          </Text>
          <ChipGroup accessibilityLabel={t('inventory.adjust.reason')}>
            {MILK_ADJUST_ACTIVITY_VALUES.map((activity: MilkAdjustActivity) => (
              <Chip
                key={activity}
                label={t(MILK_ADJUST_ACTIVITY_KEYS[activity])}
                selected={values.activity === activity}
                onPress={() => set('activity', activity)}
                testID={`inventory-milk-adjust-reason-${activity}`}
              />
            ))}
          </ChipGroup>
          {errors.activity ? (
            <Text role="caption" color="destructiveText">
              {errors.activity}
            </Text>
          ) : null}
        </View>

        <TextField
          label={t('inventory.milk.adjust.source')}
          value={values.source}
          onChangeText={(v) => set('source', v)}
          optional
          autoCapitalize="none"
          testID="inventory-milk-adjust-source"
        />
        <TextField
          label={t('inventory.adjust.notes')}
          value={values.notes}
          onChangeText={(v) => set('notes', v)}
          optional
          autoCapitalize="none"
          testID="inventory-milk-adjust-notes"
        />

        {offline ? (
          <Text role="caption" color="warningText" testID="inventory-milk-adjust-offline-note">
            {t('inventory.form.offlineDisabled')}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
          {/* Equal-width buttons filling the row (owner UX decision, galib-02). */}
          <View style={{ flex: 1 }}>
            <Button label={t('inventory.form.cancel')} variant="secondary" size="lg" onPress={onClose} testID="inventory-milk-adjust-cancel" />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label={submitting ? t('inventory.form.saving') : t('inventory.adjust.submit')}
              variant="primary"
              size="lg"
              loading={submitting}
              disabled={offline}
              onPress={() => void submit()}
              testID="inventory-milk-adjust-apply"
            />
          </View>
        </View>
      </View>
    </SheetModal>
  );
}
