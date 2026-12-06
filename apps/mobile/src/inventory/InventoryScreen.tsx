/**
 * Inventory tab body (T-20261206-galib-05, read-only first slice).
 *
 * Six-tab shell entry for the five web inventory categories (Medicine | Semen | Milk | Feed |
 * Other — web order, same information design), rebuilt for a phone: a segmented category switcher
 * over a card list (no table/grid toggle — cards only), a server-side search field, an ICON-ONLY
 * filter button opening a filter sheet, pull-to-refresh, cursor "Load more", and the standard
 * loading/empty/error/offline states. Tapping a card opens a detail sheet (SheetModal, the
 * TimelineEventDetailSheet pattern) — no new routes, no write flows in this slice.
 *
 * Gated by the same permission the tab bar uses (`inventory.read`, from the nav config), so a deep
 * link cannot reach the screen without it. ADR-007: no shadows; rows are bordered `card` surfaces.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { FlatList, RefreshControl, SectionList, TextInput, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { FilterIcon, SearchIcon } from '../cattle/CattleIcons.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import type { Formatters } from '../i18n/formatters.ts';
import { TABS } from '../navigation/nav-config.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import type { TranslateFn } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { spacing } from '../theme/tokens.ts';
import { EquipmentCard, FeedCard, MedicineCard, MilkTankCard, SemenBatchCard, SemenTankCard } from './InventoryCards.tsx';
import { MilkStatsPanel, SectionHeading, computeMilkTotals } from './InventoryVisuals.tsx';
import { PillIcon, TankIcon } from '../assets/icons/index.ts';
import {
  DEFAULT_CATEGORY,
  EQUIPMENT_TYPE_KEYS,
  FEED_CLASS_KEYS,
  INVENTORY_CATEGORIES,
  MEDICINE_CATEGORY_KEYS,
  MEDICINE_TYPE_KEYS,
  expiryBadge,
  semenTankNeedsRefill,
  stockBadge,
  type EquipmentRow,
  type FeedRow,
  type InventoryCategoryKey,
  type MedicineRow,
  type MilkTankRow,
  type SemenBatchRow,
  type SemenTankRow,
  type SheetContent,
} from './inventory-model.ts';
import { InventoryDetailSheet, InventoryFilterSheet } from './InventorySheets.tsx';
import { EMPTY_FILTERS, activeFilterCount, useInventoryScreen, type InventoryFilters } from './useInventoryScreen.ts';

const INVENTORY_PERMISSION = TABS.find((tab) => tab.key === 'inventory')?.permission ?? 'inventory.read';
type Translate = TranslateFn;

export function InventoryScreen() {
  return (
    <PermissionGate permission={INVENTORY_PERMISSION}>
      <InventoryContent />
    </PermissionGate>
  );
}

/* ------------------------------------------------------------------ detail sheet builders */

function buildMedicineDetail(row: MedicineRow, t: Translate, format: Formatters): SheetContent {
  const lines: SheetContent['lines'] = [
    {
      label: t('inventory.field.stock'),
      value: `${format.numberSafe(row.currentStock)}${row.unitSymbol ? ` ${row.unitSymbol}` : ''}`,
    },
    { label: t('inventory.field.costPerUnit'), value: format.moneySafe(row.costPerUnit) },
  ];
  if (row.purchaseDate) lines.push({ label: t('inventory.field.received'), value: format.dateSafe(new Date(row.purchaseDate)) });
  if (row.expiryDate) lines.push({ label: t('inventory.field.expiry'), value: format.dateSafe(new Date(row.expiryDate)) });
  if (row.milkWithdrawalDays !== null) {
    lines.push({
      label: t('inventory.field.milkWithdrawal'),
      value: t('inventory.field.days', { count: format.numberSafe(row.milkWithdrawalDays) }),
    });
  }
  if (row.meatWithdrawalDays !== null) {
    lines.push({
      label: t('inventory.field.meatWithdrawal'),
      value: t('inventory.field.days', { count: format.numberSafe(row.meatWithdrawalDays) }),
    });
  }
  if (row.manufacturer) lines.push({ label: t('inventory.field.manufacturer'), value: row.manufacturer });
  if (row.notes) lines.push({ label: t('inventory.field.notes'), value: row.notes });
  const expiry = expiryBadge(row.expiryStatus);
  const stock = stockBadge(row.stockStatus);
  const subtitle = [
    t(MEDICINE_TYPE_KEYS[row.type] ?? MEDICINE_TYPE_KEYS['OTHER']!),
    t(MEDICINE_CATEGORY_KEYS[row.category] ?? MEDICINE_CATEGORY_KEYS['OTHER']!),
    stock ? t(stock.labelKey) : null,
    expiry ? t(expiry.labelKey) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return { title: row.name, subtitle: subtitle || null, lines };
}

function buildFeedDetail(row: FeedRow, t: Translate, format: Formatters): SheetContent {
  const lines: SheetContent['lines'] = [
    {
      label: t('inventory.field.stock'),
      value: `${format.numberSafe(row.currentStock)}${row.unitSymbol ? ` ${row.unitSymbol}` : ''}`,
    },
    { label: t('inventory.field.costPerUnit'), value: format.moneySafe(row.costPerUnit) },
  ];
  if (row.purchaseDate) lines.push({ label: t('inventory.field.received'), value: format.dateSafe(new Date(row.purchaseDate)) });
  if (row.kgEquivalent !== null) {
    lines.push({
      label: t('inventory.feed.kgLabel'),
      value: t('inventory.feed.kgEquivalent', { value: format.numberSafe(row.kgEquivalent) }),
    });
  }
  if (row.supplier) lines.push({ label: t('inventory.field.supplier'), value: row.supplier });
  row.batches.forEach((lot, i) => {
    lines.push({
      label: t('inventory.feed.lot', { n: format.numberSafe(i + 1) }),
      value: `${format.numberSafe(lot.currentStock)}${row.unitSymbol ? ` ${row.unitSymbol}` : ''} · ${format.moneySafe(lot.costPerUnit)}`,
    });
  });
  if (row.notes) lines.push({ label: t('inventory.field.notes'), value: row.notes });
  const stock = stockBadge(row.stockStatus);
  const subtitle = [t(FEED_CLASS_KEYS[row.feedClass] ?? FEED_CLASS_KEYS['OTHER']!), stock ? t(stock.labelKey) : null]
    .filter(Boolean)
    .join(' · ');
  return { title: row.name, subtitle: subtitle || null, lines };
}

function buildEquipmentDetail(row: EquipmentRow, t: Translate, format: Formatters): SheetContent {
  const lines: SheetContent['lines'] = [
    {
      label: t('inventory.field.stock'),
      value: `${format.numberSafe(row.currentStock)} ${row.unitSymbol ?? t('inventory.equipment.pieces')}`,
    },
    { label: t('inventory.field.costPerUnit'), value: format.moneySafe(row.costPerUnit) },
  ];
  if (row.purchaseDate) lines.push({ label: t('inventory.field.received'), value: format.dateSafe(new Date(row.purchaseDate)) });
  if (row.assetId) lines.push({ label: t('inventory.field.assetId'), value: row.assetId });
  if (row.notes) lines.push({ label: t('inventory.field.notes'), value: row.notes });
  const stock = stockBadge(row.stockStatus);
  const subtitle = [t(EQUIPMENT_TYPE_KEYS[row.type] ?? EQUIPMENT_TYPE_KEYS['OTHER']!), stock ? t(stock.labelKey) : null]
    .filter(Boolean)
    .join(' · ');
  return { title: row.name, subtitle: subtitle || null, lines };
}

function buildSemenTankDetail(row: SemenTankRow, t: Translate, format: Formatters): SheetContent {
  const lines: SheetContent['lines'] = [
    {
      label: t('inventory.semen.strawInStock'),
      value: `${format.numberSafe(row.strawInStock)} / ${format.numberSafe(row.strawCapacity)}`,
    },
    { label: t('inventory.semen.availableCapacity'), value: format.numberSafe(row.availableCapacity) },
  ];
  if (row.currentTempC !== null) {
    lines.push({ label: t('inventory.semen.temp'), value: t('inventory.semen.tempValue', { value: format.numberSafe(row.currentTempC) }) });
  }
  if (row.ln2LevelPct !== null) lines.push({ label: t('inventory.semen.ln2'), value: `${format.numberSafe(row.ln2LevelPct)}%` });
  if (row.numCanisters !== null) lines.push({ label: t('inventory.semen.canisters'), value: format.numberSafe(row.numCanisters) });
  if (row.numGoblets !== null) lines.push({ label: t('inventory.semen.goblets'), value: format.numberSafe(row.numGoblets) });
  if (row.modelManufacturer) lines.push({ label: t('inventory.semen.model'), value: row.modelManufacturer });
  if (row.storageLocation) lines.push({ label: t('inventory.semen.location'), value: row.storageLocation });
  return {
    title: row.name,
    subtitle: t(semenTankNeedsRefill(row) ? 'inventory.semen.needsRefill' : 'inventory.semen.stable'),
    lines,
  };
}

function buildSemenBatchDetail(row: SemenBatchRow, tankName: string | null, t: Translate, format: Formatters): SheetContent {
  const lines: SheetContent['lines'] = [{ label: t('inventory.semen.strawLeft'), value: format.numberSafe(row.strawQuantity) }];
  if (row.breed) lines.push({ label: t('inventory.semen.breed'), value: row.breed });
  if (row.semenType) {
    lines.push({
      label: t('inventory.semen.type'),
      value: t(row.semenType === 'SEX_SORTED' ? 'inventory.semenType.sexSorted' : 'inventory.semenType.conventional'),
    });
  }
  if (row.semenType === 'SEX_SORTED' && row.targetSex) {
    lines.push({
      label: t('inventory.semen.targetSex'),
      value: t(row.targetSex === 'FEMALE' ? 'inventory.targetSex.female' : 'inventory.targetSex.male'),
    });
  }
  if (row.strawColor) lines.push({ label: t('inventory.semen.strawColor'), value: row.strawColor });
  lines.push({ label: t('inventory.semen.tank'), value: tankName ?? t('inventory.semen.noTank') });
  if (row.canister) lines.push({ label: t('inventory.semen.canister'), value: row.canister });
  if (row.goblet) lines.push({ label: t('inventory.semen.goblet'), value: row.goblet });
  if (row.costPerUnit !== null) lines.push({ label: t('inventory.field.costPerUnit'), value: format.moneySafe(row.costPerUnit) });
  if (row.initialVitalityPct !== null) {
    lines.push({ label: t('inventory.semen.vitality'), value: `${format.numberSafe(row.initialVitalityPct)}%` });
  }
  if (row.notes) lines.push({ label: t('inventory.field.notes'), value: row.notes });
  return { title: row.name, subtitle: row.batchCode, lines };
}

function buildMilkTankDetail(row: MilkTankRow, t: Translate, format: Formatters): SheetContent {
  const lines: SheetContent['lines'] = [
    { label: t('inventory.milk.volume'), value: `${format.numberSafe(row.currentVolumeL)} ${t('inventory.unit.litre')}` },
    { label: t('inventory.milk.totalCapacity'), value: `${format.numberSafe(row.totalCapacityL)} ${t('inventory.unit.litre')}` },
    { label: t('inventory.milk.fillLabel'), value: `${format.numberSafe(Math.round(row.fillPct))}%` },
  ];
  if (row.fatPct !== null) lines.push({ label: t('inventory.milk.fat'), value: `${format.numberSafe(row.fatPct)}%` });
  if (row.proteinPct !== null) lines.push({ label: t('inventory.milk.protein'), value: `${format.numberSafe(row.proteinPct)}%` });
  if (row.snfPct !== null) lines.push({ label: t('inventory.milk.snf'), value: `${format.numberSafe(row.snfPct)}%` });
  const badges = [row.isPrimary ? t('inventory.milk.primary') : null, row.isActive ? null : t('inventory.milk.inactive')].filter(Boolean);
  return {
    title: row.name,
    subtitle: [t(row.tankType === 'SELLABLE' ? 'inventory.milkType.sellable' : 'inventory.milkType.withholding'), ...badges]
      .filter(Boolean)
      .join(' · '),
    lines,
  };
}

/* ------------------------------------------------------------------ category switcher */

function CategorySwitcher({ active, onSelect }: { active: InventoryCategoryKey; onSelect: (key: InventoryCategoryKey) => void }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  // C1 (owner feedback): five EQUAL-width segments in a plain row, no horizontal scroll — nothing
  // can clip at rest; long labels (Bangla, 200% font scale) WRAP inside their segment instead of
  // truncating (no numberOfLines, per the app's Bangla rule).
  return (
    <View
      testID="inventory-category-switcher"
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        gap: 2,
        backgroundColor: colors.muted,
        borderRadius: tokens.radius.md,
        padding: 3,
        marginHorizontal: tokens.spacing.md,
        marginTop: tokens.spacing.sm,
      }}
    >
      {INVENTORY_CATEGORIES.map((cat) => {
        const selected = cat.key === active;
        return (
          <PressableSurface
            key={cat.key}
            accessibilityRole="tab"
            accessibilityLabel={t(cat.labelKey)}
            accessibilityState={{ selected }}
            pressedStyle="overlay"
            onPress={() => onSelect(cat.key)}
            testID={`inventory-cat-${cat.key}`}
            style={{
              flex: 1,
              minHeight: tokens.touchTarget.min,
              paddingHorizontal: 2,
              paddingVertical: tokens.spacing.xs,
              borderRadius: tokens.radius.md - 2,
              backgroundColor: selected ? colors.card : 'transparent',
              borderWidth: selected ? 1 : 0,
              borderColor: selected ? colors.border : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              role="caption"
              weight={selected ? 'semibold' : 'regular'}
              color={selected ? 'foreground' : 'mutedForeground'}
              style={{ textAlign: 'center' }}
            >
              {t(cat.labelKey)}
            </Text>
          </PressableSurface>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ content */

function InventoryContent() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();

  const [category, setCategory] = useState<InventoryCategoryKey>(DEFAULT_CATEGORY);
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<InventoryFilters>(EMPTY_FILTERS);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [detail, setDetail] = useState<SheetContent | null>(null);

  const data = useInventoryScreen(category, search, filters);
  const cfg = INVENTORY_CATEGORIES.find((c) => c.key === category) ?? INVENTORY_CATEGORIES[0]!;
  const filterCount = activeFilterCount(category, filters);

  // Debounce the search box before hitting the server-side `search` param.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const onSearchChange = useCallback((text: string) => {
    setLocalSearch(text);
    if (!text.trim()) setSearch('');
  }, []);
  const clearSearch = useCallback(() => {
    setLocalSearch('');
    setSearch('');
  }, []);

  const onCategory = useCallback((key: InventoryCategoryKey) => {
    // B2 (review): the search box is per-category UI — switching categories must fully reset the
    // term, or a hidden leftover leaks into the next list's query (and Milk's whitelist DTO 400s
    // on `search`). Clear both the input and the debounced value.
    setCategory(key);
    setLocalSearch('');
    setSearch('');
    setDetail(null);
  }, []);

  const hasQuery = search.trim() !== '' || filterCount > 0;

  const tankNameById = new Map<string, string>();
  for (const tank of data.semenTanks) tankNameById.set(tank.id, tank.name);

  const listHeader = (
    <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, gap: tokens.spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs + 2 }}>
        {cfg.searchable ? (
          <View
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              minHeight: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              paddingLeft: tokens.spacing.sm,
              paddingRight: tokens.spacing.xs,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.inputBorder,
              borderRadius: tokens.radius.md,
              gap: tokens.spacing.xs,
            }}
          >
            <SearchIcon size={16} color={colors.mutedForeground} />
            <TextInput
              testID="inventory-search"
              value={localSearch}
              onChangeText={onSearchChange}
              placeholder={t('inventory.search.placeholder', { category: t(cfg.labelKey) })}
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              style={{
                flex: 1,
                color: colors.foreground,
                fontSize: 13,
                paddingVertical: tokens.spacing.xs,
                paddingRight: localSearch.length > 0 ? 28 : 4,
              }}
            />
            {localSearch.length > 0 ? (
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={t('inventory.a11y.clearSearch')}
                pressedStyle="overlay"
                onPress={clearSearch}
                testID="inventory-search-clear"
                hitSlop={tokens.spacing.xs}
                style={{
                  position: 'absolute',
                  right: 8,
                  width: 28,
                  height: 28,
                  borderRadius: tokens.radius.full,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Glyph name="close" size={16} color="mutedForeground" />
              </PressableSurface>
            ) : null}
          </View>
        ) : null}
        {cfg.filterable ? (
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('inventory.filters.open')}
            pressedStyle="overlay"
            onPress={() => setFilterSheetOpen(true)}
            testID="inventory-filters-button"
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: tokens.touchTarget.min,
              minHeight: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: filterCount > 0 ? colors.primaryEdge : colors.border,
              backgroundColor: filterCount > 0 ? colors.successTint : colors.card,
              position: 'relative',
              flexShrink: 0,
            }}
          >
            <FilterIcon size={18} color={filterCount > 0 ? colors.primary : colors.foreground} />
            {filterCount > 0 ? (
              <View
                testID="inventory-filter-count"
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
                  {filterCount}
                </Text>
              </View>
            ) : null}
          </PressableSurface>
        ) : null}
      </View>
      {data.offlineShown ? (
        <View testID="inventory-offline-note" style={{ gap: 2 }}>
          <Text role="caption" color="mutedForeground">
            {t('inventory.offline')}
          </Text>
          {data.fetchedAt !== null ? (
            <Text role="caption" color="mutedForeground">
              {t('inventory.lastUpdated', { time: format.dateTimeSafe(new Date(data.fetchedAt)) })}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const emptyBody: ReactNode = (
    <EmptyState
      testID="inventory-empty"
      title={t(hasQuery ? 'inventory.noMatch.title' : 'inventory.empty.title')}
      description={t(hasQuery ? 'inventory.noMatch.message' : 'inventory.empty.message', { category: t(cfg.labelKey) })}
    />
  );

  const loadMoreFooter = data.hasMore ? (
    <View style={{ paddingTop: tokens.spacing.sm }}>
      <Button
        label={data.loadingMore ? t('inventory.loading') : t('inventory.loadMore')}
        variant="secondary"
        size="md"
        loading={data.loadingMore}
        onPress={data.loadMore}
        testID="inventory-load-more"
      />
    </View>
  ) : undefined;

  let body: ReactNode;
  if (data.status === 'error') {
    body = <ErrorState kind="network" onRetry={data.reload} testID="inventory-error" />;
  } else if (data.status === 'loading') {
    body = (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.md }}>
        <SkeletonList rows={5} />
      </View>
    );
  } else if (category === 'semen') {
    if (data.semenTanks.length === 0 && data.semenBatches.length === 0) {
      body = emptyBody;
    } else {
      type SemenItem = SemenTankRow | SemenBatchRow;
      // C3 (owner feedback): a section only renders when it has rows — an empty "Storage tanks"
      // header can no longer float over nothing; instead the other section shows an inline hint.
      const sections: Array<{ key: string; data: SemenItem[] }> = [];
      if (data.semenTanks.length > 0) sections.push({ key: 'tanks', data: data.semenTanks });
      if (data.semenBatches.length > 0) sections.push({ key: 'batches', data: data.semenBatches });
      const tanksEmptyHint =
        data.semenTanks.length === 0 && data.semenBatches.length > 0 ? (
          <View
            testID="inventory-semen-tanks-empty"
            style={{
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: colors.border,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.md,
              alignItems: 'center',
            }}
          >
            <Text role="label" color="mutedForeground">
              {t('inventory.semen.tanksEmpty')}
            </Text>
          </View>
        ) : null;
      const batchesEmptyHint =
        data.semenBatches.length === 0 && data.semenTanks.length > 0 ? (
          <View
            testID="inventory-semen-batches-empty"
            style={{
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: colors.border,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.md,
              alignItems: 'center',
            }}
          >
            <Text role="label" color="mutedForeground">
              {t('inventory.semen.batchesEmpty')}
            </Text>
          </View>
        ) : null;
      body = (
        <SectionList
          testID="inventory-semen-list"
          sections={sections}
          renderItem={({ item, section }: { item: SemenItem; section: { key: string } }) =>
            section.key === 'tanks' ? (
              <SemenTankCard
                row={item as SemenTankRow}
                onOpen={(tank) => setDetail(buildSemenTankDetail(tank, t, format))}
              />
            ) : (
              <SemenBatchCard
                row={item as SemenBatchRow}
                tankName={(item as SemenBatchRow).tankId ? tankNameById.get((item as SemenBatchRow).tankId as string) ?? null : null}
                onOpen={(batch) =>
                  setDetail(buildSemenBatchDetail(batch, batch.tankId ? tankNameById.get(batch.tankId) ?? null : null, t, format))
                }
              />
            )
          }
          renderSectionHeader={({ section }: { section: { key: string } }) => (
            <SectionHeading
              testID={`inventory-semen-heading-${section.key}`}
              title={section.key === 'tanks' ? t('inventory.semen.tanksTitle') : t('inventory.semen.batchesTitleShort')}
              countText={
                section.key === 'tanks'
                  ? format.numberSafe(data.semenTanks.length)
                  : format.numberSafe(data.semenBatches.length)
              }
              icon={section.key === 'tanks' ? <TankIcon size={16} color={colors.primaryText} /> : <PillIcon size={16} color={colors.primaryText} />}
            />
          )}
          keyExtractor={(item: SemenItem) => item.id}
          ListHeaderComponent={
            <>
              {listHeader}
              {tanksEmptyHint}
            </>
          }
          contentContainerStyle={{ padding: tokens.spacing.md, backgroundColor: colors.background, gap: 0 }}
          ItemSeparatorComponent={() => <View style={{ height: tokens.spacing.md }} />}
          SectionSeparatorComponent={() => <View style={{ height: tokens.spacing.lg }} />}
          refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
          ListFooterComponent={
            <>
              {batchesEmptyHint}
              {loadMoreFooter}
            </>
          }
        />
      );
    }
  } else if (category === 'milk') {
    // C2 (owner feedback): milk is hero-first — the statistics container above the tank cards
    // mirrors web `milk-stats-card.tsx`; each tank is a can-fill hero card (web `milk-tank-card.tsx`).
    if (data.milkTanks.length === 0) {
      body = emptyBody;
    } else {
      body = (
        <FlatList
          testID="inventory-list-milk"
          data={data.milkTanks}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={
            <>
              {listHeader}
              <MilkStatsPanel totals={computeMilkTotals(data.milkTanks)} />
            </>
          }
          contentContainerStyle={{ padding: tokens.spacing.md, backgroundColor: colors.background }}
          ItemSeparatorComponent={() => <View style={{ height: tokens.spacing.md }} />}
          refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
          renderItem={({ item }) => <MilkTankCard row={item} onOpen={(m) => setDetail(buildMilkTankDetail(m, t, format))} />}
        />
      );
    }
  } else {
    const rows: (MedicineRow | FeedRow | EquipmentRow)[] =
      category === 'medicine'
        ? data.medicine
        : category === 'feed'
          ? data.feed
          : data.equipment;
    if (rows.length === 0) {
      body = emptyBody;
    } else {
      body = (
        <FlatList
          testID={`inventory-list-${category}`}
          data={rows}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={listHeader}
          contentContainerStyle={{ padding: tokens.spacing.md, backgroundColor: colors.background }}
          ItemSeparatorComponent={() => <View style={{ height: spacing.xs }} />}
          refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
          ListFooterComponent={loadMoreFooter}
          renderItem={({ item }) => {
            if (category === 'medicine') {
              const row = item as MedicineRow;
              return <MedicineCard row={row} onOpen={(m) => setDetail(buildMedicineDetail(m, t, format))} />;
            }
            if (category === 'feed') {
              const row = item as FeedRow;
              return <FeedCard row={row} onOpen={(f) => setDetail(buildFeedDetail(f, t, format))} />;
            }
            const row = item as EquipmentRow;
            return <EquipmentCard row={row} onOpen={(e) => setDetail(buildEquipmentDetail(e, t, format))} />;
          }}
        />
      );
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="screen-inventory">
      <CategorySwitcher active={category} onSelect={onCategory} />
      {body}
      <InventoryFilterSheet
        visible={filterSheetOpen}
        category={category}
        filters={filters}
        onChange={setFilters}
        onClose={() => setFilterSheetOpen(false)}
      />
      <InventoryDetailSheet content={detail} onClose={() => setDetail(null)} />
    </View>
  );
}

