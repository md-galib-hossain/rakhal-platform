/**
 * Pay sheet (T-20261221-galib-02): settle a purchase or an expense payable. ONE atomic call,
 * `POST /purchasing/payables/:id/payments` (payment + allocation in one transaction), unlike the web's two calls
 * (finding W5). The `Idempotency-Key` is made when the sheet opens and reused for every retry of this attempt, so a
 * double tap or a timeout retry never pays twice. Online only (ADR-006 section 2). Amount defaults to what is owed and
 * cannot exceed it.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { NumberField } from '../inventory/NumberField.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { DateField } from './Pickers.tsx';
import { FieldHeader, InfoLine, PurchasingSheetFrame } from './PurchasingSheetFrame.tsx';
import {
  PAY_METHODS,
  addDays,
  buildPayBody,
  emptyPay,
  messageOf,
  newIdempotencyKey,
  validatePay,
  type PayDraft,
  type PayErrors,
} from './purchasing-model.ts';

export interface PayTarget {
  payableId: string;
  outstanding: number;
  title: string;
}

export interface PaySheetProps {
  visible: boolean;
  target: PayTarget | null;
  onClose: () => void;
  onPaid: () => void;
}

export function PaySheet({ visible, target, onClose, onPaid }: PaySheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { client } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';

  const [draft, setDraft] = useState<PayDraft>(() => emptyPay(0, todayIso()));
  const [errors, setErrors] = useState<PayErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const guard = useRef(false); // synchronous: a double tap must not post twice (LESSONS 2026-12-07)
  const key = useRef('');

  useEffect(() => {
    if (!visible || !target) return;
    setDraft(emptyPay(target.outstanding, todayIso()));
    setErrors({});
    setFormError(null);
    setSubmitting(false);
    guard.current = false;
    key.current = newIdempotencyKey();
  }, [visible, target]);

  if (!target) return null;
  const today = todayIso();

  const submit = async () => {
    if (guard.current) return;
    const found = validatePay(draft, target.outstanding, today);
    setErrors(found);
    if (found.amount || found.date) {
      setFormError(t('purchasing.fixErrors'));
      return;
    }
    guard.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      await client.post(`/purchasing/payables/${target.payableId}/payments`, buildPayBody(draft), {
        headers: { 'Idempotency-Key': key.current },
      });
      toast.show({ message: t('purchasing.paySheet.saved'), tone: 'success', bottomOffset: 90 });
      onPaid();
    } catch (error) {
      setFormError(messageOf(error) || t('purchasing.paySheet.failed'));
      guard.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('purchasing.paySheet.title')}
      subtitle={target.title}
      onClose={onClose}
      busy={submitting}
      error={formError}
      notice={offline ? t('purchasing.offlineNote') : null}
      testID="purchasing-pay"
      actions={[
        {
          label: t('purchasing.paySheet.submit'),
          onPress: () => void submit(),
          loading: submitting,
          disabled: offline,
          testID: 'purchasing-pay-submit',
        },
      ]}
    >
      <InfoLine label={t('purchasing.paySheet.owed')} value={format.moneySafe(target.outstanding)} strong tone="destructiveText" testID="purchasing-pay-owed" />
      <NumberField
        label={`${t('purchasing.paySheet.amount')} *`}
        value={draft.amount}
        onChange={(v) => {
          setDraft((d) => ({ ...d, amount: v }));
          setErrors((e) => ({ ...e, amount: undefined }));
        }}
        decimals={2}
        error={errors.amount ? t(errors.amount) : undefined}
        testID="purchasing-pay-amount"
      />
      <View style={{ gap: 6 }}>
        <FieldHeader label={t('purchasing.paySheet.method')} required />
        <ChipGroup accessibilityLabel={t('purchasing.paySheet.method')}>
          {PAY_METHODS.map((m) => (
            <Chip
              key={m.key}
              label={t(m.labelKey)}
              selected={draft.method === m.key}
              onPress={() => setDraft((d) => ({ ...d, method: m.key }))}
              testID={`purchasing-pay-method-${m.key}`}
            />
          ))}
        </ChipGroup>
      </View>
      <DateField
        label={t('purchasing.paySheet.date')}
        required
        value={draft.date}
        onChange={(v) => {
          setDraft((d) => ({ ...d, date: v }));
          setErrors((e) => ({ ...e, date: undefined }));
        }}
        quick={[
          { label: t('tasks.create.dueToday'), value: today },
          { label: t('purchasing.date.yesterday'), value: addDays(today, -1) },
        ]}
        maxDate={today}
        error={errors.date ? t(errors.date) : undefined}
        testID="purchasing-pay-date"
      />
      <TextField
        label={t('purchasing.paySheet.reference')}
        value={draft.reference}
        onChangeText={(v) => setDraft((d) => ({ ...d, reference: v }))}
        optional
        testID="purchasing-pay-reference"
      />
    </PurchasingSheetFrame>
  );
}
