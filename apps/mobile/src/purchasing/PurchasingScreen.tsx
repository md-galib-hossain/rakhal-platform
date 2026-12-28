/**
 * Purchasing hub (T-20261221-galib-02). Page format of Tasks / Animals: KPI tiles scroll away with the list; ONE sticky
 * block stays pinned: title row with the compact add button, search + filter, and the segment chips (Purchases |
 * Expenses | Suppliers). A soft SVG fog (no shadow, no border) fades the rows under it. Lists use infinite scroll with a
 * retry line and pull-to-refresh; the badge on every row is derived from the amounts (a part-paid purchase reads "Part
 * paid", finding W1). Gated by `purchasing.read`; add needs `purchasing.create` (suppliers: `settings.update`). Writes
 * are online-only (ADR-006 section 2). ADR-007: no shadows.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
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
import { TABS } from '../navigation/nav-config.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { ExpenseDetailSheet, PurchaseDetailSheet } from './PurchasingDetailSheets.tsx';
import { PurchasingKpiRow, type KpiTile } from './PurchasingKpiRow.tsx';
import { PurchasingSheetFrame, FieldHeader } from './PurchasingSheetFrame.tsx';
import { RecordExpenseSheet } from './RecordExpenseSheet.tsx';
import { RecordPurchaseSheet } from './RecordPurchaseSheet.tsx';
import { SupplierDetailSheet, SupplierFormSheet } from './SupplierSheets.tsx';
import {
  DEFAULT_FILTERS,
  EXPENSE_CATEGORY_KEY,
  PAYMENT_FILTERS,
  PAY_DISPLAY_KEY,
  PAY_TONE,
  PERIOD_PRESETS,
  PURCHASING_TABS,
  activeFilterCount,
  filterSuppliers,
  parseDay,
  payDisplay,
  supplierTotals,
  type ExpenseCategory,
  type ExpenseRow,
  type ListFilters,
  type PurchaseRow,
  type PurchasingTab,
  type SupplierRow,
} from './purchasing-model.ts';
import { useExpenses, usePurchases, useSuppliers, useSummary } from './usePurchasing.ts';

type Row =
  | { kind: 'controls'; key: 'controls' }
  | { kind: 'purchase'; key: string; row: PurchaseRow }
  | { kind: 'expense'; key: string; row: ExpenseRow }
  | { kind: 'supplier'; key: string; row: SupplierRow }
  | { kind: 'state'; key: 'state' };

const FOG_HEIGHT = 16;
const PURCHASING_PERMISSION = TABS.find((tab) => tab.key === 'purchasing')?.permission ?? 'purchasing.read';

export interface PurchasingScreenProps {
  /** Set (a new value per tap) when Finance sends the user here to see what is still owed. */
  duesRequest?: string;
}

export function PurchasingScreen({ duesRequest }: PurchasingScreenProps = {}) {
  return (
    <PermissionGate permission={PURCHASING_PERMISSION}>
      <PurchasingContent duesRequest={duesRequest} />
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

function PurchaseCard({ row, onOpen }: { row: PurchaseRow; onOpen: (row: PurchaseRow) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDay();
  const display = payDisplay({ voided: row.voided, paid: row.paid, outstanding: row.outstanding, dueDate: row.dueDate }, todayIso());
  const status = t(PAY_DISPLAY_KEY[display]);
  const supplier = row.supplierName ?? t('purchasing.supplier.none');
  const owed = display !== 'paid' && display !== 'voided' ? row.outstanding : 0;
  return (
    <CardShell
      label={`${row.number}, ${supplier}, ${day(row.date)}, ${format.moneySafe(row.total)}, ${status}${owed > 0 ? `, ${t('purchasing.detail.owed')} ${format.moneySafe(owed)}` : ''}`}
      onPress={() => onOpen(row)}
      testID={`purchasing-purchase-${row.id}`}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text role="label" weight="semibold" color="foreground" style={{ flex: 1 }}>
          {row.number}
        </Text>
        <StatusBadge tone={PAY_TONE[display]} label={status} />
      </View>
      <Text role="caption" color="mutedForeground">{`${supplier} · ${day(row.date)}`}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text role="label" weight="semibold" color="foreground">
          {format.moneySafe(row.total)}
        </Text>
        {owed > 0 ? (
          <Text role="label" color="destructiveText">{`${t('purchasing.detail.owed')} ${format.moneySafe(owed)}`}</Text>
        ) : null}
      </View>
    </CardShell>
  );
}

function ExpenseCard({ row, onOpen }: { row: ExpenseRow; onOpen: (row: ExpenseRow) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const day = useDay();
  const display = payDisplay({ voided: row.voided, paid: row.paid, outstanding: row.outstanding, dueDate: row.dueDate }, todayIso());
  const status = t(PAY_DISPLAY_KEY[display]);
  const key = EXPENSE_CATEGORY_KEY[row.category as ExpenseCategory];
  const category = key ? t(key) : row.category;
  const owed = display !== 'paid' && display !== 'voided' ? row.outstanding : 0;
  return (
    <CardShell
      label={`${row.description || category}, ${category}, ${day(row.date)}, ${format.moneySafe(row.amount)}, ${status}`}
      onPress={() => onOpen(row)}
      testID={`purchasing-expense-${row.id}`}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Text role="label" weight="semibold" color="foreground" style={{ flex: 1 }} numberOfLines={2}>
          {row.description || category}
        </Text>
        <StatusBadge tone={PAY_TONE[display]} label={status} />
      </View>
      <Text role="caption" color="mutedForeground">{`${category} · ${day(row.date)}`}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text role="label" weight="semibold" color="foreground">
          {format.moneySafe(row.amount)}
        </Text>
        {owed > 0 ? (
          <Text role="label" color="destructiveText">{`${t('purchasing.detail.owed')} ${format.moneySafe(owed)}`}</Text>
        ) : null}
      </View>
    </CardShell>
  );
}

function SupplierCard({ row, onOpen }: { row: SupplierRow; onOpen: (row: SupplierRow) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  return (
    <CardShell
      label={`${row.name}${row.phone ? `, ${row.phone}` : ''}, ${t('purchasing.supplier.owedToThem')} ${format.moneySafe(row.payable)}`}
      onPress={() => onOpen(row)}
      testID={`purchasing-supplier-${row.id}`}
    >
      <Text role="label" weight="semibold" color="foreground">
        {row.name}
      </Text>
      {row.phone ? (
        <Text role="caption" color="mutedForeground">
          {row.phone}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text role="caption" color="mutedForeground">{`${t('purchasing.supplier.totalPurchases')} ${format.moneySafe(row.totalPurchases)}`}</Text>
        {row.payable > 0 ? (
          <Text role="label" color="destructiveText">{`${t('purchasing.supplier.owedToThem')} ${format.moneySafe(row.payable)}`}</Text>
        ) : null}
      </View>
    </CardShell>
  );
}

/* ------------------------------------------------------------------ filter sheet */

function FilterSheet({
  visible,
  filters,
  showPayment,
  onChange,
  onClose,
}: {
  visible: boolean;
  filters: ListFilters;
  showPayment: boolean;
  onChange: (f: ListFilters) => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('purchasing.filter.title')}
      onClose={onClose}
      noCancel
      testID="purchasing-filter"
      actions={[
        { label: t('purchasing.filter.reset'), onPress: () => onChange(DEFAULT_FILTERS), variant: 'secondary', testID: 'purchasing-filter-reset' },
        { label: t('purchasing.filter.done'), onPress: onClose, testID: 'purchasing-filter-done' },
      ]}
    >
      <View style={{ gap: 6 }}>
        <FieldHeader label={t('purchasing.filter.period')} required />
        <ChipGroup accessibilityLabel={t('purchasing.filter.period')}>
          {PERIOD_PRESETS.map((p) => (
            <Chip key={p.key} label={t(p.labelKey)} selected={filters.period === p.key} onPress={() => onChange({ ...filters, period: p.key })} testID={`purchasing-filter-period-${p.key}`} />
          ))}
        </ChipGroup>
      </View>
      {showPayment ? (
        <View style={{ gap: 6 }}>
          <FieldHeader label={t('purchasing.filter.payment')} required />
          <ChipGroup accessibilityLabel={t('purchasing.filter.payment')}>
            {PAYMENT_FILTERS.map((p) => (
              <Chip key={p.key} label={t(p.labelKey)} selected={filters.payment === p.key} onPress={() => onChange({ ...filters, payment: p.key })} testID={`purchasing-filter-pay-${p.key}`} />
            ))}
          </ChipGroup>
        </View>
      ) : null}
    </PurchasingSheetFrame>
  );
}

/* ------------------------------------------------------------------ screen */

function PurchasingContent({ duesRequest }: PurchasingScreenProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { permissions } = useAuth();

  const [tab, setTab] = useState<PurchasingTab>('purchases');
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ListFilters>(DEFAULT_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [summaryKey, setSummaryKey] = useState(0);
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordSupplier, setRecordSupplier] = useState<{ id: string; name: string } | null>(null);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [supplierAdd, setSupplierAdd] = useState(false);
  const [selPurchase, setSelPurchase] = useState<PurchaseRow | null>(null);
  const [selExpense, setSelExpense] = useState<ExpenseRow | null>(null);
  const [selSupplier, setSelSupplier] = useState<SupplierRow | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  useEffect(() => {
    if (!duesRequest) return;
    setTab('purchases');
    setLocalSearch('');
    setSearch('');
    setFilters({ period: 'all', payment: 'DUE' });
  }, [duesRequest]);

  const purchases = usePurchases(search, filters, tab === 'purchases');
  const expenses = useExpenses(search, filters, tab === 'expenses');
  const suppliers = useSuppliers(tab === 'suppliers');
  const kpis = useSummary(filters, tab === 'purchases', summaryKey);

  const canRecord = can(permissions, 'purchasing.create');
  const canAddSupplier = can(permissions, 'settings.update');
  const filterCount = activeFilterCount(filters);
  const hasQuery = search !== '' || (tab !== 'suppliers' && filterCount > 0);

  const supplierRows = useMemo(() => filterSuppliers(suppliers.rows, search), [suppliers.rows, search]);
  const totals = useMemo(() => supplierTotals(suppliers.rows), [suppliers.rows]);
  const list = tab === 'purchases' ? purchases : tab === 'expenses' ? expenses : null;
  const status = tab === 'suppliers' ? suppliers.status : (list?.status ?? 'loading');
  const refreshing = tab === 'suppliers' ? suppliers.refreshing : (list?.refreshing ?? false);

  const items: Row[] = useMemo(() => {
    if (tab === 'purchases') return purchases.items.map((row) => ({ kind: 'purchase', key: row.id, row }));
    if (tab === 'expenses') return expenses.items.map((row) => ({ kind: 'expense', key: row.id, row }));
    return supplierRows.map((row) => ({ kind: 'supplier', key: row.id, row }));
  }, [tab, purchases.items, expenses.items, supplierRows]);
  const showItems = status === 'ready' && items.length > 0;

  const rows = useMemo<Row[]>(() => [{ kind: 'controls', key: 'controls' }, ...(showItems ? items : [{ kind: 'state', key: 'state' } as Row])], [showItems, items]);

  const clearQuery = useCallback(() => {
    setLocalSearch('');
    setSearch('');
    setFilters(DEFAULT_FILTERS);
  }, []);

  const reloadAll = useCallback(() => {
    purchases.reload();
    expenses.reload();
    suppliers.reload();
    setSummaryKey((n) => n + 1);
  }, [purchases, expenses, suppliers]);

  const tabOptions: FilterChipOption<PurchasingTab>[] = PURCHASING_TABS.map((entry) => ({
    key: entry.key,
    label: t(entry.labelKey),
    testID: `purchasing-tab-${entry.key}`,
  }));

  const addLabel = tab === 'purchases' ? t('purchasing.record.title') : tab === 'expenses' ? t('purchasing.expense.recordTitle') : t('purchasing.supplier.addTitle');
  const canAdd = tab === 'suppliers' ? canAddSupplier : canRecord;
  const onAdd = () => {
    if (tab === 'purchases') {
      setRecordSupplier(null);
      setRecordOpen(true);
    } else if (tab === 'expenses') setExpenseOpen(true);
    else setSupplierAdd(true);
  };

  const money = (n: number) => format.moneySafe(n);
  const count = (n: number) => format.numberSafe(Math.round(n));
  const tiles: KpiTile[] =
    tab === 'purchases'
      ? [
          { key: 'total', label: t('purchasing.kpi.total'), value: kpis ? kpis.totalPurchases : null, format: money },
          { key: 'paid', label: t('purchasing.kpi.paid'), value: kpis ? kpis.paid : null, format: money },
          { key: 'payable', label: t('purchasing.kpi.payable'), value: kpis ? kpis.payable : null, format: money, tone: 'owed' },
          { key: 'orders', label: t('purchasing.kpi.orders'), value: kpis ? kpis.orders : null, format: count },
        ]
      : tab === 'suppliers'
        ? [
            { key: 'count', label: t('purchasing.kpi.suppliers'), value: suppliers.status === 'ready' ? totals.count : null, format: count },
            { key: 'owed', label: t('purchasing.kpi.owedToSuppliers'), value: suppliers.status === 'ready' ? totals.payable : null, format: money, tone: 'owed' },
          ]
        : [];

  const fogId = 'purchasingStickyFog';
  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="purchasing-sticky-controls">
      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.sm }}>
        {/* flexWrap + a title that never shrinks (capped at the row width): when the add button does not fit beside the title
            (200% font scale) it drops to its own line instead of squeezing the title into a mid-word break. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: tokens.spacing.sm, rowGap: tokens.spacing.xs }}>
          <Text role="title" color="foreground" style={{ flexGrow: 1, flexShrink: 0, maxWidth: '100%', fontWeight: '700' }} accessibilityRole="header">
            {t('purchasing.title')}
          </Text>
          {canAdd ? <Button label={addLabel} leadingIcon="plus" variant="primary" size="md" fullWidth={false} onPress={onAdd} testID="purchasing-add" /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs + 2 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <SearchField
              value={localSearch}
              onChangeText={(text) => {
                setLocalSearch(text);
                if (!text.trim()) setSearch('');
              }}
              placeholder={t(tab === 'suppliers' ? 'purchasing.supplier.search' : tab === 'purchases' ? 'purchasing.search.purchases' : 'purchasing.search.expenses')}
              testID="purchasing-search"
            />
          </View>
          {tab !== 'suppliers' ? (
            <PressableSurface
              accessibilityRole="button"
              accessibilityLabel={t('purchasing.filter.title')}
              pressedStyle="overlay"
              onPress={() => setFilterOpen(true)}
              testID="purchasing-filters-button"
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
                  testID="purchasing-filter-count"
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 6,
                    backgroundColor: colors.primary,
                    minWidth: 16,
                    height: 16,
                    borderRadius: tokens.radius.full,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 3,
                  }}
                >
                  <Text role="caption" color="primaryForeground" style={{ fontWeight: '700', fontSize: 9, lineHeight: 11 }}>
                    {format.numberSafe(filterCount)}
                  </Text>
                </View>
              ) : null}
            </PressableSurface>
          ) : null}
        </View>
        <FilterChips options={tabOptions} selected={tab} onSelect={setTab} accessibilityLabel={t('purchasing.tabs.label')} testID="purchasing-tabs" />
      </View>
      <View pointerEvents="none" testID="purchasing-sticky-fog" style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT, zIndex: 10 }}>
        <Svg width="100%" height={FOG_HEIGHT}>
          <Defs>
            <LinearGradient id={fogId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={FOG_HEIGHT} fill={`url(#${fogId})`} />
        </Svg>
      </View>
    </View>
  );

  const listHeader =
    tiles.length > 0 ? (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, paddingBottom: tokens.spacing.xs, backgroundColor: colors.card }}>
        <PurchasingKpiRow tiles={tiles} testID="purchasing-kpis" />
      </View>
    ) : (
      <View style={{ height: tokens.spacing.xs, backgroundColor: colors.card }} />
    );

  let empty: ReactNode;
  if (status === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="purchasing-loading">
        <SkeletonList rows={6} />
      </View>
    );
  } else if (status === 'error') {
    empty = <ErrorState kind="network" onRetry={tab === 'suppliers' ? suppliers.reload : (list?.reload ?? reloadAll)} testID="purchasing-error" />;
  } else if (hasQuery) {
    empty = (
      <EmptyState
        testID="purchasing-empty-filtered"
        title={t('purchasing.empty.filteredTitle')}
        description={t('purchasing.empty.filteredMessage')}
        action={{ label: t('purchasing.empty.clear'), onPress: clearQuery, variant: 'secondary' }}
      />
    );
  } else {
    empty = <EmptyState testID="purchasing-empty" title={t(`purchasing.empty.${tab}.title`)} description={t(`purchasing.empty.${tab}.message`)} />;
  }

  const footer =
    showItems && list && (list.loadingMore || list.moreFailed) ? (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}>
        {list.loadingMore ? (
          <ActivityIndicator color={colors.primary} testID="purchasing-loading-more" accessibilityLabel={t('inventory.loading')} />
        ) : (
          <>
            <Text role="caption" color="destructiveText" testID="purchasing-more-failed">
              {t('purchasing.loadMoreFailed')}
            </Text>
            <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={list.loadMore} testID="purchasing-load-more-retry" />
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
      case 'purchase':
        return <PurchaseCard row={item.row} onOpen={setSelPurchase} />;
      case 'expense':
        return <ExpenseCard row={item.row} onOpen={setSelExpense} />;
      default:
        return <SupplierCard row={item.row} onOpen={setSelSupplier} />;
    }
  };

  const refreshList = () => {
    if (tab === 'suppliers') suppliers.refresh();
    else {
      list?.refresh();
      if (tab === 'purchases') setSummaryKey((n) => n + 1);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-purchasing">
      <FlatList<Row>
        testID="purchasing-list"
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

      <FilterSheet visible={filterOpen} filters={filters} showPayment onChange={setFilters} onClose={() => setFilterOpen(false)} />
      <PurchaseDetailSheet
        row={selPurchase}
        onClose={() => setSelPurchase(null)}
        onChanged={() => {
          setSelPurchase(null);
          reloadAll();
        }}
      />
      <ExpenseDetailSheet
        row={selExpense}
        onClose={() => setSelExpense(null)}
        onChanged={() => {
          setSelExpense(null);
          reloadAll();
        }}
      />
      <SupplierDetailSheet
        supplier={selSupplier}
        onClose={() => setSelSupplier(null)}
        onChanged={() => {
          setSelSupplier(null);
          suppliers.reload();
        }}
        onRecordPurchase={(s) => {
          setSelSupplier(null);
          setRecordSupplier({ id: s.id, name: s.name });
          setTab('purchases');
          setRecordOpen(true);
        }}
      />
      <RecordPurchaseSheet
        visible={recordOpen}
        initialSupplier={recordSupplier}
        onClose={() => setRecordOpen(false)}
        onSaved={() => {
          setRecordOpen(false);
          reloadAll();
        }}
      />
      <RecordExpenseSheet
        visible={expenseOpen}
        onClose={() => setExpenseOpen(false)}
        onSaved={() => {
          setExpenseOpen(false);
          reloadAll();
        }}
      />
      <SupplierFormSheet
        visible={supplierAdd}
        mode="create"
        onClose={() => setSupplierAdd(false)}
        onSaved={() => {
          setSupplierAdd(false);
          suppliers.reload();
        }}
      />
    </View>
  );
}
