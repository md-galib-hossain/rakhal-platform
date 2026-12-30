/**
 * Finance sheets (T-20261224-galib-06): filter, transaction detail, wallet details and opening balance. All use the
 * pinned-footer frame (LESSONS 2026-12-16). Wallet writes are online only and guarded against a double tap.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FieldHeader, InfoLine, PurchasingSheetFrame } from '../purchasing/PurchasingSheetFrame.tsx';
import { messageOf } from '../purchasing/purchasing-model.ts';
import { TakaField } from '../sales/sell/TakaField.tsx';
import {
  MFS_PROVIDERS,
  TRANSACTION_TYPES,
  accountBody,
  cashKey,
  draftOf,
  typeKey,
  validateAccount,
  type Account,
  type AccountDraft,
  type AccountErrors,
  type TransactionPeriod,
  type TransactionRow,
} from './finance-model.ts';
import { useMoney } from './useMoney.ts';
import type { MessageKey } from '../i18n/messages.ts';

/* ------------------------------------------------------------------ filter */

export interface FilterSheetProps<P extends TransactionPeriod> {
  visible: boolean;
  periods: readonly { key: P; labelKey: MessageKey }[];
  period: P;
  onPeriod: (period: P) => void;
  /** Transaction type filter; left out for the overview and the reports. */
  type?: string | null;
  onType?: (type: string | null) => void;
  onReset: () => void;
  onClose: () => void;
}

export function FilterSheet<P extends TransactionPeriod>({ visible, periods, period, onPeriod, type, onType, onReset, onClose }: FilterSheetProps<P>) {
  const { t } = useLocale();
  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('purchasing.filter.title')}
      onClose={onClose}
      noCancel
      testID="finance-filter"
      actions={[
        { label: t('purchasing.filter.reset'), onPress: onReset, variant: 'secondary', testID: 'finance-filter-reset' },
        { label: t('purchasing.filter.done'), onPress: onClose, testID: 'finance-filter-done' },
      ]}
    >
      <View style={{ gap: 6 }}>
        <FieldHeader label={t('purchasing.filter.period')} required />
        <ChipGroup accessibilityLabel={t('purchasing.filter.period')}>
          {periods.map((p) => (
            <Chip key={p.key} label={t(p.labelKey)} selected={period === p.key} onPress={() => onPeriod(p.key)} testID={`finance-filter-period-${p.key}`} />
          ))}
        </ChipGroup>
      </View>
      {onType ? (
        <View style={{ gap: 6 }}>
          <FieldHeader label={t('finance.filter.type')} required />
          <ChipGroup accessibilityLabel={t('finance.filter.type')}>
            <Chip label={t('purchasing.filter.all')} selected={type === null} onPress={() => onType(null)} testID="finance-filter-type-all" />
            {TRANSACTION_TYPES.map((key) => (
              <Chip key={key} label={t(typeKey(key))} selected={type === key} onPress={() => onType(key)} testID={`finance-filter-type-${key}`} />
            ))}
          </ChipGroup>
        </View>
      ) : null}
    </PurchasingSheetFrame>
  );
}

/* ------------------------------------------------------------------ transaction detail */

export function TransactionSheet({ row, onClose }: { row: TransactionRow | null; onClose: () => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const money = useMoney();
  if (!row) return null;
  return (
    <PurchasingSheetFrame visible title={t(typeKey(row.type))} subtitle={row.reference ?? undefined} onClose={onClose} testID="finance-transaction">
      {row.reversed ? <StatusBadge tone="neutral" label={t('finance.reversed')} /> : null}
      <InfoLine label={t('finance.detail.amount')} value={money(row.amount)} strong testID="finance-transaction-amount" />
      {cashKey(row.cash) === 'finance.cash.none' ? (
        <Text role="label" color="mutedForeground" testID="finance-transaction-cash">
          {t('finance.cash.none')}
        </Text>
      ) : (
        <InfoLine
          label={t(cashKey(row.cash))}
          value={money(Math.abs(row.cash))}
          tone={row.cash < 0 ? 'destructiveText' : 'primaryText'}
          testID="finance-transaction-cash"
        />
      )}
      <InfoLine label={t('finance.detail.date')} value={format.dateTimeSafe(new Date(row.at))} />
      {row.party ? <InfoLine label={t('finance.detail.party')} value={row.party} /> : null}
      {row.accounts.length > 0 ? <InfoLine label={t('finance.detail.account')} value={row.accounts.join(', ')} /> : null}
      {row.createdBy ? <InfoLine label={t('finance.detail.createdBy')} value={row.createdBy} /> : null}
    </PurchasingSheetFrame>
  );
}

/* ------------------------------------------------------------------ wallet */

function useSave(visible: boolean, onSaved: () => void) {
  const { t } = useLocale();
  const toast = useToast();
  const sync = useSync();
  const offline = sync.snapshot.state === 'offline';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guard = useRef(false); // synchronous: a double tap must not post twice (LESSONS 2026-12-07)

  useEffect(() => {
    if (!visible) return;
    setBusy(false);
    setError(null);
    guard.current = false;
  }, [visible]);

  const save = async (send: () => Promise<unknown>) => {
    if (guard.current || offline) return;
    guard.current = true;
    setBusy(true);
    setError(null);
    try {
      await send();
      sync.invalidate(['finance', 'dashboard']);
      toast.show({ message: t('finance.wallet.saved'), tone: 'success', bottomOffset: 90 });
      onSaved();
    } catch (e) {
      setError(messageOf(e) || t('finance.wallet.saveFailed'));
      guard.current = false;
      setBusy(false);
    }
  };

  return { busy, error, save, offline, notice: offline ? t('finance.wallet.offline') : null };
}

export function AccountSheet({ visible, account, onClose, onSaved }: { visible: boolean; account: Account; onClose: () => void; onSaved: () => void }) {
  const { t } = useLocale();
  const { client } = useAuth();
  const { tokens } = useTheme();
  const { busy, error, save, offline, notice } = useSave(visible, onSaved);
  const [draft, setDraft] = useState<AccountDraft>(() => draftOf(account));
  const [errors, setErrors] = useState<AccountErrors>({});

  useEffect(() => {
    if (!visible) return;
    setDraft(draftOf(account));
    setErrors({});
    // Only when the sheet opens: a background refresh of the account must not wipe what is being typed.
  }, [visible]);

  const set = (field: keyof AccountDraft) => (value: string) => setDraft((d) => ({ ...d, [field]: value }));
  const field = (key: keyof AccountDraft, labelKey: MessageKey, optional = false) => (
    <TextField
      label={optional ? `${t(labelKey)} (${t('field.optional')})` : `${t(labelKey)} *`}
      value={draft[key]}
      onChangeText={set(key)}
      error={errors[key as keyof AccountErrors] ? t(errors[key as keyof AccountErrors]!) : undefined}
      testID={`finance-account-${key}`}
    />
  );

  const submit = () => {
    const found = validateAccount(account, draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    void save(() => client.patch(`/finance/accounts/${account.id}`, accountBody(account, draft)));
  };

  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('finance.wallet.edit')}
      onClose={onClose}
      busy={busy}
      error={error}
      notice={notice}
      testID="finance-account"
      actions={[{ label: t('finance.wallet.save'), onPress: submit, loading: busy, disabled: offline, testID: 'finance-account-save' }]}
    >
      <View style={{ gap: tokens.spacing.sm }}>
        {field('name', 'finance.wallet.name')}
        {account.bank ? (
          <>
            {field('bankName', 'finance.wallet.bankName')}
            {field('accountNumber', 'finance.wallet.accountNumber')}
            {field('branch', 'finance.wallet.branch', true)}
          </>
        ) : null}
        {account.mfs ? (
          <>
            <FieldHeader label={t('finance.wallet.provider')} required />
            <ChipGroup accessibilityLabel={t('finance.wallet.provider')}>
              {MFS_PROVIDERS.map((p) => (
                <Chip key={p.key} label={t(p.labelKey)} selected={draft.provider === p.key} onPress={() => set('provider')(p.key)} testID={`finance-account-provider-${p.key}`} />
              ))}
            </ChipGroup>
            {field('phoneNumber', 'finance.wallet.phone')}
            {field('accountType', 'finance.wallet.accountType', true)}
          </>
        ) : null}
      </View>
    </PurchasingSheetFrame>
  );
}

export function OpeningBalanceSheet({ visible, account, onClose, onSaved }: { visible: boolean; account: Account; onClose: () => void; onSaved: () => void }) {
  const { t } = useLocale();
  const { client } = useAuth();
  const { busy, error, save, offline, notice } = useSave(visible, onSaved);
  // The API does not return the current opening balance, so the field starts empty (never a guessed figure).
  const [amount, setAmount] = useState<number | null>(null);

  useEffect(() => {
    if (visible) setAmount(null);
  }, [visible]);

  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('finance.wallet.opening')}
      subtitle={account.name}
      onClose={onClose}
      busy={busy}
      error={error}
      notice={notice}
      testID="finance-opening"
      actions={[
        {
          label: t('finance.wallet.save'),
          onPress: () => {
            if (amount === null) return;
            void save(() => client.patch(`/finance/accounts/${account.id}/opening-balance`, { openingBalance: amount }));
          },
          loading: busy,
          disabled: offline || amount === null,
          testID: 'finance-opening-save',
        },
      ]}
    >
      <TakaField label={t('finance.wallet.openingAmount')} value={amount} onChange={setAmount} step={500} hint={t('finance.wallet.openingHint')} testID="finance-opening-amount" />
    </PurchasingSheetFrame>
  );
}
