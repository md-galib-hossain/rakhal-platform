/**
 * Purchase and expense detail sheets (T-20261221-galib-02). Purchase: lines WITH item names and units (one request, the
 * web needs one per line), figures, payment history (`GET /purchasing/payables/:id/payments`, the web loads every
 * payment of the farm), Pay and Void. Expense: figures, payment history, Pay and Void (HEALTH / BREEDING expenses are
 * posted by their own modules and cannot be voided here, finding W7). Pay needs `purchasing.create`, Void needs
 * `finance.reverse` (owner). The server refuses to void a document that has a payment allocated; its message is shown.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { PaySheet, type PayTarget } from './PaySheet.tsx';
import { InfoLine, PurchasingSheetFrame, type FooterAction } from './PurchasingSheetFrame.tsx';
import {
  EXPENSE_CATEGORY_KEY,
  ITEM_KIND_KEY,
  PAY_DISPLAY_KEY,
  PAY_TONE,
  canVoidExpense,
  messageOf,
  parseDay,
  parsePayments,
  parsePurchaseDetail,
  payDisplay,
  type ExpenseCategory,
  type ExpenseRow,
  type PaymentView,
  type PurchaseDetail,
  type PurchaseRow,
} from './purchasing-model.ts';
import type { MessageKey } from '../i18n/messages.ts';

function useDayLabel() {
  const format = useFormat();
  return (day: string | null): string => {
    const date = day ? parseDay(day.slice(0, 10)) : null;
    return date ? format.dateSafe(date) : '–';
  };
}

function usePayments(payableId: string | null, reloadKey: number) {
  const { client } = useAuth();
  const [payments, setPayments] = useState<PaymentView[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  useEffect(() => {
    if (!payableId) {
      setPayments([]);
      setStatus('idle');
      return;
    }
    let active = true;
    setStatus('loading');
    client
      .get<unknown>(`/purchasing/payables/${payableId}/payments`)
      .then((res) => {
        if (!active) return;
        setPayments(parsePayments(res.data));
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [client, payableId, reloadKey]);
  return { payments, status };
}

const METHOD_KEY: Record<string, MessageKey> = {
  CASH: 'purchasing.method.cash',
  BANK_TRANSFER: 'purchasing.method.bankTransfer',
  MFS: 'purchasing.method.mfs',
};

function PaymentHistory({ payments, status, hasPayable }: { payments: PaymentView[]; status: 'idle' | 'loading' | 'ready' | 'error'; hasPayable: boolean }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDayLabel();
  const { colors, tokens } = useTheme();
  return (
    <View style={{ gap: tokens.spacing.xs }} testID="purchasing-payment-history">
      <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
        {t('purchasing.detail.payments')}
      </Text>
      {status === 'loading' ? (
        <ActivityIndicator accessibilityLabel={t('inventory.loading')} />
      ) : status === 'error' ? (
        <Text role="label" color="destructiveText">
          {t('purchasing.loadFailed')}
        </Text>
      ) : payments.length === 0 ? (
        <Text role="label" color="mutedForeground" testID="purchasing-payment-history-empty">
          {hasPayable ? t('purchasing.detail.noPayments') : t('purchasing.detail.paidAtCounter')}
        </Text>
      ) : (
        payments.map((p) => (
          <View
            key={p.id}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              gap: tokens.spacing.sm,
              padding: tokens.spacing.sm,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text role="label" weight="semibold" color="foreground">
                {format.moneySafe(p.amount)}
              </Text>
              <Text role="caption" color="mutedForeground">
                {[day(p.date), METHOD_KEY[p.method] ? t(METHOD_KEY[p.method]!) : p.method, p.reference].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </View>
        ))
      )}
    </View>
  );
}

/* ------------------------------------------------------------------ purchase */

export interface PurchaseDetailSheetProps {
  row: PurchaseRow | null;
  onClose: () => void;
  onChanged: () => void;
}

export function PurchaseDetailSheet({ row, onClose, onChanged }: PurchaseDetailSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDayLabel();
  const { colors, tokens } = useTheme();
  const { client, permissions } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';
  const [detail, setDetail] = useState<PurchaseDetail | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reloadKey, setReloadKey] = useState(0);
  const [payTarget, setPayTarget] = useState<PayTarget | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = row?.id ?? null;

  useEffect(() => {
    if (!id) return;
    let active = true;
    setStatus('loading');
    setError(null);
    client
      .get<unknown>(`/purchasing/purchases/${id}`)
      .then((res) => {
        if (!active) return;
        const parsed = parsePurchaseDetail(res.data);
        setDetail(parsed);
        setStatus(parsed ? 'ready' : 'error');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [client, id, reloadKey]);

  const live = detail && detail.id === id ? detail : null;
  const { payments, status: payStatus } = usePayments(live?.payableId ?? null, reloadKey);

  const doVoid = useCallback(async () => {
    if (!id) return;
    setBusy(true);
    try {
      await client.post(`/purchasing/purchases/${id}/void`, {});
      setConfirmVoid(false);
      toast.show({ message: t('purchasing.detail.voided'), tone: 'success', bottomOffset: 90 });
      onChanged();
    } catch (e) {
      setConfirmVoid(false);
      setError(messageOf(e) || t('purchasing.detail.voidFailed'));
    } finally {
      setBusy(false);
    }
  }, [client, id, onChanged, t, toast]);

  if (!row) return null;
  const view = live ?? row;
  const display = payDisplay({ voided: view.voided, paid: view.paid, outstanding: view.outstanding, dueDate: view.dueDate }, todayIso());
  const canPay = can(permissions, 'purchasing.create') && !view.voided && view.outstanding > 0.004 && live?.payableId != null;
  const canVoid = can(permissions, 'finance.reverse') && !view.voided;
  const actions: FooterAction[] = [];
  if (canVoid) actions.push({ label: t('purchasing.detail.void'), onPress: () => setConfirmVoid(true), variant: 'secondary', disabled: offline, testID: 'purchasing-detail-void' });
  if (canPay && live?.payableId) {
    actions.push({
      label: t('purchasing.detail.pay'),
      onPress: () => setPayTarget({ payableId: live.payableId!, outstanding: view.outstanding, title: view.number }),
      disabled: offline,
      testID: 'purchasing-detail-pay',
    });
  }

  return (
    <>
      <PurchasingSheetFrame
        visible
        title={view.number}
        subtitle={view.supplierName ?? t('purchasing.supplier.none')}
        onClose={onClose}
        noCancel
        busy={busy}
        error={error}
        testID="purchasing-detail"
        actions={actions}
      >
        <StatusBadge tone={PAY_TONE[display]} label={t(PAY_DISPLAY_KEY[display])} testID="purchasing-detail-status" />
        <View style={{ gap: tokens.spacing.xs }}>
          <InfoLine label={t('purchasing.detail.date')} value={day(view.date)} />
          <InfoLine label={t('purchasing.detail.total')} value={format.moneySafe(view.total)} strong testID="purchasing-detail-total" />
          <InfoLine label={t('purchasing.detail.paid')} value={format.moneySafe(view.paid)} testID="purchasing-detail-paid" />
          <InfoLine
            label={t('purchasing.detail.owed')}
            value={format.moneySafe(view.outstanding)}
            tone={view.outstanding > 0.004 && !view.voided ? 'destructiveText' : 'foreground'}
            strong
            testID="purchasing-detail-owed"
          />
          {view.dueDate && view.outstanding > 0.004 && !view.voided ? <InfoLine label={t('purchasing.detail.due')} value={day(view.dueDate)} /> : null}
        </View>
        {status === 'loading' ? <ActivityIndicator accessibilityLabel={t('inventory.loading')} /> : null}
        {status === 'error' ? (
          <Text role="label" color="destructiveText" testID="purchasing-detail-error">
            {t('purchasing.loadFailed')}
          </Text>
        ) : null}
        {live ? (
          <>
            <View style={{ gap: tokens.spacing.xs }} testID="purchasing-detail-lines">
              <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                {t('purchasing.record.items')}
              </Text>
              {live.lines.map((l) => (
                <View
                  key={l.id}
                  accessible
                  accessibilityLabel={`${l.name}, ${format.numberSafe(l.quantity)} ${l.unit}, ${format.moneySafe(l.total)}`}
                  style={{
                    padding: tokens.spacing.sm,
                    borderRadius: tokens.radius.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    gap: 2,
                  }}
                >
                  <Text role="label" weight="semibold" color="foreground">
                    {l.name || '–'}
                  </Text>
                  <Text role="caption" color="mutedForeground">
                    {`${l.kind ? `${t(ITEM_KIND_KEY[l.kind])} · ` : ''}${format.numberSafe(l.quantity)} ${l.unit} × ${format.moneySafe(l.unitCost)} = ${format.moneySafe(l.total)}`}
                  </Text>
                </View>
              ))}
            </View>
            <PaymentHistory payments={payments} status={payStatus} hasPayable={live.payableId !== null} />
            {live.notes ? <InfoLine label={t('purchasing.notes')} value={live.notes} /> : null}
          </>
        ) : null}
      </PurchasingSheetFrame>
      <PaySheet
        visible={payTarget !== null}
        target={payTarget}
        onClose={() => setPayTarget(null)}
        onPaid={() => {
          setPayTarget(null);
          setReloadKey((n) => n + 1);
          onChanged();
        }}
      />
      <ConfirmSheet
        visible={confirmVoid}
        title={t('purchasing.detail.voidTitle')}
        message={t('purchasing.detail.voidMessage')}
        confirmLabel={t('purchasing.detail.void')}
        tone="destructive"
        loading={busy}
        onConfirm={() => void doVoid()}
        onCancel={() => setConfirmVoid(false)}
      />
    </>
  );
}

/* ------------------------------------------------------------------ expense */

export interface ExpenseDetailSheetProps {
  row: ExpenseRow | null;
  onClose: () => void;
  onChanged: () => void;
}

export function ExpenseDetailSheet({ row, onClose, onChanged }: ExpenseDetailSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDayLabel();
  const { tokens } = useTheme();
  const { client, permissions } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';
  const [reloadKey, setReloadKey] = useState(0);
  const [payTarget, setPayTarget] = useState<PayTarget | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { payments, status: payStatus } = usePayments(row?.payableId ?? null, reloadKey);

  useEffect(() => {
    setError(null);
  }, [row?.id]);

  const doVoid = useCallback(async () => {
    if (!row) return;
    setBusy(true);
    try {
      await client.post(`/purchasing/expenses/${row.id}/void`, {});
      setConfirmVoid(false);
      toast.show({ message: t('purchasing.detail.voided'), tone: 'success', bottomOffset: 90 });
      onChanged();
    } catch (e) {
      setConfirmVoid(false);
      setError(messageOf(e) || t('purchasing.detail.voidFailed'));
    } finally {
      setBusy(false);
    }
  }, [client, row, onChanged, t, toast]);

  if (!row) return null;
  const display = payDisplay({ voided: row.voided, paid: row.paid, outstanding: row.outstanding, dueDate: row.dueDate }, todayIso());
  const category = row.category as ExpenseCategory;
  const categoryLabel = EXPENSE_CATEGORY_KEY[category] ? t(EXPENSE_CATEGORY_KEY[category]) : row.category;
  const ownedElsewhere = !row.voided && !canVoidExpense(row);
  const canPay = can(permissions, 'purchasing.create') && !row.voided && row.outstanding > 0.004 && row.payableId !== null;
  const canVoid = can(permissions, 'finance.reverse') && canVoidExpense(row);
  const actions: FooterAction[] = [];
  if (canVoid) actions.push({ label: t('purchasing.detail.void'), onPress: () => setConfirmVoid(true), variant: 'secondary', disabled: offline, testID: 'purchasing-detail-void' });
  if (canPay && row.payableId) {
    actions.push({
      label: t('purchasing.detail.pay'),
      onPress: () => setPayTarget({ payableId: row.payableId!, outstanding: row.outstanding, title: row.description }),
      disabled: offline,
      testID: 'purchasing-detail-pay',
    });
  }

  return (
    <>
      <PurchasingSheetFrame
        visible
        title={row.description || categoryLabel}
        subtitle={categoryLabel}
        onClose={onClose}
        noCancel
        busy={busy}
        error={error}
        testID="purchasing-expense-detail"
        actions={actions}
      >
        <StatusBadge tone={PAY_TONE[display]} label={t(PAY_DISPLAY_KEY[display])} testID="purchasing-detail-status" />
        <View style={{ gap: tokens.spacing.xs }}>
          <InfoLine label={t('purchasing.detail.date')} value={day(row.date)} />
          <InfoLine label={t('purchasing.detail.total')} value={format.moneySafe(row.amount)} strong testID="purchasing-detail-total" />
          <InfoLine label={t('purchasing.detail.paid')} value={format.moneySafe(row.paid)} testID="purchasing-detail-paid" />
          <InfoLine
            label={t('purchasing.detail.owed')}
            value={format.moneySafe(row.outstanding)}
            tone={row.outstanding > 0.004 && !row.voided ? 'destructiveText' : 'foreground'}
            strong
            testID="purchasing-detail-owed"
          />
          {row.supplierName ? <InfoLine label={t('purchasing.supplier.label')} value={row.supplierName} /> : null}
          {row.dueDate && row.outstanding > 0.004 && !row.voided ? <InfoLine label={t('purchasing.detail.due')} value={day(row.dueDate)} /> : null}
        </View>
        {ownedElsewhere ? (
          <Text role="caption" color="mutedForeground" testID="purchasing-expense-owned-elsewhere">
            {t('purchasing.expense.postedByModule')}
          </Text>
        ) : null}
        <PaymentHistory payments={payments} status={payStatus} hasPayable={row.payableId !== null} />
        {row.notes ? <InfoLine label={t('purchasing.notes')} value={row.notes} /> : null}
      </PurchasingSheetFrame>
      <PaySheet
        visible={payTarget !== null}
        target={payTarget}
        onClose={() => setPayTarget(null)}
        onPaid={() => {
          setPayTarget(null);
          setReloadKey((n) => n + 1);
          onChanged();
        }}
      />
      <ConfirmSheet
        visible={confirmVoid}
        title={t('purchasing.detail.voidTitle')}
        message={t('purchasing.detail.voidMessage')}
        confirmLabel={t('purchasing.detail.void')}
        tone="destructive"
        loading={busy}
        onConfirm={() => void doVoid()}
        onCancel={() => setConfirmVoid(false)}
      />
    </>
  );
}
