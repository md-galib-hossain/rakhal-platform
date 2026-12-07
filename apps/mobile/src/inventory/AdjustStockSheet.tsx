/**
 * Adjust Medicine Stock sheet (T-20261207-galib-04): signed adjustment with an EXPLICIT
 * increase/decrease direction (never inferred from the typed sign), the four manual reasons only
 * (the server rejects PURCHASE over HTTP; SALE is system-written), optional note. Online-only:
 * offline disables Apply with a clear message (ADR-006 D6 — never enqueued).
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
import type { MedicineRow } from './inventory-model.ts';
import {
  ADJUST_REASON_KEYS,
  ADJUST_REASON_VALUES,
  EMPTY_ADJUST_FORM,
  buildAdjustPayload,
  medicineErrorMessage,
  validateAdjustForm,
  type AdjustFormValues,
  type AdjustReason,
} from './medicine-write-model.ts';

export interface AdjustStockSheetProps {
  visible: boolean;
  row: MedicineRow | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AdjustStockSheet({ visible, row, onClose, onSuccess }: AdjustStockSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const { client } = useAuth();
  const sync = useSync();
  const offline = sync.snapshot.state === 'offline';

  const [values, setValues] = useState<AdjustFormValues>(EMPTY_ADJUST_FORM);
  const [errors, setErrors] = useState<{ amount?: string; reason?: string; negative?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setValues(EMPTY_ADJUST_FORM);
    setErrors({});
    setFormError(null);
  }, [visible, row]);

  const set = useCallback(<K extends keyof AdjustFormValues>(key: K, value: AdjustFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key === 'amount' || key === 'sign' ? 'amount' : key === 'reason' ? 'reason' : '']: undefined }));
  }, []);

  const submit = async () => {
    if (!row) return;
    const errs = validateAdjustForm(values, row.currentStock);
    setErrors({
      amount: errs.amount ? t(errs.amount) : undefined,
      reason: errs.reason ? t(errs.reason) : undefined,
      negative: errs.negative ? t('inventory.adjust.wouldGoNegative', { value: format.numberSafe(row.currentStock) }) : undefined,
    });
    if (Object.keys(errs).length > 0) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await client.post(`/inventory/medicines/${row.id}/adjust-stock`, buildAdjustPayload(values));
      onSuccess(t('inventory.adjust.saved'));
    } catch (error) {
      setFormError(medicineErrorMessage(error, { conflict: t('inventory.form.conflict'), fallback: t('inventory.adjust.failed') }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SheetModal visible={visible && row !== null} onRequestClose={onClose} testID="inventory-adjust-sheet">
      <View style={{ gap: tokens.spacing.md }}>
        <SheetTitle>{t('inventory.adjust.title')}</SheetTitle>
        {row ? (
          <Text role="label" color="mutedForeground" testID="inventory-adjust-current">
            {t('inventory.adjust.current', { value: `${format.numberSafe(row.currentStock)}${row.unitSymbol ? ` ${row.unitSymbol}` : ''}` })}
          </Text>
        ) : null}
        {formError ? (
          <Text role="label" color="destructiveText" testID="inventory-adjust-error">
            {formError}
          </Text>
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
              testID="inventory-adjust-increase"
            />
            <Chip
              label={t('inventory.adjust.decrease')}
              selected={values.sign === -1}
              onPress={() => set('sign', -1)}
              testID="inventory-adjust-decrease"
            />
          </ChipGroup>
        </View>

        <StepperField
          label={t('inventory.adjust.amount')}
          value={values.amount}
          onChange={(v) => set('amount', v)}
          min={0}
          step={1}
          decimals={2}
          unit={row?.unitSymbol || undefined}
          error={errors.amount ?? errors.negative}
          testID="inventory-adjust-amount"
        />

        <View style={{ gap: tokens.spacing.xs }}>
          <Text role="label" color="mutedForeground">
            {t('inventory.adjust.reason')}
          </Text>
          <ChipGroup accessibilityLabel={t('inventory.adjust.reason')}>
            {ADJUST_REASON_VALUES.map((reason: AdjustReason) => (
              <Chip
                key={reason}
                label={t(ADJUST_REASON_KEYS[reason])}
                selected={values.reason === reason}
                onPress={() => set('reason', reason)}
                testID={`inventory-adjust-reason-${reason}`}
              />
            ))}
          </ChipGroup>
          {errors.reason ? (
            <Text role="caption" color="destructiveText">
              {errors.reason}
            </Text>
          ) : null}
        </View>

        <TextField
          label={t('inventory.adjust.notes')}
          value={values.notes}
          onChangeText={(v) => set('notes', v)}
          optional
          autoCapitalize="none"
          testID="inventory-adjust-notes"
        />

        {offline ? (
          <Text role="caption" color="warningText" testID="inventory-adjust-offline-note">
            {t('inventory.form.offlineDisabled')}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
          <Button label={t('inventory.form.cancel')} variant="secondary" size="lg" onPress={onClose} testID="inventory-adjust-cancel" />
          <Button
            label={t('inventory.adjust.submit')}
            variant="primary"
            size="lg"
            loading={submitting}
            disabled={offline}
            onPress={() => void submit()}
            testID="inventory-adjust-apply"
          />
        </View>
      </View>
    </SheetModal>
  );
}
