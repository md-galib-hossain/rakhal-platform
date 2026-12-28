/**
 * Confirm receipt for a milk delivery, opened from its invoice. `PATCH /buyers/dispatches/:id/receipt`
 * (`finance.update`): the buyer's measured litres and the driver. It does not reprice the sale. Carries an
 * `Idempotency-Key` made when the sheet opens. Online only (ADR-006 section 2).
 */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { NumberField } from '../inventory/NumberField.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { InfoLine, PurchasingSheetFrame } from '../purchasing/PurchasingSheetFrame.tsx';
import {
  buildReceiptBody,
  emptyReceipt,
  messageOf,
  newIdempotencyKey,
  shortfall,
  validateReceipt,
  type Delivery,
  type ReceiptDraft,
} from './sales-model.ts';

export function ReceiptSheet({ visible, row, onClose, onSaved }: { visible: boolean; row: Delivery | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const { client } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';
  const [draft, setDraft] = useState<ReceiptDraft>({ litres: null, driver: '' });
  const [litresError, setLitresError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const guard = useRef(false);
  const key = useRef('');

  useEffect(() => {
    if (!visible || !row) return;
    setDraft(emptyReceipt(row));
    setLitresError(undefined);
    setFormError(null);
    setSubmitting(false);
    guard.current = false;
    key.current = newIdempotencyKey();
  }, [visible, row]);

  if (!row) return null;
  const gap = shortfall(row.litres, draft.litres);

  const submit = async () => {
    if (guard.current) return;
    const found = validateReceipt(draft);
    if (found.litres) {
      setLitresError(t(found.litres));
      setFormError(t('sales.fixErrors'));
      return;
    }
    guard.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      await client.patch(`/buyers/dispatches/${row.id}/receipt`, buildReceiptBody(draft), { headers: { 'Idempotency-Key': key.current } });
      toast.show({ message: t('sales.receipt.saved'), tone: 'success', bottomOffset: 90 });
      onSaved();
    } catch (error) {
      setFormError(messageOf(error) || t('sales.receipt.failed'));
      guard.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('sales.receipt.title')}
      subtitle={row.number}
      onClose={onClose}
      busy={submitting}
      error={formError}
      notice={offline ? t('sales.offlineNote') : null}
      testID="sales-receipt"
      actions={[{ label: t('sales.receipt.submit'), onPress: () => void submit(), loading: submitting, disabled: offline, testID: 'sales-receipt-submit' }]}
    >
      <InfoLine label={t('sales.dispatch.sent')} value={`${format.numberSafe(row.litres, { fractionDigits: 2 })} ${t('sales.unit.litre')}`} strong />
      <NumberField
        label={`${t('sales.receipt.litres')} *`}
        value={draft.litres}
        onChange={(v) => {
          setDraft((d) => ({ ...d, litres: v }));
          setLitresError(undefined);
        }}
        decimals={2}
        error={litresError}
        testID="sales-receipt-litres"
        stepper
      />
      {draft.litres !== null && Math.abs(gap) > 0.004 ? (
        <Text role="caption" color="mutedForeground" testID="sales-receipt-gap">
          {t(gap > 0 ? 'sales.receipt.short' : 'sales.receipt.over', { litres: format.numberSafe(Math.abs(gap), { fractionDigits: 2 }) })}
        </Text>
      ) : null}
      <TextField label={t('sales.receipt.driver')} value={draft.driver} onChangeText={(v) => setDraft((d) => ({ ...d, driver: v }))} optional testID="sales-receipt-driver" />
    </PurchasingSheetFrame>
  );
}
