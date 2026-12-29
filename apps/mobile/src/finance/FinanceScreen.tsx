/**
 * Finance hub (T-20261224-galib-06, layout T-20261229-galib-05). ONE sticky block on top (the section tabs Overview |
 * Transactions | Reports | Wallet; Transactions adds its range and filter button) over a single FlatList. Reads need
 * `finance.read`; the Wallet needs `finance.accounts`; payable aging also needs `purchasing.read`. The receivable and
 * payable totals open the Sales invoices / Purchasing lists filtered to what is still owed: there is no second due
 * list here. Online only (ADR-006 section 2). ADR-007: no shadows.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { FirstRowGap } from '../components/internal/FirstRowGap.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { BarLine, DayHeader, Section } from '../components/display/GroupList.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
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
import { PurchasingKpiRow } from '../purchasing/PurchasingKpiRow.tsx';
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
  ledgerKey,
  periodRange,
  usesPeriod,
  visibleFinanceTabs,
  visibleReports,
  type Aging,
  type CashFlowLine,
  type FinancePeriod,
  type FinanceTab,
  type LedgerLine,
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
import { Overview, PeriodButton, TransactionCard, openDues } from './FinanceOverview.tsx';
import { FinanceTabs } from './FinanceTabs.tsx';
import { useMoney } from './useMoney.ts';

const FOG_HEIGHT = 8; // matches FirstRowGap, so the fog never washes over the first row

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

/* ------------------------------------------------------------------ rows */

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

/* ------------------------------------------------------------------ reports */

function Padded({ children }: { children: ReactNode }) {
  const { tokens } = useTheme();
  return <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}>{children}</View>;
}

function ProfitLossView({ data }: { data: ProfitLoss }) {
  const { t } = useLocale();
  const money = useMoney();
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
          <BarLine key={line.code} label={name(line)} value={money(line.amount)} fraction={max > 0 ? Math.max(0, line.amount) / max : 0} />
        ))}
        <InfoLine label={totalLabel} value={money(total)} strong testID={`${testID}-total`} />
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
            value={money(Math.abs(data.netProfit))}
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
  const money = useMoney();
  return (
    <>
      <InfoLine label={t('finance.cashFlow.opening')} value={money(figures.opening)} />
      <InfoLine label={t('finance.cash.in')} value={money(figures.inflow)} tone="primaryText" />
      <InfoLine label={t('finance.cash.out')} value={money(figures.outflow)} tone="destructiveText" />
      <InfoLine label={t('finance.cashFlow.closing')} value={money(figures.closing)} strong />
    </>
  );
}

function AgingView({ data, side, canOpen }: { data: Aging; side: 'receivable' | 'payable'; canOpen: boolean }) {
  const { t } = useLocale();
  const format = useFormat();
  const money = useMoney();
  const max = Math.max(0, ...data.buckets.map((b) => b.amount));
  const countKey = side === 'receivable' ? 'finance.aging.invoices' : 'finance.aging.bills';
  return (
    <Padded>
      <Section title={t(side === 'receivable' ? 'finance.report.receivable' : 'finance.report.payable')} testID={`finance-aging-${side}`}>
        <InfoLine label={t('finance.aging.total')} value={money(data.total)} strong testID={`finance-aging-${side}-total`} />
        <Text role="caption" color="mutedForeground">
          {t(countKey, { count: format.numberSafe(data.count) })}
        </Text>
        {data.buckets.map((b) => (
          <BarLine
            key={b.key}
            label={`${t(AGING_KEY[b.key])} · ${t(countKey, { count: format.numberSafe(b.count) })}`}
            value={money(b.amount)}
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
  const money = useMoney();
  const { tokens } = useTheme();
  const { account, balances } = wallet;
  if (!account || !balances) return null;
  const provider = account.mfs ? MFS_PROVIDERS.find((p) => p.key === account.mfs!.provider) : null;
  return (
    <Padded>
      <View style={{ gap: tokens.spacing.sm }} testID="finance-wallet">
        <PurchasingKpiRow
          testID="finance-wallet-kpis"
          tiles={[{ key: 'balance', label: account.name, value: balances.byId[account.id] ?? 0, format: money, wide: true }]}
        />
        {balances.accountCount > 1 ? <InfoLine label={t('finance.wallet.allAccounts')} value={money(balances.total)} testID="finance-wallet-total" /> : null}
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

  // Only the transaction list has a filter button; the overview and reports show their period as a control.
  const filterCount = (filters.type !== null ? 1 : 0) + (filters.period !== 'all' ? 1 : 0);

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

  const tabOptions = FINANCE_TABS.filter((entry) => tabs.includes(entry.key)).map((entry) => ({ key: entry.key, label: t(entry.labelKey) }));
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
      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, paddingBottom: tokens.spacing.sm }}>
        <FinanceTabs options={tabOptions} selected={tab} onSelect={setTab} accessibilityLabel={t('finance.tabs.label')} />
        {tab === 'transactions' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
            <Text role="caption" color="mutedForeground" style={{ flex: 1 }} testID="finance-period-label">
              {periodLabel}
            </Text>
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
          </View>
        ) : null}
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

  const renderContent = (item: Row) => {
    switch (item.kind) {
      case 'controls':
        return controls;
      case 'state':
        return <>{stateView()}</>;
      case 'overview':
        return (
          <Overview
            summary={summary}
            recent={recent}
            periodLabel={periodLabel}
            canSales={canSales}
            canPurchasing={canPurchasing}
            onPeriodPress={() => setFilterOpen(true)}
            onRetry={() => {
              summary.reload();
              recent.reload();
            }}
            onSeeAll={() => {
              setFilters(DEFAULT_TRANSACTION_FILTERS);
              setTab('transactions');
            }}
            onOpen={setSelected}
          />
        );
      case 'reportHead':
        return (
          <View style={{ paddingBottom: tokens.spacing.xs }}>
            <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.xs }}>
              <FilterChips options={reportOptions} selected={report} onSelect={setReport} accessibilityLabel={t('finance.tab.reports')} testID="finance-reports" />
            </View>
            {usesPeriod(report) ? (
              <View style={{ paddingHorizontal: tokens.spacing.md }}>
                <PeriodButton label={periodLabel} onPress={() => setFilterOpen(true)} />
              </View>
            ) : null}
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

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-finance">
      <FlatList<Row>
        ref={listRef}
        testID="finance-list"
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item, index }) => <FirstRowGap index={index}>{renderContent(item)}</FirstRowGap>}
        stickyHeaderIndices={[0]}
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
