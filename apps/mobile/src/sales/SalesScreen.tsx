/**
 * Sales hub (T-20261222-galib-12), slice 1. Same page format as Purchasing: ONE sticky block (title, search + filter,
 * segment chips Overview | Invoices | Dispatches) over a single FlatList with infinite scroll, a retry line and
 * pull-to-refresh. Overview is one row of the same list (KPI tiles, trend bars, by product, top buyers: plain Views, no
 * chart library). Invoices need `sales.read`; Dispatches need `finance.read` (the `/buyers` routes). Receiving money,
 * cancel / refund and dispatch receipt are online-only writes with idempotency keys (ADR-006 section 2). ADR-007: no shadows.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { FilterChips, type FilterChipOption } from '../components/forms/FilterChips.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { FilterIcon } from '../cattle/CattleIcons.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { PurchasingKpiRow, type KpiTile } from '../purchasing/PurchasingKpiRow.tsx';
import { FieldHeader, PurchasingSheetFrame } from '../purchasing/PurchasingSheetFrame.tsx';
import { parseDay } from '../purchasing/purchasing-model.ts';
import { DispatchDetailSheet } from './DispatchSheets.tsx';
import { InvoiceDetailSheet } from './InvoiceSheets.tsx';
import { SellFlow } from './sell/SellSheets.tsx';
import { sellKindsFor } from './sell/sell-model.ts';
import {
  DEFAULT_SALES_FILTERS,
  DISPATCH_FILTERS,
  DISPATCH_STATUS_KEY,
  DISPATCH_TONE,
  INVOICE_DISPLAY_KEY,
  INVOICE_FILTERS,
  INVOICE_TONE,
  LINE_TYPE_KEY,
  PERIOD_PRESETS,
  SALES_TABS,
  activeFilterCount,
  barFraction,
  bucketLabel,
  invoiceDisplay,
  visibleSalesTabs,
  type DispatchRow,
  type InvoiceRow,
  type SalesFilters,
  type SalesSummary,
  type SalesTab,
} from './sales-model.ts';
import { useDispatchSummary, useDispatches, useInvoices, useSalesSummary, type Loaded } from './useSales.ts';

type Row =
  | { kind: 'controls'; key: 'controls' }
  | { kind: 'overview'; key: 'overview' }
  | { kind: 'invoice'; key: string; row: InvoiceRow }
  | { kind: 'dispatch'; key: string; row: DispatchRow }
  | { kind: 'state'; key: 'state' };

export function SalesScreen() {
  return (
    <PermissionGate permission="sales.read">
      <SalesContent />
    </PermissionGate>
  );
}

/* ------------------------------------------------------------------ cards */

function CardShell({ children, label, onPress, testID }: { children: ReactNode; label: string; onPress: () => void; testID: string }) {
  const { colors, tokens } = useTheme();
  return (
    <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.xs + 2 }}>
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={label}
        pressedStyle="overlay"
        onPress={onPress}
        testID={testID}
        style={{
          minHeight: tokens.touchTarget.min,
          gap: 4,
          padding: tokens.spacing.sm,
          borderRadius: tokens.radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
        }}
      >
        {children}
      </PressableSurface>
    </View>
  );
}

function useDay() {
  const format = useFormat();
  return (day: string): string => {
    const date = parseDay(day);
    return date ? format.dateSafe(date) : day;
  };
}

function InvoiceCard({ row, onOpen }: { row: InvoiceRow; onOpen: (row: InvoiceRow) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDay();
  const display = invoiceDisplay(row, todayIso());
  const status = t(INVOICE_DISPLAY_KEY[display]);
  const buyer = row.customerName ?? t('sales.customer.walkIn');
  const owed = row.status === 'CONFIRMED' && row.due > 0.004 ? row.due : 0;
  return (
    <CardShell
      label={`${row.number}, ${buyer}, ${day(row.date)}, ${format.moneySafe(row.total)}, ${status}${owed > 0 ? `, ${t('sales.detail.due')} ${format.moneySafe(owed)}` : ''}`}
      onPress={() => onOpen(row)}
      testID={`sales-invoice-${row.id}`}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text role="label" weight="semibold" color="foreground" style={{ flex: 1 }}>
          {row.number}
        </Text>
        <StatusBadge tone={INVOICE_TONE[display]} label={status} />
      </View>
      <Text role="caption" color="mutedForeground">{`${buyer} · ${day(row.date)}${row.lineType ? ` · ${t(LINE_TYPE_KEY[row.lineType])}` : ''}`}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text role="label" weight="semibold" color="foreground">
          {format.moneySafe(row.total)}
        </Text>
        {owed > 0 ? <Text role="label" color="destructiveText">{`${t('sales.detail.due')} ${format.moneySafe(owed)}`}</Text> : null}
      </View>
    </CardShell>
  );
}

function DispatchCard({ row, onOpen }: { row: DispatchRow; onOpen: (row: DispatchRow) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDay();
  const status = t(DISPATCH_STATUS_KEY[row.status]);
  const buyer = row.buyerName ?? t('sales.customer.walkIn');
  const litres = `${format.numberSafe(row.litres)} ${t('sales.unit.litre')}`;
  return (
    <CardShell label={`${row.number}, ${buyer}, ${day(row.date)}, ${litres}, ${format.moneySafe(row.amount)}, ${status}`} onPress={() => onOpen(row)} testID={`sales-dispatch-${row.id}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text role="label" weight="semibold" color="foreground" style={{ flex: 1 }}>
          {row.number}
        </Text>
        <StatusBadge tone={DISPATCH_TONE[row.status]} label={status} />
      </View>
      <Text role="caption" color="mutedForeground">{`${buyer} · ${day(row.date)}`}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text role="label" weight="semibold" color="foreground">
          {format.moneySafe(row.amount)}
        </Text>
        <Text role="label" color="mutedForeground">
          {litres}
        </Text>
      </View>
    </CardShell>
  );
}

/* ------------------------------------------------------------------ overview */

function Section({ title, children, testID }: { title: string; children: ReactNode; testID: string }) {
  const { colors, tokens } = useTheme();
  return (
    <View style={{ gap: tokens.spacing.xs, padding: tokens.spacing.sm, borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }} testID={testID}>
      <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** One horizontal bar: caption left, figure right, a filled track under them (width = share of the biggest). */
function BarLine({ label, value, fraction, testID }: { label: string; value: string; fraction: number; testID?: string }) {
  const { colors, tokens } = useTheme();
  return (
    <View accessible accessibilityLabel={`${label}, ${value}`} style={{ gap: 2 }} testID={testID}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text role="caption" color="mutedForeground" style={{ flexShrink: 1 }}>
          {label}
        </Text>
        <Text role="caption" color="foreground" style={{ fontWeight: '600', flexShrink: 0 }}>
          {value}
        </Text>
      </View>
      <View style={{ height: 6, borderRadius: tokens.radius.full, backgroundColor: colors.muted, overflow: 'hidden' }}>
        <View style={{ height: 6, width: `${Math.round(fraction * 100)}%`, borderRadius: tokens.radius.full, backgroundColor: colors.primary }} />
      </View>
    </View>
  );
}

function Overview({ summary, onRetry }: { summary: Loaded<SalesSummary>; onRetry: () => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const data = summary.data;
  const money = (n: number) => format.moneySafe(n);
  const count = (n: number) => format.numberSafe(Math.round(n));
  const tiles: KpiTile[] = [
    { key: 'total', label: t('sales.kpi.total'), value: data ? data.totalSales.current : null, format: money },
    { key: 'paid', label: t('sales.kpi.paid'), value: data ? data.paid.current : null, format: money },
    { key: 'due', label: t('sales.kpi.outstanding'), value: data ? data.outstanding.current : null, format: money, tone: 'owed' },
    { key: 'invoices', label: t('sales.kpi.invoices'), value: data ? data.invoices.current : null, format: count },
  ];
  if (summary.status === 'error' && !data) return <ErrorState kind="network" onRetry={onRetry} testID="sales-overview-error" />;
  const maxTrend = data ? Math.max(0, ...data.trend.map((x) => x.amount)) : 0;
  const maxProduct = data ? Math.max(0, ...data.byProduct.map((x) => x.amount)) : 0;
  const maxBuyer = data ? Math.max(0, ...data.topBuyers.map((x) => x.amount)) : 0;
  return (
    <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.md }} testID="sales-overview">
      <PurchasingKpiRow tiles={tiles} testID="sales-kpis" />
      {data && data.trend.length > 0 ? (
        <Section title={t('sales.overview.trend')} testID="sales-trend">
          {data.trend.map((x) => (
            <BarLine key={x.bucket} label={bucketLabel(x.bucket)} value={money(x.amount)} fraction={barFraction(x.amount, maxTrend)} />
          ))}
        </Section>
      ) : null}
      {data && data.byProduct.length > 0 ? (
        <Section title={t('sales.overview.byProduct')} testID="sales-by-product">
          {data.byProduct.map((x) => (
            <BarLine key={x.type} label={`${t(LINE_TYPE_KEY[x.type])} · ${format.numberSafe(Math.round(x.sharePct))}%`} value={money(x.amount)} fraction={barFraction(x.amount, maxProduct)} />
          ))}
        </Section>
      ) : null}
      {data && data.topBuyers.length > 0 ? (
        <Section title={t('sales.overview.topBuyers')} testID="sales-top-buyers">
          {data.topBuyers.map((x) => (
            <BarLine key={x.id} label={x.name || t('sales.customer.walkIn')} value={money(x.amount)} fraction={barFraction(x.amount, maxBuyer)} />
          ))}
        </Section>
      ) : null}
      {data && data.totalSales.current === 0 && data.trend.every((x) => x.amount === 0) ? (
        <Text role="caption" color="mutedForeground" testID="sales-overview-empty">
          {t('sales.overview.empty')}
        </Text>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ filter sheet */

function FilterSheet({ visible, tab, filters, onChange, onClose }: { visible: boolean; tab: SalesTab; filters: SalesFilters; onChange: (f: SalesFilters) => void; onClose: () => void }) {
  const { t } = useLocale();
  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('purchasing.filter.title')}
      onClose={onClose}
      noCancel
      testID="sales-filter"
      actions={[
        { label: t('purchasing.filter.reset'), onPress: () => onChange(DEFAULT_SALES_FILTERS), variant: 'secondary', testID: 'sales-filter-reset' },
        { label: t('purchasing.filter.done'), onPress: onClose, testID: 'sales-filter-done' },
      ]}
    >
      <View style={{ gap: 6 }}>
        <FieldHeader label={t('purchasing.filter.period')} required />
        <ChipGroup accessibilityLabel={t('purchasing.filter.period')}>
          {PERIOD_PRESETS.map((p) => (
            <Chip key={p.key} label={t(p.labelKey)} selected={filters.period === p.key} onPress={() => onChange({ ...filters, period: p.key })} testID={`sales-filter-period-${p.key}`} />
          ))}
        </ChipGroup>
      </View>
      {tab === 'invoices' ? (
        <View style={{ gap: 6 }}>
          <FieldHeader label={t('purchasing.filter.payment')} required />
          <ChipGroup accessibilityLabel={t('purchasing.filter.payment')}>
            {INVOICE_FILTERS.map((p) => (
              <Chip key={p.key} label={t(p.labelKey)} selected={filters.invoice === p.key} onPress={() => onChange({ ...filters, invoice: p.key })} testID={`sales-filter-pay-${p.key}`} />
            ))}
          </ChipGroup>
        </View>
      ) : null}
      {tab === 'dispatches' ? (
        <View style={{ gap: 6 }}>
          <FieldHeader label={t('sales.filter.status')} required />
          <ChipGroup accessibilityLabel={t('sales.filter.status')}>
            {DISPATCH_FILTERS.map((p) => (
              <Chip key={p.key} label={t(p.labelKey)} selected={filters.dispatch === p.key} onPress={() => onChange({ ...filters, dispatch: p.key })} testID={`sales-filter-status-${p.key}`} />
            ))}
          </ChipGroup>
        </View>
      ) : null}
    </PurchasingSheetFrame>
  );
}

/* ------------------------------------------------------------------ screen */

function SalesContent() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { permissions } = useAuth();
  const tabs = visibleSalesTabs(can(permissions, 'sales.read'), can(permissions, 'finance.read'));

  const [tab, setTab] = useState<SalesTab>('overview');
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<SalesFilters>(DEFAULT_SALES_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selInvoice, setSelInvoice] = useState<InvoiceRow | null>(null);
  const [selDispatch, setSelDispatch] = useState<DispatchRow | null>(null);
  const [sellOpen, setSellOpen] = useState(false);
  const canSell = sellKindsFor((permission) => can(permissions, permission as Parameters<typeof can>[1])).length > 0;

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const invoices = useInvoices(search, filters, tab === 'invoices');
  const dispatches = useDispatches(filters, tab === 'dispatches');
  const summary = useSalesSummary(filters, tab === 'overview');
  const dispatchSummary = useDispatchSummary(tab === 'dispatches');

  const filterCount = activeFilterCount(filters, tab);
  const hasQuery = tab === 'invoices' ? search !== '' || filterCount > 0 : filterCount > 0;
  const list = tab === 'invoices' ? invoices : tab === 'dispatches' ? dispatches : null;
  const status = tab === 'overview' ? 'ready' : (list?.status ?? 'loading');
  const refreshing = tab === 'overview' ? summary.refreshing : (list?.refreshing ?? false);

  const items: Row[] = useMemo(() => {
    if (tab === 'invoices') return invoices.items.map((row) => ({ kind: 'invoice', key: row.id, row }));
    if (tab === 'dispatches') return dispatches.items.map((row) => ({ kind: 'dispatch', key: row.id, row }));
    return [{ kind: 'overview', key: 'overview' }];
  }, [tab, invoices.items, dispatches.items]);
  const showItems = status === 'ready' && items.length > 0;
  const rows = useMemo<Row[]>(() => [{ kind: 'controls', key: 'controls' }, ...(showItems ? items : [{ kind: 'state', key: 'state' } as Row])], [showItems, items]);

  const clearQuery = useCallback(() => {
    setLocalSearch('');
    setSearch('');
    setFilters(DEFAULT_SALES_FILTERS);
  }, []);

  const reloadAll = useCallback(() => {
    invoices.reload();
    dispatches.reload();
    summary.reload();
    dispatchSummary.reload();
  }, [invoices, dispatches, summary, dispatchSummary]);

  const tabOptions: FilterChipOption<SalesTab>[] = SALES_TABS.filter((entry) => tabs.includes(entry.key)).map((entry) => ({
    key: entry.key,
    label: t(entry.labelKey),
    testID: `sales-tab-${entry.key}`,
  }));

  // A tab this account cannot open must not stay selected.
  useEffect(() => {
    if (tabs.length > 0 && !tabs.includes(tab)) setTab(tabs[0]!);
  }, [tabs, tab]);

  const dispatchTiles: KpiTile[] = [
    { key: 'delivered', label: t('sales.dispatch.delivered'), value: dispatchSummary.data ? dispatchSummary.data.delivered : null, format: (n) => format.numberSafe(n) },
    { key: 'transit', label: t('sales.dispatch.pending'), value: dispatchSummary.data ? dispatchSummary.data.inTransit : null, format: (n) => format.numberSafe(n) },
  ];

  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="sales-sticky-controls">
      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.sm }}>
        {/* flexWrap + a title that never shrinks: at 200% font the button drops to its own line instead of squeezing the title. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: tokens.spacing.sm, rowGap: tokens.spacing.xs }}>
          <Text role="title" color="foreground" style={{ flexGrow: 1, flexShrink: 0, maxWidth: '100%', fontWeight: '700' }} accessibilityRole="header">
            {t('sales.title')}
          </Text>
          {canSell ? <Button label={t('sales.new')} leadingIcon="plus" variant="primary" size="md" fullWidth={false} onPress={() => setSellOpen(true)} testID="sales-new" /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs + 2 }}>
          {tab === 'invoices' ? (
            <View style={{ flex: 1, minWidth: 0 }}>
              <SearchField
                value={localSearch}
                onChangeText={(text) => {
                  setLocalSearch(text);
                  if (!text.trim()) setSearch('');
                }}
                placeholder={t('sales.search')}
                testID="sales-search"
              />
            </View>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('purchasing.filter.title')}
            pressedStyle="overlay"
            onPress={() => setFilterOpen(true)}
            testID="sales-filters-button"
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: filterCount > 0 ? colors.primaryEdge : colors.border,
              backgroundColor: filterCount > 0 ? colors.successTint : colors.card,
              flexShrink: 0,
            }}
          >
            <FilterIcon size={18} color={filterCount > 0 ? colors.primary : colors.foreground} />
            {filterCount > 0 ? (
              <View
                testID="sales-filter-count"
                style={{ position: 'absolute', top: 6, right: 6, backgroundColor: colors.primary, minWidth: 16, height: 16, borderRadius: tokens.radius.full, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}
              >
                <Text role="caption" color="primaryForeground" style={{ fontWeight: '700', fontSize: 9, lineHeight: 11 }}>
                  {format.numberSafe(filterCount)}
                </Text>
              </View>
            ) : null}
          </PressableSurface>
        </View>
        <FilterChips options={tabOptions} selected={tab} onSelect={setTab} accessibilityLabel={t('sales.tabs.label')} testID="sales-tabs" />
      </View>
    </View>
  );

  const listHeader =
    tab === 'dispatches' ? (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.xs, backgroundColor: colors.card }}>
        <PurchasingKpiRow tiles={dispatchTiles} testID="sales-dispatch-kpis" />
      </View>
    ) : (
      <View style={{ height: tokens.spacing.xs, backgroundColor: colors.card }} />
    );

  let empty: ReactNode;
  if (status === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="sales-loading">
        <SkeletonList rows={6} />
      </View>
    );
  } else if (status === 'error') {
    empty = <ErrorState kind="network" onRetry={list?.reload ?? reloadAll} testID="sales-error" />;
  } else if (hasQuery) {
    empty = (
      <EmptyState
        testID="sales-empty-filtered"
        title={t('purchasing.empty.filteredTitle')}
        description={t('purchasing.empty.filteredMessage')}
        action={{ label: t('purchasing.empty.clear'), onPress: clearQuery, variant: 'secondary' }}
      />
    );
  } else {
    empty = <EmptyState testID="sales-empty" title={t(`sales.empty.${tab === 'dispatches' ? 'dispatches' : 'invoices'}.title`)} description={t(`sales.empty.${tab === 'dispatches' ? 'dispatches' : 'invoices'}.message`)} />;
  }

  const footer =
    showItems && list && (list.loadingMore || list.moreFailed) ? (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}>
        {list.loadingMore ? (
          <ActivityIndicator color={colors.primary} testID="sales-loading-more" accessibilityLabel={t('inventory.loading')} />
        ) : (
          <>
            <Text role="caption" color="destructiveText" testID="sales-more-failed">
              {t('purchasing.loadMoreFailed')}
            </Text>
            <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={list.loadMore} testID="sales-load-more-retry" />
          </>
        )}
      </View>
    ) : undefined;

  const renderRow = ({ item }: { item: Row }) => {
    switch (item.kind) {
      case 'controls':
        return controls;
      case 'state':
        return <>{empty}</>;
      case 'overview':
        return <Overview summary={summary} onRetry={summary.reload} />;
      case 'invoice':
        return <InvoiceCard row={item.row} onOpen={setSelInvoice} />;
      default:
        return <DispatchCard row={item.row} onOpen={setSelDispatch} />;
    }
  };

  const refreshList = () => {
    if (tab === 'overview') summary.refresh();
    else {
      list?.refresh();
      if (tab === 'dispatches') dispatchSummary.refresh();
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-sales">
      <FlatList<Row>
        testID="sales-list"
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        ListHeaderComponent={listHeader}
        stickyHeaderIndices={[1]}
        ListFooterComponent={footer}
        onEndReached={() => {
          if (showItems && list && list.hasMore && !list.moreFailed) list.loadMore();
        }}
        onEndReachedThreshold={0.6}
        initialNumToRender={10}
        windowSize={9}
        removeClippedSubviews
        contentContainerStyle={{ paddingBottom: tokens.spacing.md, backgroundColor: colors.card, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshList} tintColor={colors.primary} />}
      />

      <SellFlow
        visible={sellOpen}
        onClose={() => setSellOpen(false)}
        onSaved={() => {
          setSellOpen(false);
          reloadAll();
        }}
      />
      <FilterSheet visible={filterOpen} tab={tab} filters={filters} onChange={setFilters} onClose={() => setFilterOpen(false)} />
      <InvoiceDetailSheet
        row={selInvoice}
        onClose={() => setSelInvoice(null)}
        onChanged={() => {
          setSelInvoice(null);
          reloadAll();
        }}
      />
      <DispatchDetailSheet
        row={selDispatch}
        onClose={() => setSelDispatch(null)}
        onChanged={() => {
          setSelDispatch(null);
          reloadAll();
        }}
      />
    </View>
  );
}
