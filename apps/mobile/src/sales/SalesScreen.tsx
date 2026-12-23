/**
 * Sales hub (T-20261222-galib-12), slice 1. Same page format as Purchasing: KPI tiles that scroll away, then ONE sticky block (title, search + filter,
 * segment chips Overview | Invoices | Dispatches) over a single FlatList with infinite scroll, a retry line and
 * pull-to-refresh. Overview is one row of the same list (KPI tiles, trend bars, by product, top buyers: plain Views, no
 * chart library). Invoices need `sales.read`; Dispatches need `finance.read` (the `/buyers` routes). Receiving money,
 * cancel / refund and dispatch receipt are online-only writes with idempotency keys (ADR-006 section 2). ADR-007: no shadows.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View, useWindowDimensions } from 'react-native';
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
  addDays,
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
  | { kind: 'day'; key: string; day: string }
  | { kind: 'invoice'; key: string; row: InvoiceRow; first: boolean; last: boolean }
  | { kind: 'dispatch'; key: string; row: DispatchRow; first: boolean; last: boolean }
  | { kind: 'state'; key: 'state' };

export function SalesScreen() {
  return (
    <PermissionGate permission="sales.read">
      <SalesContent />
    </PermissionGate>
  );
}

/* ------------------------------------------------------------------ rows */

/** Rows of one day are drawn as one bordered group: the first and last row round the corners. */
function GroupRow({ children, label, first, last, onPress, testID }: { children: ReactNode; label: string; first: boolean; last: boolean; onPress: () => void; testID: string }) {
  const { colors, tokens } = useTheme();
  const top = first ? tokens.radius.md : 0;
  const bottom = last ? tokens.radius.md : 0;
  return (
    <View style={{ paddingHorizontal: tokens.spacing.md }}>
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={label}
        pressedStyle="overlay"
        onPress={onPress}
        testID={testID}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.spacing.sm,
          minHeight: 64,
          paddingHorizontal: tokens.spacing.sm,
          paddingVertical: tokens.spacing.sm,
          borderWidth: 1,
          borderTopWidth: first ? 1 : 0,
          borderColor: colors.border,
          borderTopLeftRadius: top,
          borderTopRightRadius: top,
          borderBottomLeftRadius: bottom,
          borderBottomRightRadius: bottom,
          backgroundColor: colors.card,
        }}
      >
        {children}
      </PressableSurface>
    </View>
  );
}

/** The buyer's first letter in a tinted square: a quick anchor for the eye. Dropped at large font to keep the width. */
function Initial({ name }: { name: string }) {
  const { colors, tokens } = useTheme();
  const { fontScale } = useWindowDimensions();
  if (fontScale >= 1.3) return null;
  return (
    <View style={{ width: 40, height: 40, borderRadius: tokens.radius.md, backgroundColor: colors.successTint, alignItems: 'center', justifyContent: 'center' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Text role="label" color="primaryText" style={{ fontWeight: '800' }}>
        {[...name.trim()][0]?.toLocaleUpperCase() ?? '?'}
      </Text>
    </View>
  );
}

/** Buyer and amount on the first line, what it was and its state on the second, anything owed on a third. */
function SaleRowBody({ buyer, detail, amount, badge, owed }: { buyer: string; detail: string; amount: string; badge: ReactNode; owed?: string | null }) {
  return (
    <>
      <Initial name={buyer} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8 }}>
          <Text role="label" weight="semibold" color="foreground" style={{ flexGrow: 1, flexShrink: 1 }}>
            {buyer}
          </Text>
          <Text role="label" color="foreground" style={{ fontWeight: '800' }}>
            {amount}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8, rowGap: 2 }}>
          <Text role="caption" color="mutedForeground" style={{ flexGrow: 1, flexShrink: 1 }}>
            {detail}
          </Text>
          {badge}
        </View>
        {owed ? (
          <Text role="caption" color="destructiveText" style={{ fontWeight: '600' }}>
            {owed}
          </Text>
        ) : null}
      </View>
    </>
  );
}

function useDay() {
  const format = useFormat();
  return (day: string): string => {
    const date = parseDay(day);
    return date ? format.dateSafe(date) : day;
  };
}

function DayHeader({ day }: { day: string }) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const label = useDay();
  const today = todayIso();
  const text = day === today ? t('tasks.create.dueToday') : day === addDays(today, -1) ? t('purchasing.date.yesterday') : label(day);
  return (
    <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, paddingBottom: tokens.spacing.xs }}>
      <Text role="caption" color="mutedForeground" style={{ fontWeight: '700' }} accessibilityRole="header">
        {text}
      </Text>
    </View>
  );
}

function InvoiceCard({ row, first, last, onOpen }: { row: InvoiceRow; first: boolean; last: boolean; onOpen: (row: InvoiceRow) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDay();
  const display = invoiceDisplay(row, todayIso());
  const status = t(INVOICE_DISPLAY_KEY[display]);
  const buyer = row.customerName ?? t('sales.customer.walkIn');
  const owed = row.status === 'CONFIRMED' && row.due > 0.004 ? row.due : 0;
  return (
    <GroupRow
      label={`${row.number}, ${buyer}, ${day(row.date)}, ${format.moneySafe(row.total)}, ${status}${owed > 0 ? `, ${t('sales.detail.due')} ${format.moneySafe(owed)}` : ''}`}
      first={first}
      last={last}
      onPress={() => onOpen(row)}
      testID={`sales-invoice-${row.id}`}
    >
      <SaleRowBody
        buyer={buyer}
        detail={`${row.number}${row.lineType ? ` · ${t(LINE_TYPE_KEY[row.lineType])}` : ''}`}
        amount={format.moneySafe(row.total)}
        badge={<StatusBadge tone={INVOICE_TONE[display]} label={status} />}
        owed={owed > 0 && row.total - owed > 0.004 ? `${t('sales.detail.due')} ${format.moneySafe(owed)}` : null}
      />
    </GroupRow>
  );
}

function DispatchCard({ row, first, last, onOpen }: { row: DispatchRow; first: boolean; last: boolean; onOpen: (row: DispatchRow) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDay();
  const status = t(DISPATCH_STATUS_KEY[row.status]);
  const buyer = row.buyerName ?? t('sales.customer.walkIn');
  const litres = `${format.numberSafe(row.litres)} ${t('sales.unit.litre')}`;
  return (
    <GroupRow
      label={`${row.number}, ${buyer}, ${day(row.date)}, ${litres}, ${format.moneySafe(row.amount)}, ${status}`}
      first={first}
      last={last}
      onPress={() => onOpen(row)}
      testID={`sales-dispatch-${row.id}`}
    >
      <SaleRowBody buyer={buyer} detail={`${row.number} · ${litres}`} amount={format.moneySafe(row.amount)} badge={<StatusBadge tone={DISPATCH_TONE[row.status]} label={status} />} />
    </GroupRow>
  );
}

/** Puts a day heading before each run of same-day rows (the server already sorts newest first). */
function groupByDay<T extends { id: string; date: string }>(list: readonly T[], make: (row: T, first: boolean, last: boolean) => Row): Row[] {
  return list.flatMap((row, i): Row[] => {
    const first = list[i - 1]?.date !== row.date;
    const last = list[i + 1]?.date !== row.date;
    const item = make(row, first, last);
    return first ? [{ kind: 'day', key: `day-${row.id}`, day: row.date }, item] : [item];
  });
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

/** One column per day or month, so a month of zeroes takes no room. The best one is named above the columns. */
function TrendColumns({ points, money }: { points: readonly { bucket: string; amount: number }[]; money: (n: number) => string }) {
  const { colors, tokens } = useTheme();
  const max = Math.max(0, ...points.map((p) => p.amount));
  const best = points.find((p) => p.amount === max);
  const spoken = points.filter((p) => p.amount > 0).map((p) => `${bucketLabel(p.bucket)} ${money(p.amount)}`).join(', ');
  return (
    <View accessible accessibilityLabel={spoken || money(0)} style={{ gap: 6 }} testID="sales-trend-chart">
      {best && max > 0 ? (
        <Text role="caption" color="mutedForeground">
          {`${bucketLabel(best.bucket)} · ${money(best.amount)}`}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 96 }}>
        {points.map((p) => (
          <View
            key={p.bucket}
            style={{
              flex: 1,
              height: p.amount > 0 ? Math.max(4, Math.round(barFraction(p.amount, max) * 96)) : 2,
              borderRadius: tokens.radius.sm,
              backgroundColor: p.amount > 0 ? colors.primary : colors.muted,
            }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text role="caption" color="mutedForeground">
          {bucketLabel(points[0]?.bucket ?? '')}
        </Text>
        {points.length > 1 ? (
          <Text role="caption" color="mutedForeground">
            {bucketLabel(points[points.length - 1]!.bucket)}
          </Text>
        ) : null}
      </View>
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
  if (summary.status === 'error' && !data) return <ErrorState kind="network" onRetry={onRetry} testID="sales-overview-error" />;
  const maxProduct = data ? Math.max(0, ...data.byProduct.map((x) => x.amount)) : 0;
  const maxBuyer = data ? Math.max(0, ...data.topBuyers.map((x) => x.amount)) : 0;
  return (
    <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.md }} testID="sales-overview">
      {data && data.trend.length > 0 ? (
        <Section title={t('sales.overview.trend')} testID="sales-trend">
          <TrendColumns points={data.trend} money={money} />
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
  const summary = useSalesSummary(filters, tab !== 'dispatches');
  const dispatchSummary = useDispatchSummary(tab === 'dispatches');

  const filterCount = activeFilterCount(filters, tab);
  const hasQuery = tab === 'invoices' ? search !== '' || filterCount > 0 : filterCount > 0;
  const list = tab === 'invoices' ? invoices : tab === 'dispatches' ? dispatches : null;
  const status = tab === 'overview' ? 'ready' : (list?.status ?? 'loading');
  const refreshing = tab === 'overview' ? summary.refreshing : (list?.refreshing ?? false);

  const items: Row[] = useMemo(() => {
    if (tab === 'invoices') return groupByDay(invoices.items, (row, first, last) => ({ kind: 'invoice', key: row.id, row, first, last }));
    if (tab === 'dispatches') return groupByDay(dispatches.items, (row, first, last) => ({ kind: 'dispatch', key: row.id, row, first, last }));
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

  const filterButton = (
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
  );

  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="sales-sticky-controls">
      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.sm }}>
        {/* flexWrap + a title that never shrinks: at 200% font the button drops to its own line instead of squeezing the title. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: tokens.spacing.sm, rowGap: tokens.spacing.xs }}>
          <Text role="title" color="foreground" style={{ flexGrow: 1, flexShrink: 0, maxWidth: '100%', fontWeight: '700' }} accessibilityRole="header">
            {t('sales.title')}
          </Text>
          {canSell ? <Button label={t('sales.new')} leadingIcon="plus" variant="primary" size="md" fullWidth={false} onPress={() => setSellOpen(true)} testID="sales-new" /> : null}
          {tab === 'invoices' ? null : filterButton}
        </View>
        {tab === 'invoices' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs + 2 }}>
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
            {filterButton}
          </View>
        ) : null}
        <FilterChips options={tabOptions} selected={tab} onSelect={setTab} accessibilityLabel={t('sales.tabs.label')} testID="sales-tabs" />
      </View>
    </View>
  );

  const sales = summary.data;
  const salesTiles: KpiTile[] = [
    { key: 'total', label: t('sales.kpi.total'), value: sales ? sales.totalSales.current : null, format: (n) => format.moneySafe(n) },
    { key: 'paid', label: t('sales.kpi.paid'), value: sales ? sales.paid.current : null, format: (n) => format.moneySafe(n) },
    { key: 'due', label: t('sales.kpi.outstanding'), value: sales ? sales.outstanding.current : null, format: (n) => format.moneySafe(n), tone: 'owed' },
    { key: 'invoices', label: t('sales.kpi.invoices'), value: sales ? sales.invoices.current : null, format: (n) => format.numberSafe(Math.round(n)) },
  ];

  // KPI tiles sit above the sticky controls and scroll away, as on the other list pages.
  const listHeader = (
    <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, paddingBottom: tokens.spacing.xs, backgroundColor: colors.card }}>
      {tab === 'dispatches' ? <PurchasingKpiRow tiles={dispatchTiles} testID="sales-dispatch-kpis" /> : <PurchasingKpiRow tiles={salesTiles} testID="sales-kpis" />}
    </View>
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
      case 'day':
        return <DayHeader day={item.day} />;
      case 'invoice':
        return <InvoiceCard row={item.row} first={item.first} last={item.last} onOpen={setSelInvoice} />;
      default:
        return <DispatchCard row={item.row} first={item.first} last={item.last} onOpen={setSelDispatch} />;
    }
  };

  const refreshList = () => {
    list?.refresh();
    if (tab === 'dispatches') dispatchSummary.refresh();
    else summary.refresh();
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
