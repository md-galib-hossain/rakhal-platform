/**
 * Milk dispatch detail + Confirm receipt sheets (T-20261222-galib-12). Confirm receipt is
 * `PATCH /buyers/dispatches/:id/receipt` (`finance.update`): the buyer's measured litres and the driver; the server then
 * marks the dispatch delivered and posts the sale. Cancel is `POST /buyers/dispatches/:id/cancel` (`finance.reverse`).
 * Both carry an `Idempotency-Key` made when the sheet opens. Online only (ADR-006 section 2).
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { NumberField } from '../inventory/NumberField.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { InfoLine, PurchasingSheetFrame, type FooterAction } from '../purchasing/PurchasingSheetFrame.tsx';
import { parseDay } from '../purchasing/purchasing-model.ts';
import {
  DISPATCH_STATUS_KEY,
  DISPATCH_TONE,
  buildReceiptBody,
  canCancelDispatch,
  canConfirmReceipt,
  emptyReceipt,
  messageOf,
  newIdempotencyKey,
  shortfall,
  validateReceipt,
  type DispatchRow,
  type ReceiptDraft,
} from './sales-model.ts';

function useDayLabel() {
  const format = useFormat();
  return (day: string | null): string => {
    const date = day ? parseDay(day.slice(0, 10)) : null;
    return date ? format.dateSafe(date) : '–';
  };
}

export function ReceiptSheet({ visible, row, onClose, onSaved }: { visible: boolean; row: DispatchRow | null; onClose: () => void; onSaved: () => void }) {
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
      <InfoLine label={t('sales.dispatch.sent')} value={`${format.numberSafe(row.litres)} ${t('sales.unit.litre')}`} strong />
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
      />
      {draft.litres !== null && Math.abs(gap) > 0.004 ? (
        <Text role="caption" color="mutedForeground" testID="sales-receipt-gap">
          {t(gap > 0 ? 'sales.receipt.short' : 'sales.receipt.over', { litres: format.numberSafe(Math.abs(gap)) })}
        </Text>
      ) : null}
      <TextField label={t('sales.receipt.driver')} value={draft.driver} onChangeText={(v) => setDraft((d) => ({ ...d, driver: v }))} optional testID="sales-receipt-driver" />
    </PurchasingSheetFrame>
  );
}

export interface DispatchDetailSheetProps {
  row: DispatchRow | null;
  onClose: () => void;
  onChanged: () => void;
}

export function DispatchDetailSheet({ row, onClose, onChanged }: DispatchDetailSheetProps) {
  if (!row) return null;
  return <DispatchDetailContent key={row.id} row={row} onClose={onClose} onChanged={onChanged} />;
}

function DispatchDetailContent({ row, onClose, onChanged }: { row: DispatchRow; onClose: () => void; onChanged: () => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDayLabel();
  const { client, permissions } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newIdempotencyKey());

  const doCancel = async () => {
    setBusy(true);
    try {
      await client.post(`/buyers/dispatches/${row.id}/cancel`, {}, { headers: { 'Idempotency-Key': key.current } });
      setConfirm(false);
      toast.show({ message: t('sales.dispatch.cancelledToast'), tone: 'success', bottomOffset: 90 });
      onChanged();
    } catch (e) {
      setConfirm(false);
      setError(messageOf(e) || t('sales.dispatch.cancelFailed'));
    } finally {
      setBusy(false);
    }
  };

  const actions: FooterAction[] = [];
  if (can(permissions, 'finance.reverse') && canCancelDispatch(row)) {
    actions.push({ label: t('sales.dispatch.cancel'), onPress: () => setConfirm(true), variant: 'secondary', disabled: offline, testID: 'sales-dispatch-cancel' });
  }
  if (can(permissions, 'finance.update') && canConfirmReceipt(row)) {
    actions.push({ label: t('sales.dispatch.confirmReceipt'), onPress: () => setReceiptOpen(true), disabled: offline, testID: 'sales-dispatch-receipt' });
  }

  return (
    <>
      <PurchasingSheetFrame
        visible
        title={row.number}
        subtitle={row.buyerName ?? t('sales.customer.walkIn')}
        onClose={onClose}
        noCancel
        busy={busy}
        error={error}
        testID="sales-dispatch-detail"
        actions={actions}
      >
        <View style={{ alignSelf: 'flex-start' }}>
          <StatusBadge tone={DISPATCH_TONE[row.status]} label={t(DISPATCH_STATUS_KEY[row.status])} testID="sales-dispatch-status" />
        </View>
        <View style={{ gap: 6 }}>
          <InfoLine label={t('sales.detail.date')} value={day(row.date)} />
          <InfoLine label={t('sales.dispatch.sent')} value={`${format.numberSafe(row.litres)} ${t('sales.unit.litre')}`} />
          <InfoLine label={t('sales.dispatch.received')} value={row.received === null ? '–' : `${format.numberSafe(row.received)} ${t('sales.unit.litre')}`} />
          <InfoLine label={t('sales.dispatch.driver')} value={row.driver ?? '–'} />
          <InfoLine label={t('sales.detail.total')} value={format.moneySafe(row.amount)} strong />
        </View>
      </PurchasingSheetFrame>
      <ReceiptSheet
        visible={receiptOpen}
        row={row}
        onClose={() => setReceiptOpen(false)}
        onSaved={() => {
          setReceiptOpen(false);
          onChanged();
        }}
      />
      <ConfirmSheet
        visible={confirm}
        title={t('sales.dispatch.cancelTitle')}
        message={t('sales.dispatch.cancelMessage')}
        confirmLabel={t('sales.dispatch.cancel')}
        tone="destructive"
        loading={busy}
        onConfirm={() => void doCancel()}
        onCancel={() => setConfirm(false)}
      />
    </>
  );
}
