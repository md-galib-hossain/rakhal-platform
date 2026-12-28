/**
 * Finance hub (T-20261224-galib-06). Same page format as Sales: KPI tiles that scroll away, then ONE sticky block
 * (title + filter, segment chips Overview | Transactions | Reports | Wallet) over a single FlatList. Reads need
 * `finance.read`; the Wallet needs `finance.accounts`; payable aging also needs `purchasing.read`. The receivable and
 * payable totals open the Sales invoices / Purchasing lists filtered to what is still owed: there is no second due
 * list here. Online only (ADR-006 section 2). ADR-007: no shadows.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { BarLine, DayHeader, GroupRow, Section } from '../components/display/GroupList.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { FilterChips, type FilterChipOption } from '../components/forms/FilterChips.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { FilterIcon } from '../cattle/CattleIcons.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { InfoLine } from '../purchasing/PurchasingSheetFrame.tsx';
import { PurchasingKpiRow, type KpiTile } from '../purchasing/PurchasingKpiRow.tsx';
import { AccountSheet, FilterSheet, OpeningBalanceSheet, TransactionSheet } from './FinanceSheets.tsx';
import {
  ACCOUNT_TYPE_KEY,
  AGING_KEY,
  DEFAULT_TRANSACTION_FILTERS,
  FINANCE_PERIODS,
  FINANCE_TABS,
  MFS_PROVIDERS,
  REPORT_KINDS,
  TRANSACTION_PERIODS,
  cashKey,
  changeOf,
  ledgerKey,
  periodRange,
  typeKey,
  usesPeriod,
  visibleFinanceTabs,
  visibleReports,
  type Aging,
  type CashFlowLine,
  type FinancePeriod,
  type FinanceTab,
  type LedgerLine,
  type Metric,
  type ProfitLoss,
  type ReportKind,
  type TransactionFilters,
  type TransactionRow,
} from './finance-model.ts';
import {
  useCashFlow,
  useFinanceSummary,
  usePayableAging,
  useProfitLoss,
  useReceivableAging,
  useRecentTransactions,
  useTransactions,
  useWallet,
  type Wallet,
} from './useFinance.ts';

const FOG_HEIGHT = 16;

type Row =
  | { kind: 'controls'; key: 'controls' }
  | { kind: 'overview'; key: 'overview' }
  | { kind: 'reportHead'; key: 'reportHead' }
  | { kind: 'profitLoss'; key: 'profitLoss'; data: ProfitLoss }
  | { kind: 'cashTotals'; key: 'cashTotals' }
  | { kind: 'cashAccount'; key: string; line: CashFlowLine }
  | { kind: 'aging'; key: 'aging'; data: Aging; side: 'receivable' | 'payable' }
  | { kind: 'wallet'; key: 'wallet' }
  | { kind: 'day'; key: string; day: string }
  | { kind: 'txn'; key: string; row: TransactionRow; first: boolean; last: boolean }
  | { kind: 'state'; key: 'state' };

export function FinanceScreen() {
  return (
    <PermissionGate permission="finance.read">
      <FinanceContent />
    </PermissionGate>
  );
}

/** Opens the list that holds what is owed, already filtered. The stamp makes every tap apply the filter again. */
function openDues(side: 'receivable' | 'payable') {
  router.push({ pathname: side === 'receivable' ? '/sales' : '/purchasing', params: { dues: String(Date.now()) } });
}

/* ------------------------------------------------------------------ rows */

function TransactionCard({ row, first, last, onOpen }: { row: TransactionRow; first: boolean; last: boolean; onOpen: (row: TransactionRow) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const type = t(typeKey(row.type));
  const who = [row.party, row.reference].filter(Boolean).join(' · ') || row.accounts.join(', ');
  const amount = format.moneySafe(row.amount);
  const direction = t(cashKey(row.cash));
  const reversed = row.reversed ? t('finance.reversed') : null;
  return (
    <GroupRow
      label={[type, who, format.dateSafe(new Date(row.at)), amount, direction, reversed].filter(Boolean).join(', ')}
      first={first}
      last={last}
      onPress={() => onOpen(row)}
      testID={`finance-txn-${row.id}`}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8 }}>
          <Text role="label" weight="semibold" color="foreground" style={{ flexGrow: 1, flexShrink: 1 }}>
            {type}
          </Text>
          <Text role="label" color="foreground" style={{ fontWeight: '800' }}>
            {amount}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8, rowGap: 2 }}>
          <Text role="caption" color="mutedForeground" style={{ flexGrow: 1, flexShrink: 1 }}>
            {who}
          </Text>
          <Text role="caption" color={row.cash > 0.004 ? 'primaryText' : row.cash < -0.004 ? 'destructiveText' : 'mutedForeground'} style={{ flexGrow: 1, flexShrink: 1, textAlign: 'right' }}>
            {direction}
          </Text>
        </View>
        {reversed ? <StatusBadge tone="neutral" label={reversed} singleLine /> : null}
      </View>
    </GroupRow>
  );
}

/** Puts a day heading before each run of same-day rows (the server sends newest first). */
function groupByDay(list: readonly TransactionRow[], dayOf: (at: string) => string): Row[] {
  const days = list.map((row) => dayOf(row.at));
  return list.flatMap((row, i): Row[] => {
    const first = days[i - 1] !== days[i];
    const last = days[i + 1] !== days[i];
    const item: Row = { kind: 'txn', key: row.id, row, first, last };
    return first ? [{ kind: 'day', key: `day-${row.id}`, day: days[i]! }, item] : [item];
  });
}

/* ------------------------------------------------------------------ overview */

function Overview({
  summary,
  recent,
  onRetry,
  onSeeAll,
  onOpen,
}: {
  summary: ReturnType<typeof useFinanceSummary>;
  recent: ReturnType<typeof useRecentTransactions>;
  onRetry: () => void;
  onSeeAll: () => void;
  onOpen: (row: TransactionRow) => void;
}) {
  const { fontScale } = useWindowDimensions();
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  // Figures of another period never sit under this period's label: they are dropped if its load failed.
  const data = summary.failed && !summary.current ? null : summary.data;
  if (!data && summary.failed) return <ErrorState kind="network" onRetry={onRetry} testID="finance-overview-error" />;

  const tile = (key: string, labelKey: Parameters<typeof t>[0], value: Metric | null, isCost = false): KpiTile => {
    const change = value ? changeOf(value.changePct, isCost) : null;
    return {
      key,
      label: t(labelKey),
      value: value ? value.current : null,
      format: (n) => format.moneySafe(n),
      note: change ? { text: t(change.key, { pct: format.numberSafe(change.pct) }), tone: change.tone } : undefined,
    };
  };
  const rows = recent.data ?? [];
  return (
    <View style={{ gap: tokens.spacing.sm, paddingBottom: tokens.spacing.md }} testID="finance-overview">
      <View style={{ paddingHorizontal: tokens.spacing.md }}>
        <PurchasingKpiRow
          testID="finance-period"
          tiles={[
            tile('revenue', 'finance.kpi.revenue', data?.revenue ?? null),
            tile('expenses', 'finance.kpi.expenses', data?.expenses ?? null, true),
            tile('profit', 'finance.kpi.netProfit', data?.netProfit ?? null),
            tile('cash', 'finance.kpi.netCashFlow', data?.netCashFlow ?? null),
          ]}
        />
      </View>
      <View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: tokens.spacing.md, columnGap: tokens.spacing.sm }}>
          <Text role="label" color="foreground" style={{ fontWeight: '700', flexGrow: 1 }} accessibilityRole="header">
            {t('finance.recent.title')}
          </Text>
          {/* A content-sized Bangla label loses its last word on Android: give the button a definite width. */}
          <View style={{ minWidth: 120 * fontScale }}>
            <Button label={t('finance.recent.all')} variant="ghost" size="md" onPress={onSeeAll} testID="finance-see-all" />
          </View>
        </View>
        {recent.status === 'loading' ? (
          <View style={{ paddingHorizontal: tokens.spacing.md }}>
            <SkeletonList rows={3} />
          </View>
        ) : recent.status === 'error' ? (
          <ErrorState kind="network" onRetry={recent.reload} testID="finance-recent-error" />
        ) : rows.length === 0 ? (
          <Text role="caption" color="mutedForeground" style={{ paddingHorizontal: tokens.spacing.md }} testID="finance-recent-empty">
            {t('finance.transactions.emptyMessage')}
          </Text>
        ) : (
          rows.map((row, i) => <TransactionCard key={row.id} row={row} first={i === 0} last={i === rows.length - 1} onOpen={onOpen} />)
        )}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ reports */

function Padded({ children }: { children: ReactNode }) {
  const { tokens } = useTheme();
  return <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}>{children}</View>;
}

function ProfitLossView({ data }: { data: ProfitLoss }) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const name = (line: LedgerLine) => {
    const key = ledgerKey(line.code);
    return key ? t(key) : line.name;
  };
  const side = (title: string, lines: LedgerLine[], total: number, totalLabel: string, testID: string) => {
    const max = Math.max(0, ...lines.map((l) => l.amount));
    return (
      <Section title={title} testID={testID}>
        {lines.map((line) => (
          <BarLine key={line.code} label={name(line)} value={format.moneySafe(line.amount)} fraction={max > 0 ? Math.max(0, line.amount) / max : 0} />
        ))}
        <InfoLine label={totalLabel} value={format.moneySafe(total)} strong testID={`${testID}-total`} />
      </Section>
    );
  };
  return (
    <Padded>
      <View style={{ gap: tokens.spacing.sm }} testID="finance-profit-loss">
        {side(t('finance.kpi.revenue'), data.revenue, data.revenueTotal, t('finance.report.totalRevenue'), 'finance-pl-revenue')}
        {side(t('finance.kpi.expenses'), data.expenses, data.expensesTotal, t('finance.report.totalExpenses'), 'finance-pl-expenses')}
        <Section title={t('finance.kpi.netProfit')} testID="finance-pl-net">
          <InfoLine
            label={t(data.netProfit < 0 ? 'finance.report.loss' : 'finance.report.profit')}
            value={format.moneySafe(Math.abs(data.netProfit))}
            strong
            tone={data.netProfit < 0 ? 'destructiveText' : 'primaryText'}
            testID="finance-pl-net-value"
          />
        </Section>
      </View>
    </Padded>
  );
}

function CashLines({ figures }: { figures: Omit<CashFlowLine, 'id' | 'name'> }) {
  const { t } = useLocale();
  const format = useFormat();
  return (
    <>
      <InfoLine label={t('finance.cashFlow.opening')} value={format.moneySafe(figures.opening)} />
      <InfoLine label={t('finance.cash.in')} value={format.moneySafe(figures.inflow)} tone="primaryText" />
      <InfoLine label={t('finance.cash.out')} value={format.moneySafe(figures.outflow)} tone="destructiveText" />
      <InfoLine label={t('finance.cashFlow.closing')} value={format.moneySafe(figures.closing)} strong />
    </>
  );
}

function AgingView({ data, side, canOpen }: { data: Aging; side: 'receivable' | 'payable'; canOpen: boolean }) {
  const { t } = useLocale();
  const format = useFormat();
  const max = Math.max(0, ...data.buckets.map((b) => b.amount));
  const countKey = side === 'receivable' ? 'finance.aging.invoices' : 'finance.aging.bills';
  return (
    <Padded>
      <Section title={t(side === 'receivable' ? 'finance.report.receivable' : 'finance.report.payable')} testID={`finance-aging-${side}`}>
        <InfoLine label={t('finance.aging.total')} value={format.moneySafe(data.total)} strong testID={`finance-aging-${side}-total`} />
        <Text role="caption" color="mutedForeground">
          {t(countKey, { count: format.numberSafe(data.count) })}
        </Text>
        {data.buckets.map((b) => (
          <BarLine
            key={b.key}
            label={`${t(AGING_KEY[b.key])} · ${t(countKey, { count: format.numberSafe(b.count) })}`}
            value={format.moneySafe(b.amount)}
            fraction={max > 0 ? b.amount / max : 0}
          />
        ))}
        {canOpen && data.total > 0 ? (
          <Button label={t('finance.dues.open')} variant="secondary" size="md" onPress={() => openDues(side)} testID={`finance-aging-${side}-open`} />
        ) : null}
      </Section>
    </Padded>
  );
}

/* ------------------------------------------------------------------ wallet */

function WalletView({ wallet, onEdit, onOpening }: { wallet: Wallet; onEdit: () => void; onOpening: () => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const { account, balances } = wallet;
  if (!account || !balances) return null;
  const provider = account.mfs ? MFS_PROVIDERS.find((p) => p.key === account.mfs!.provider) : null;
  return (
    <Padded>
      <View style={{ gap: tokens.spacing.sm }} testID="finance-wallet">
        <PurchasingKpiRow
          testID="finance-wallet-kpis"
          tiles={[{ key: 'balance', label: account.name, value: balances.byId[account.id] ?? 0, format: (n) => format.moneySafe(n), wide: true }]}
        />
        {balances.accountCount > 1 ? <InfoLine label={t('finance.wallet.allAccounts')} value={format.moneySafe(balances.total)} testID="finance-wallet-total" /> : null}
        <Section title={t('finance.wallet.details')} testID="finance-wallet-details">
          <InfoLine label={t('finance.wallet.type')} value={t(ACCOUNT_TYPE_KEY[account.type])} />
          {account.bank ? (
            <>
              <InfoLine label={t('finance.wallet.bankName')} value={account.bank.bankName} />
              <InfoLine label={t('finance.wallet.accountNumber')} value={account.bank.accountNumber} />
              {account.bank.branch ? <InfoLine label={t('finance.wallet.branch')} value={account.bank.branch} /> : null}
            </>
          ) : null}
          {account.mfs ? (
            <>
              {provider ? <InfoLine label={t('finance.wallet.provider')} value={t(provider.labelKey)} /> : null}
              <InfoLine label={t('finance.wallet.phone')} value={account.mfs.phoneNumber} />
              {account.mfs.accountType ? <InfoLine label={t('finance.wallet.accountType')} value={account.mfs.accountType} /> : null}
            </>
          ) : null}
        </Section>
        <Button label={t('finance.wallet.edit')} variant="secondary" size="lg" onPress={onEdit} testID="finance-wallet-edit" />
        <Button label={t('finance.wallet.opening')} variant="secondary" size="lg" onPress={onOpening} testID="finance-wallet-opening" />
      </View>
    </Padded>
  );
}

/* ------------------------------------------------------------------ screen */

function FinanceContent() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { permissions } = useAuth();
  const canSales = can(permissions, 'sales.read');
  const canPurchasing = can(permissions, 'purchasing.read');
  const tabs = visibleFinanceTabs(can(permissions, 'finance.accounts'));
  const reports = visibleReports(canPurchasing);

  const [tab, setTab] = useState<FinanceTab>('overview');
  const [report, setReport] = useState<ReportKind>('profitLoss');
  const [period, setPeriod] = useState<FinancePeriod>('month');
  const [filters, setFilters] = useState<TransactionFilters>(DEFAULT_TRANSACTION_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selected, setSelected] = useState<TransactionRow | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [openingOpen, setOpeningOpen] = useState(false);

  const summary = useFinanceSummary(period, tab === 'overview');
  const recent = useRecentTransactions(tab === 'overview');
  const transactions = useTransactions(filters, tab === 'transactions');
  const profitLoss = useProfitLoss(period, tab === 'reports' && report === 'profitLoss');
  const cashFlow = useCashFlow(period, tab === 'reports' && report === 'cashFlow');
  const receivable = useReceivableAging(tab === 'reports' && report === 'receivable');
  const payable = usePayableAging(tab === 'reports' && report === 'payable' && canPurchasing);
  const wallet = useWallet(tab === 'wallet' && tabs.includes('wallet'));

  const periodReport = report === 'cashFlow' ? cashFlow : profitLoss;
  const active =
    tab === 'overview'
      ? [summary, recent]
      : tab === 'transactions'
        ? [transactions]
        : tab === 'wallet'
          ? [wallet]
          : [report === 'receivable' ? receivable : report === 'payable' ? payable : periodReport];
  const refreshing = active.some((source) => source.refreshing);
  const refreshList = () => active.forEach((source) => source.refresh());

  // Money recorded in Sales or Purchasing must show when the user comes back to this (still mounted) tab.
  const refreshRef = useRef(refreshList);
  refreshRef.current = refreshList;
  const focused = useRef(false);
  // expo-router's hook directly: `useSafeFocusEffect` runs on every render under Jest, which would loop on a refresh.
  useFocusEffect(
    useCallback(() => {
      if (focused.current) refreshRef.current();
      focused.current = true;
    }, []),
  );

  const filterable = tab === 'overview' || tab === 'transactions' || (tab === 'reports' && usesPeriod(report));
  const filterCount =
    tab === 'transactions' ? (filters.type !== null ? 1 : 0) + (filters.period !== 'all' ? 1 : 0) : filterable && period !== 'month' ? 1 : 0;

  const shownPeriod = tab === 'transactions' ? filters.period : period;
  const periodLabel = useMemo(() => {
    const label = t(TRANSACTION_PERIODS.find((p) => p.key === shownPeriod)!.labelKey);
    if (shownPeriod === 'all') return label;
    const range = periodRange(shownPeriod, new Date());
    const from = format.dateSafe(new Date(range.from));
    const to = format.dateSafe(new Date(range.to));
    return `${label} · ${from === to ? from : `${from} – ${to}`}`;
  }, [shownPeriod, t, format]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [{ kind: 'controls', key: 'controls' }];
    const state: Row = { kind: 'state', key: 'state' };
    if (tab === 'overview') out.push({ kind: 'overview', key: 'overview' });
    else if (tab === 'transactions') {
      if (transactions.status === 'ready' && transactions.items.length > 0) out.push(...groupByDay(transactions.items, (at) => format.farmDay(new Date(at))));
      else out.push(state);
    } else if (tab === 'wallet') out.push(wallet.account ? { kind: 'wallet', key: 'wallet' } : state);
    else {
      out.push({ kind: 'reportHead', key: 'reportHead' });
      if (report === 'receivable' && receivable.data) out.push({ kind: 'aging', key: 'aging', data: receivable.data, side: 'receivable' });
      else if (report === 'payable' && payable.data) out.push({ kind: 'aging', key: 'aging', data: payable.data, side: 'payable' });
      else if (report === 'profitLoss' && profitLoss.data && (profitLoss.current || !profitLoss.failed)) out.push({ kind: 'profitLoss', key: 'profitLoss', data: profitLoss.data });
      else if (report === 'cashFlow' && cashFlow.data && (cashFlow.current || !cashFlow.failed)) {
        out.push({ kind: 'cashTotals', key: 'cashTotals' });
        for (const line of cashFlow.data.accounts) out.push({ kind: 'cashAccount', key: line.id, line });
      } else out.push(state);
    }
    return out;
  }, [tab, report, transactions.status, transactions.items, wallet.account, receivable.data, payable.data, profitLoss.data, profitLoss.current, profitLoss.failed, cashFlow.data, cashFlow.current, cashFlow.failed, format]);

  const tabOptions: FilterChipOption<FinanceTab>[] = FINANCE_TABS.filter((entry) => tabs.includes(entry.key)).map((entry) => ({
    key: entry.key,
    label: t(entry.labelKey),
    testID: `finance-tab-${entry.key}`,
  }));
  const reportOptions: FilterChipOption<ReportKind>[] = REPORT_KINDS.filter((entry) => reports.includes(entry.key)).map((entry) => ({
    key: entry.key,
    label: t(entry.labelKey),
    testID: `finance-report-${entry.key}`,
  }));

  // Another tab or report is another list: it starts at the top, not where the last one was scrolled to.
  const listRef = useRef<FlatList<Row>>(null);
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [tab, report]);

  // A tab this account cannot open must not stay selected.
  useEffect(() => {
    if (!tabs.includes(tab)) setTab('overview');
  }, [tabs, tab]);

  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="finance-sticky-controls">
      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.sm }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: tokens.spacing.sm, rowGap: tokens.spacing.xs }}>
          <Text role="title" color="foreground" style={{ flexGrow: 1, flexShrink: 0, maxWidth: '100%', fontWeight: '700' }} accessibilityRole="header">
            {t('finance.title')}
          </Text>
          {filterable ? (
            <PressableSurface
              accessibilityRole="button"
              accessibilityLabel={t('purchasing.filter.title')}
              pressedStyle="overlay"
              onPress={() => setFilterOpen(true)}
              testID="finance-filters-button"
              style={{
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: tokens.touchTarget.min,
                height: tokens.touchTarget.min,
                borderRadius: tokens.radius.md,
                borderWidth: 1,
                borderColor: filterCount > 0 ? colors.primaryEdge : colors.border,
                backgroundColor: filterCount > 0 ? colors.successTint : colors.card,
              }}
            >
              <FilterIcon size={18} color={filterCount > 0 ? colors.primary : colors.foreground} />
              {filterCount > 0 ? (
                <View
                  testID="finance-filter-count"
                  style={{ position: 'absolute', top: 6, right: 6, backgroundColor: colors.primary, minWidth: 16, height: 16, borderRadius: tokens.radius.full, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}
                >
                  <Text role="caption" color="primaryForeground" style={{ fontWeight: '700', fontSize: 9, lineHeight: 11 }}>
                    {format.numberSafe(filterCount)}
                  </Text>
                </View>
              ) : null}
            </PressableSurface>
          ) : (
            // Keeps the title row the same height on every tab.
            <View style={{ height: tokens.touchTarget.min }} />
          )}
        </View>
        <FilterChips options={tabOptions} selected={tab} onSelect={setTab} accessibilityLabel={t('finance.tabs.label')} testID="finance-tabs" />
      </View>
      {/* Soft fog under the sticky controls, as on Purchasing: no shadow (ADR-007). */}
      <View pointerEvents="none" testID="finance-sticky-fog" style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT, zIndex: 10 }}>
        <Svg width="100%" height={FOG_HEIGHT}>
          <Defs>
            <LinearGradient id="financeStickyFog" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={FOG_HEIGHT} fill="url(#financeStickyFog)" />
        </Svg>
      </View>
    </View>
  );

  // KPI tiles (where the money stands now) sit above the sticky controls and scroll away.
  const position = summary.data;
  const money = (n: number) => format.moneySafe(n);
  const due = (side: 'receivable' | 'payable', value: number | null, allowed: boolean): KpiTile => ({
    key: side,
    label: t(side === 'receivable' ? 'finance.kpi.receivable' : 'finance.kpi.payable'),
    value,
    format: money,
    tone: side === 'payable' ? 'owed' : 'default',
    onPress: allowed && value !== null && value > 0 ? () => openDues(side) : undefined,
    actionLabel: t('finance.dues.open'),
  });
  const listHeader =
    tab === 'overview' ? (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, paddingBottom: tokens.spacing.xs, backgroundColor: colors.card }}>
        <PurchasingKpiRow
          testID="finance-position"
          tiles={[
            { key: 'balance', label: t('finance.kpi.balance'), value: position ? position.balance : null, format: money, wide: true },
            due('receivable', position ? position.receivable : null, canSales),
            due('payable', position ? position.payable : null, canPurchasing),
          ]}
        />
      </View>
    ) : (
      <View style={{ height: tokens.spacing.xs, backgroundColor: colors.card }} />
    );

  const skeleton = (
    <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="finance-loading">
      <SkeletonList rows={6} />
    </View>
  );
  const stateView = (): ReactNode => {
    if (tab === 'transactions') {
      if (transactions.status === 'loading') return skeleton;
      if (transactions.status === 'error') return <ErrorState kind="network" onRetry={transactions.reload} testID="finance-error" />;
      if (filterCount > 0) {
        return (
          <EmptyState
            testID="finance-empty-filtered"
            title={t('purchasing.empty.filteredTitle')}
            description={t('purchasing.empty.filteredMessage')}
            action={{ label: t('purchasing.empty.clear'), onPress: () => setFilters(DEFAULT_TRANSACTION_FILTERS), variant: 'secondary' }}
          />
        );
      }
      return <EmptyState testID="finance-empty" title={t('finance.transactions.emptyTitle')} description={t('finance.transactions.emptyMessage')} />;
    }
    const source = tab === 'wallet' ? wallet : report === 'receivable' ? receivable : report === 'payable' ? payable : periodReport;
    const failed = 'failed' in source ? source.failed : source.status === 'error';
    if (source.status !== 'loading' && failed) return <ErrorState kind="network" onRetry={source.reload} testID="finance-error" />;
    return skeleton;
  };

  const footer =
    tab === 'transactions' && transactions.status === 'ready' && (transactions.loadingMore || transactions.moreFailed) ? (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}>
        {transactions.loadingMore ? (
          <ActivityIndicator color={colors.primary} testID="finance-loading-more" accessibilityLabel={t('inventory.loading')} />
        ) : (
          <>
            <Text role="caption" color="destructiveText" testID="finance-more-failed">
              {t('purchasing.loadMoreFailed')}
            </Text>
            <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={transactions.loadMore} testID="finance-load-more-retry" />
          </>
        )}
      </View>
    ) : undefined;

  const periodCaption = (
    <Text role="caption" color="mutedForeground" style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.xs }} testID="finance-period-label">
      {periodLabel}
    </Text>
  );

  const renderContent = (item: Row) => {
    switch (item.kind) {
      case 'controls':
        return controls;
      case 'state':
        return <>{stateView()}</>;
      case 'overview':
        return (
          <>
            {periodCaption}
            <Overview
              summary={summary}
              recent={recent}
              onRetry={summary.reload}
              onSeeAll={() => {
                setFilters(DEFAULT_TRANSACTION_FILTERS);
                setTab('transactions');
              }}
              onOpen={setSelected}
            />
          </>
        );
      case 'reportHead':
        return (
          <View style={{ paddingBottom: tokens.spacing.xs }}>
            <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.xs }}>
              <FilterChips options={reportOptions} selected={report} onSelect={setReport} accessibilityLabel={t('finance.tab.reports')} testID="finance-reports" />
            </View>
            {usesPeriod(report) ? periodCaption : null}
          </View>
        );
      case 'profitLoss':
        return <ProfitLossView data={item.data} />;
      case 'cashTotals':
        return (
          <Padded>
            <Section title={t('finance.cashFlow.totals')} testID="finance-cash-totals">
              <CashLines figures={cashFlow.data!.totals} />
            </Section>
          </Padded>
        );
      case 'cashAccount':
        return (
          <Padded>
            <Section title={item.line.name} testID={`finance-cash-account-${item.line.id}`}>
              <CashLines figures={item.line} />
            </Section>
          </Padded>
        );
      case 'aging':
        return <AgingView data={item.data} side={item.side} canOpen={item.side === 'receivable' ? canSales : canPurchasing} />;
      case 'wallet':
        return <WalletView wallet={wallet} onEdit={() => setEditOpen(true)} onOpening={() => setOpeningOpen(true)} />;
      case 'day':
        return <DayHeader day={item.day} />;
      default:
        return <TransactionCard row={item.row} first={item.first} last={item.last} onOpen={setSelected} />;
    }
  };

  // The first row under the sticky block starts below its fog, so nothing is washed out at rest.
  const renderRow = ({ item, index }: { item: Row; index: number }) =>
    index === 1 ? <View style={{ paddingTop: FOG_HEIGHT }}>{renderContent(item)}</View> : renderContent(item);

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-finance">
      <FlatList<Row>
        ref={listRef}
        testID="finance-list"
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        ListHeaderComponent={listHeader}
        stickyHeaderIndices={[1]}
        ListFooterComponent={footer}
        onEndReached={() => {
          if (tab === 'transactions' && transactions.status === 'ready' && transactions.hasMore && !transactions.moreFailed) transactions.loadMore();
        }}
        onEndReachedThreshold={0.6}
        initialNumToRender={10}
        windowSize={9}
        removeClippedSubviews
        contentContainerStyle={{ paddingBottom: tokens.spacing.md, backgroundColor: colors.card, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshList} tintColor={colors.primary} />}
      />

      {tab === 'transactions' ? (
        <FilterSheet
          visible={filterOpen}
          periods={TRANSACTION_PERIODS}
          period={filters.period}
          onPeriod={(next) => setFilters((f) => ({ ...f, period: next }))}
          type={filters.type}
          onType={(type) => setFilters((f) => ({ ...f, type }))}
          onReset={() => setFilters(DEFAULT_TRANSACTION_FILTERS)}
          onClose={() => setFilterOpen(false)}
        />
      ) : (
        <FilterSheet visible={filterOpen} periods={FINANCE_PERIODS} period={period} onPeriod={setPeriod} onReset={() => setPeriod('month')} onClose={() => setFilterOpen(false)} />
      )}
      <TransactionSheet row={selected} onClose={() => setSelected(null)} />
      {wallet.account ? (
        <>
          <AccountSheet
            visible={editOpen}
            account={wallet.account}
            onClose={() => setEditOpen(false)}
            onSaved={() => {
              setEditOpen(false);
              wallet.refresh();
            }}
          />
          <OpeningBalanceSheet
            visible={openingOpen}
            account={wallet.account}
            onClose={() => setOpeningOpen(false)}
            onSaved={() => {
              setOpeningOpen(false);
              wallet.refresh();
            }}
          />
        </>
      ) : null}
    </View>
  );
}
