/**
 * Invoice detail and Receive payment sheets (T-20261222-galib-12). Detail: figures, payment history
 * (`GET /sales/:id/payments`, the web pages through every receivable to find it), Receive payment (`sales.create`) and
 * Cancel / Refund (`finance.reverse`, owner). Receive is ONE atomic call, `POST /sales/:id/payments` (payment +
 * allocation in one transaction; the web makes two). The `Idempotency-Key` is made when the sheet opens and reused for
 * every retry of that attempt, so a double tap or a timeout retry never collects twice. Online only (ADR-006 section 2).
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { Button } from '../components/actions/Button.tsx';
import { ReceiptSheet } from './DispatchSheets.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { TakaField } from './sell/TakaField.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { DateField } from '../purchasing/Pickers.tsx';
import { FieldHeader, InfoLine, PurchasingSheetFrame, type FooterAction } from '../purchasing/PurchasingSheetFrame.tsx';
import { parseDay } from '../purchasing/purchasing-model.ts';
import {
  DISPATCH_STATUS_KEY,
  DISPATCH_TONE,
  INVOICE_DISPLAY_KEY,
  INVOICE_TONE,
  LINE_TYPE_KEY,
  PAY_METHODS,
  addDays,
  buildReceiveBody,
  canConfirmReceipt,
  canReceive,
  shortfall,
  emptyReceive,
  invoiceDisplay,
  messageOf,
  newIdempotencyKey,
  reverseAction,
  validateReceive,
  type InvoiceRow,
  type PaymentView,
  type ReceiveDraft,
  type ReceiveErrors,
} from './sales-model.ts';
import { useSalePayments } from './useSales.ts';
import { SkeletonList } from '../components/display/Skeleton.tsx';

function useDayLabel() {
  const format = useFormat();
  return (day: string | null): string => {
    const date = day ? parseDay(day.slice(0, 10)) : null;
    return date ? format.dateSafe(date) : '–';
  };
}

/* ------------------------------------------------------------------ receive */

export interface ReceiveTarget {
  saleId: string;
  due: number;
  title: string;
}

export function ReceiveSheet({ visible, target, onClose, onReceived }: { visible: boolean; target: ReceiveTarget | null; onClose: () => void; onReceived: () => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const { client } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';

  const [draft, setDraft] = useState<ReceiveDraft>(() => emptyReceive(0, todayIso()));
  const [errors, setErrors] = useState<ReceiveErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const guard = useRef(false); // synchronous: a double tap must not post twice (LESSONS 2026-12-07)
  const key = useRef('');

  useEffect(() => {
    if (!visible || !target) return;
    setDraft(emptyReceive(target.due, todayIso()));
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
    const found = validateReceive(draft, target.due, today);
    setErrors(found);
    if (found.amount || found.date) {
      setFormError(t('sales.fixErrors'));
      return;
    }
    guard.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      await client.post(`/sales/${target.saleId}/payments`, buildReceiveBody(draft), { headers: { 'Idempotency-Key': key.current } });
      toast.show({ message: t('sales.receive.saved'), tone: 'success', bottomOffset: 90 });
      onReceived();
    } catch (error) {
      setFormError(messageOf(error) || t('sales.receive.failed'));
      guard.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('sales.receive.title')}
      subtitle={target.title}
      onClose={onClose}
      busy={submitting}
      error={formError}
      notice={offline ? t('sales.offlineNote') : null}
      testID="sales-receive"
      actions={[{ label: t('sales.receive.submit'), onPress: () => void submit(), loading: submitting, disabled: offline, testID: 'sales-receive-submit' }]}
    >
      <InfoLine label={t('sales.detail.due')} value={format.moneySafe(target.due)} strong tone="destructiveText" testID="sales-receive-due" />
      <TakaField
        label={`${t('sales.receive.amount')} *`}
        value={draft.amount}
        onChange={(v) => {
          setDraft((d) => ({ ...d, amount: v }));
          setErrors((e) => ({ ...e, amount: undefined }));
        }}
        error={errors.amount ? t(errors.amount) : undefined}
        testID="sales-receive-amount"
      />
      <View style={{ gap: 6 }}>
        <FieldHeader label={t('sales.receive.method')} required />
        <ChipGroup accessibilityLabel={t('sales.receive.method')}>
          {PAY_METHODS.map((m) => (
            <Chip key={m.key} label={t(m.labelKey)} selected={draft.method === m.key} onPress={() => setDraft((d) => ({ ...d, method: m.key }))} testID={`sales-receive-method-${m.key}`} />
          ))}
        </ChipGroup>
      </View>
      <DateField
        label={t('sales.receive.date')}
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
        testID="sales-receive-date"
      />
      <TextField label={t('sales.receive.reference')} value={draft.reference} onChangeText={(v) => setDraft((d) => ({ ...d, reference: v }))} optional testID="sales-receive-reference" />
    </PurchasingSheetFrame>
  );
}

/* ------------------------------------------------------------------ detail */

function PaymentList({ payments, status }: { payments: PaymentView[]; status: 'loading' | 'ready' | 'error' }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDayLabel();
  const { colors, tokens } = useTheme();
  const methodKey = (m: string) => PAY_METHODS.find((x) => x.key === m)?.labelKey;
  return (
    <View style={{ gap: tokens.spacing.xs }} testID="sales-detail-payments">
      <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
        {t('sales.detail.payments')}
      </Text>
      {status === 'loading' ? <SkeletonList rows={2} /> : null}
      {status === 'error' ? (
        <Text role="label" color="destructiveText" testID="sales-detail-payments-error">
          {t('sales.loadFailed')}
        </Text>
      ) : null}
      {status === 'ready' && payments.length === 0 ? (
        <Text role="caption" color="mutedForeground" testID="sales-detail-payments-empty">
          {t('sales.detail.noPayments')}
        </Text>
      ) : null}
      {payments.map((p) => {
        const mk = methodKey(p.method);
        const method = mk ? t(mk) : p.method;
        return (
          <View
            key={p.id}
            accessible
            accessibilityLabel={`${day(p.date)}, ${method}, ${format.moneySafe(p.amount)}`}
            style={{ padding: tokens.spacing.sm, borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, gap: 2 }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text role="label" weight="semibold" color="foreground">
                {format.moneySafe(p.amount)}
              </Text>
              <Text role="caption" color="mutedForeground">{`${method} · ${day(p.date)}`}</Text>
            </View>
            {p.reference ? (
              <Text role="caption" color="mutedForeground">
                {p.reference}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

export interface InvoiceDetailSheetProps {
  row: InvoiceRow | null;
  onClose: () => void;
  onChanged: () => void;
}

export function InvoiceDetailSheet({ row, onClose, onChanged }: InvoiceDetailSheetProps) {
  if (!row) return null;
  // Keyed by the sale, so the payment list of one invoice never shows under another.
  return <InvoiceDetailContent key={row.id} row={row} onClose={onClose} onChanged={onChanged} />;
}

function InvoiceDetailContent({ row, onClose, onChanged }: { row: InvoiceRow; onClose: () => void; onChanged: () => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDayLabel();
  const { tokens } = useTheme();
  const { client, permissions } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';
  const payments = useSalePayments(row.id);
  const [receiveTarget, setReceiveTarget] = useState<ReceiveTarget | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const display = invoiceDisplay(row, todayIso());
  const action = reverseAction(row);
  const canCollect = can(permissions, 'sales.create') && canReceive(row);
  const canReverse = can(permissions, 'finance.reverse') && action !== null;

  const doReverse = async () => {
    if (!action) return;
    setBusy(true);
    try {
      await client.post(`/sales/${row.id}/${action}`, {});
      setConfirm(false);
      toast.show({ message: t(action === 'refund' ? 'sales.detail.refunded' : 'sales.detail.cancelled'), tone: 'success', bottomOffset: 90 });
      onChanged();
    } catch (e) {
      setConfirm(false);
      setError(messageOf(e) || t('sales.detail.reverseFailed'));
    } finally {
      setBusy(false);
    }
  };

  const actions: FooterAction[] = [];
  if (canReverse && action) {
    actions.push({ label: t(action === 'refund' ? 'sales.detail.refund' : 'sales.detail.cancel'), onPress: () => setConfirm(true), variant: 'secondary', disabled: offline, testID: 'sales-detail-reverse' });
  }
  if (canCollect) {
    actions.push({ label: t('sales.detail.receive'), onPress: () => setReceiveTarget({ saleId: row.id, due: row.due, title: row.number }), disabled: offline, testID: 'sales-detail-receive' });
  }

  return (
    <>
      <PurchasingSheetFrame
        visible
        title={row.number}
        subtitle={row.customerName ?? t('sales.customer.walkIn')}
        onClose={onClose}
        noCancel
        busy={busy}
        error={error}
        testID="sales-detail"
        actions={actions}
      >
        <StatusBadge tone={INVOICE_TONE[display]} label={t(INVOICE_DISPLAY_KEY[display])} testID="sales-detail-status" />
        <View style={{ gap: tokens.spacing.xs }}>
          <InfoLine label={t('sales.detail.date')} value={day(row.date)} />
          {row.lineType ? <InfoLine label={t('sales.detail.product')} value={`${t(LINE_TYPE_KEY[row.lineType])}${row.lineDescription && !row.delivery ? ` · ${row.lineDescription}` : ''}`} /> : null}
          <InfoLine label={t('sales.detail.total')} value={format.moneySafe(row.total)} strong testID="sales-detail-total" />
          <InfoLine label={t('sales.detail.paid')} value={format.moneySafe(row.paid)} testID="sales-detail-paid" />
          <InfoLine
            label={t('sales.detail.due')}
            value={format.moneySafe(row.due)}
            tone={row.due > 0.004 && row.status === 'CONFIRMED' ? 'destructiveText' : 'foreground'}
            strong
            testID="sales-detail-due"
          />
          {row.dueDate && row.due > 0.004 && row.status === 'CONFIRMED' ? <InfoLine label={t('sales.detail.dueDate')} value={day(row.dueDate)} /> : null}
        </View>
        {row.delivery ? (
          <View style={{ gap: tokens.spacing.xs }} testID="sales-detail-delivery">
            <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
              {t('sales.detail.delivery')}
            </Text>
            <View style={{ alignSelf: 'flex-start' }}>
              <StatusBadge tone={DISPATCH_TONE[row.delivery.status]} label={t(DISPATCH_STATUS_KEY[row.delivery.status])} testID="sales-delivery-status" />
            </View>
            <InfoLine label={t('sales.dispatch.sent')} value={`${format.numberSafe(row.delivery.litres, { fractionDigits: 2 })} ${t('sales.unit.litre')}`} />
            <InfoLine label={t('sales.dispatch.received')} value={row.delivery.received === null ? '–' : `${format.numberSafe(row.delivery.received, { fractionDigits: 2 })} ${t('sales.unit.litre')}`} />
            {shortfall(row.delivery.litres, row.delivery.received) !== 0 ? (
              <Text role="label" color="mutedForeground" testID="sales-delivery-gap">
                {t(shortfall(row.delivery.litres, row.delivery.received) > 0 ? 'sales.receipt.short' : 'sales.receipt.over', { litres: format.numberSafe(Math.abs(shortfall(row.delivery.litres, row.delivery.received)), { fractionDigits: 2 }) })}
              </Text>
            ) : null}
            <InfoLine label={t('sales.dispatch.driver')} value={row.delivery.driver ?? '–'} />
            {can(permissions, 'finance.update') && canConfirmReceipt(row.delivery) ? (
              <Button label={t('sales.dispatch.confirmReceipt')} variant="secondary" size="md" onPress={() => setReceiptOpen(true)} disabled={offline} testID="sales-delivery-receipt" />
            ) : null}
          </View>
        ) : null}
        <PaymentList payments={payments.data ?? []} status={payments.status} />
      </PurchasingSheetFrame>
      <ReceiveSheet
        visible={receiveTarget !== null}
        target={receiveTarget}
        onClose={() => setReceiveTarget(null)}
        onReceived={() => {
          setReceiveTarget(null);
          payments.reload();
          onChanged();
        }}
      />
      <ReceiptSheet
        visible={receiptOpen}
        row={row.delivery}
        onClose={() => setReceiptOpen(false)}
        onSaved={() => {
          setReceiptOpen(false);
          onChanged();
        }}
      />
      <ConfirmSheet
        visible={confirm}
        title={t(action === 'refund' ? 'sales.detail.refundTitle' : 'sales.detail.cancelTitle')}
        message={`${t(action === 'refund' ? 'sales.detail.refundMessage' : 'sales.detail.cancelMessage')}${row.delivery ? ` ${t('sales.detail.deliveryCancels')}` : ''}`}
        confirmLabel={t(action === 'refund' ? 'sales.detail.refund' : 'sales.detail.cancel')}
        tone="destructive"
        loading={busy}
        onConfirm={() => void doReverse()}
        onCancel={() => setConfirm(false)}
      />
    </>
  );
}
