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
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, SectionList, TextInput, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { FilterIcon, SearchIcon } from '../cattle/CattleIcons.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import type { Formatters } from '../i18n/formatters.ts';
import { TABS } from '../navigation/nav-config.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { can } from '../permissions/can.ts';
import { AdjustStockSheet } from './AdjustStockSheet.tsx';
import { MedicineFormSheet } from './MedicineFormSheet.tsx';
import { EquipmentFormSheet, FeedFormSheet } from './FeedEquipFormSheets.tsx';
import { FeedNutritionSheet } from './FeedNutritionSheet.tsx';
import { MilkAdjustSheet } from './MilkAdjustSheet.tsx';
import { MilkFormSheet } from './MilkFormSheet.tsx';
import { medicineErrorMessage } from './medicine-write-model.ts';
import type { AdjustCategory, AdjustStockTarget } from './feed-equip-write-model.ts';
import { BatchFormSheet, TankFormSheet } from './SemenFormSheets.tsx';
import { toTankPickOptions } from './semen-write-model.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import type { TranslateFn } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { EquipmentCard, FeedCard, MedicineCard, MilkTankCard, SemenBatchCard } from './InventoryCards.tsx';
import { SemenTankCard } from './SemenTankTree.tsx';
import { batchesOutsideTanks } from './semen-tree-model.ts';
import { MilkStatsPanel, SectionHeading, computeMilkTotals } from './InventoryVisuals.tsx';
import { buildStorageMap, type TankStorageMap } from './semen-storage.ts';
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
import { EMPTY_FILTERS, activeFilterCount, type InventoryFilters } from './inventory-query.ts';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { useInventoryScreen } from './useInventoryScreen.ts';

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
  ];
  // A zero-stock item has no lot: no lot cost and no received date, only the reference price below.
  if (row.batches.length > 0) {
    lines.push({ label: t('inventory.field.costPerUnit'), value: format.moneySafe(row.effectiveCostPerUnit ?? row.costPerUnit) });
  }
  if (row.defaultCostPerUnit !== null) {
    lines.push({ label: t('inventory.feed.referencePrice'), value: format.moneySafe(row.defaultCostPerUnit) });
  }
  if (row.effectivePricePerKg !== null) {
    lines.push({ label: t('inventory.feed.pricePerKg'), value: format.moneySafe(row.effectivePricePerKg) });
  }
  if (row.nutrition) {
    const nutriText = (v: number | null) => (v === null ? '-' : format.number(v, { fractionDigits: 1 }));
    lines.push({
      label: t('inventory.nutri.title'),
      value: t('inventory.feed.nutritionSummary', {
        dm: nutriText(row.nutrition.dmPct),
        cp: nutriText(row.nutrition.cpPct),
        me: nutriText(row.nutrition.meMjPerKgDm),
      }),
    });
  }
  if (row.batches.length > 0 && row.purchaseDate) {
    lines.push({ label: t('inventory.field.received'), value: format.dateSafe(new Date(row.purchaseDate)) });
  }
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
  const subtitle = [
    t(FEED_CLASS_KEYS[row.feedClass] ?? FEED_CLASS_KEYS['OTHER']!),
    row.sourceConcentrationId ? t('inventory.feed.concentrateMix') : null,
    stock ? t(stock.labelKey) : null,
  ]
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
  if (row.targetTempC !== null) lines.push({ label: t('inventory.milk.form.targetTemp'), value: format.numberSafe(row.targetTempC) });
  if (row.agitationIntervalMin !== null) lines.push({ label: t('inventory.milk.form.agitationInterval'), value: format.numberSafe(row.agitationIntervalMin) });
  if (row.smartSensorId) lines.push({ label: t('inventory.milk.form.sensorId'), value: row.smartSensorId });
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
  // At large system font scale five equal segments leave ~70dp each and words split mid-word
  // ("Medi/cine", Bangla conjuncts). Past the shared stack threshold (layout-rules.ts) the segments wrap onto two rows (3 + 2), each
  // about a third of the width, so a label wraps by word at most, never inside one.
  const { fontScale } = useWindowDimensions();
  const stacked = shouldStack(fontScale);
  // C1 (owner feedback): five EQUAL-width segments in a plain row, no horizontal scroll — nothing
  // can clip at rest; long labels (Bangla, 200% font scale) WRAP inside their segment instead of
  // truncating (no numberOfLines, per the app's Bangla rule).
  return (
    <View
      testID="inventory-category-switcher"
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        flexWrap: stacked ? 'wrap' : 'nowrap',
        gap: stacked ? 3 : 0,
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
              // Events reference switcher metrics (EventsScreen.tsx:119-130): paddingVertical 6,
              // minHeight 36, label 13. paddingHorizontal is 2 (not sm) because five segments
              // share one row — the only deliberate deviation; height/typo match Events.
              // NOTE 48dp: the shipped Events reference itself uses 36dp segments; matching the
              // final-screen baseline wins over the generic 48 target here (recorded in claim).
              ...(stacked ? { flexGrow: 1, flexBasis: '30%' } : { flex: 1 }),
              minHeight: 36,
              paddingHorizontal: 2,
              paddingVertical: 6,
              borderRadius: tokens.radius.md - 2,
              backgroundColor: selected ? colors.card : 'transparent',
              borderWidth: selected ? 1 : 0,
              borderColor: selected ? colors.border : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              role="label"
              color={selected ? 'foreground' : 'mutedForeground'}
              style={{ fontWeight: selected ? '700' : '500', fontSize: 13, textAlign: 'center' }}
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
  const { client, permissions } = useAuth();
  const toast = useToast();

  const [category, setCategory] = useState<InventoryCategoryKey>(DEFAULT_CATEGORY);
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<InventoryFilters>(EMPTY_FILTERS);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [detail, setDetail] = useState<SheetContent | null>(null);
  // Write flows (T-20261207-galib-04): the medicine row the detail sheet was opened for (drives
  // the Edit/Adjust actions) + the two write sheets' targets.
  const [detailRow, setDetailRow] = useState<MedicineRow | null>(null);
  const [formTarget, setFormTarget] = useState<{ mode: 'create' | 'edit'; row?: MedicineRow } | null>(null);
  // Feed + equipment write + adjust wiring (T-20261207-galib-05 / T-20261208-galib-02): the API
  // exposes manual adjust-stock routes for all three categories now.
  const [adjustTarget, setAdjustTarget] = useState<{ category: AdjustCategory; row: AdjustStockTarget } | null>(null);
  const [detailFeed, setDetailFeed] = useState<FeedRow | null>(null);
  const [detailEquip, setDetailEquip] = useState<EquipmentRow | null>(null);
  const [nutritionTarget, setNutritionTarget] = useState<FeedRow | null>(null);
  const [feedFormTarget, setFeedFormTarget] = useState<{ mode: 'create' | 'edit'; row?: FeedRow } | null>(null);
  const [equipmentFormTarget, setEquipmentFormTarget] = useState<{ mode: 'create' | 'edit'; row?: EquipmentRow } | null>(null);
  // Semen write wiring (T-20261207-galib-06): tanks + batches add/edit, detail Edit actions.
  const [detailTank, setDetailTank] = useState<SemenTankRow | null>(null);
  const [detailBatch, setDetailBatch] = useState<SemenBatchRow | null>(null);
  const [tankFormTarget, setTankFormTarget] = useState<{ mode: 'create' | 'edit'; row?: SemenTankRow } | null>(null);
  const [batchFormTarget, setBatchFormTarget] = useState<{ mode: 'create' | 'edit'; row?: SemenBatchRow } | null>(null);
  // Milk write wiring (T-20261207-galib-07): add/edit + adjust-volume sheets, detail actions,
  // and the set-primary POST (inventory.update, no body — hidden on the row that is already primary).
  const [detailMilk, setDetailMilk] = useState<MilkTankRow | null>(null);
  const [milkFormTarget, setMilkFormTarget] = useState<{ mode: 'create' | 'edit'; row?: MilkTankRow } | null>(null);
  const [milkAdjustTarget, setMilkAdjustTarget] = useState<MilkTankRow | null>(null);
  const [primaryBusy, setPrimaryBusy] = useState(false);
  // Tank archive (T-20261208-galib-02): milk tanks + semen tanks are soft-deleted by
  // `DELETE /inventory/milk-tanks/:id` / `DELETE /inventory/semen/tanks/:id` and NEITHER has a
  // restore route — ConfirmSheet (destructive) because the action is effectively irreversible.
  const [archiveTarget, setArchiveTarget] = useState<
    { kind: 'milk' | 'semenTank'; row: MilkTankRow | SemenTankRow } | null
  >(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const canCreate = can(permissions, 'inventory.create');
  const canUpdate = can(permissions, 'inventory.update');
  const canDelete = can(permissions, 'inventory.delete');
  // Detail-sheet action gating (T-20261208-galib-03): Edit/Adjust need `inventory.update`, Archive
  // needs `inventory.delete`. Archive used to sit INSIDE the canUpdate block, so a role with
  // delete-but-not-update lost it; the block now opens for either permission, each action gated
  // individually.
  const hasDetailRow = detailRow !== null || detailFeed !== null || detailEquip !== null || detailTank !== null || detailBatch !== null || detailMilk !== null;
  const showEditRow = canUpdate && hasDetailRow;
  const showArchive = canDelete && (detailMilk !== null || detailTank !== null);

  const data = useInventoryScreen(category, search, filters);
  const cfg = INVENTORY_CATEGORIES.find((c) => c.key === category) ?? INVENTORY_CATEGORIES[0]!;
  const filterCount = activeFilterCount(category, filters);

  // Semen tank tree (T-20261216-claude-02): one placement grid per tank, built over the LOADED
  // batches and rebuilt only when either list changes. A view of loaded batches only (cursor
  // pagination) — the tank card says so while the cursor has more.
  const storageMaps = useMemo(() => {
    const maps = new Map<string, TankStorageMap>();
    for (const row of data.semenTanks) maps.set(row.id, buildStorageMap(row, data.semenBatches));
    return maps;
  }, [data.semenTanks, data.semenBatches]);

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

  const openDetailSheet = (
    content: SheetContent,
    sel: { medicine?: MedicineRow; feed?: FeedRow; equipment?: EquipmentRow; tank?: SemenTankRow; batch?: SemenBatchRow; milk?: MilkTankRow },
  ) => {
    setDetail(content);
    setDetailRow(sel.medicine ?? null);
    setDetailFeed(sel.feed ?? null);
    setDetailEquip(sel.equipment ?? null);
    setDetailTank(sel.tank ?? null);
    setDetailBatch(sel.batch ?? null);
    setDetailMilk(sel.milk ?? null);
  };

  const closeDetailSheet = useCallback(() => {
    setDetail(null);
    setDetailRow(null);
    setDetailFeed(null);
    setDetailEquip(null);
    setDetailTank(null);
    setDetailBatch(null);
    setDetailMilk(null);
  }, []);

  // Set primary (milk detail sheet): POST, no body; toast + reload on success, server copy on
  // failure. The button is hidden when the row is already primary. `primaryBusyRef` is a
  // SYNCHRONOUS double-tap guard (state only lands on the next render — two fast presses must
  // not fire two POSTs), `primaryBusy` drives the spinner.
  const primaryBusyRef = useRef(false);
  const onSetPrimary = async () => {
    const row = detailMilk;
    if (!row || primaryBusyRef.current) return;
    primaryBusyRef.current = true;
    setPrimaryBusy(true);
    try {
      await client.post(`/inventory/milk-tanks/${row.id}/set-primary`);
      setDetail(null);
      setDetailRow(null);
      setDetailFeed(null);
      setDetailEquip(null);
      setDetailTank(null);
      setDetailBatch(null);
      setDetailMilk(null);
      toast.show({ message: t('inventory.milk.primary.saved'), tone: 'success', bottomOffset: 90 });
      data.reload();
    } catch (error) {
      toast.show({
        message: medicineErrorMessage(error, { conflict: t('inventory.milk.form.conflict'), fallback: t('inventory.milk.primary.failed') }),
        tone: 'error',
        bottomOffset: 90,
      });
    } finally {
      primaryBusyRef.current = false;
      setPrimaryBusy(false);
    }
  };

  // Archive a tank (milk or semen): DELETE, soft-delete with NO restore route — toast + reload
  // on success, server copy on failure. `archiveBusyRef` is the same synchronous double-tap
  // guard the set-primary flow uses.
  const archiveBusyRef = useRef(false);
  const onArchiveConfirm = async () => {
    const target = archiveTarget;
    if (!target || archiveBusyRef.current) return;
    archiveBusyRef.current = true;
    setArchiveBusy(true);
    try {
      await client.delete(
        target.kind === 'milk' ? `/inventory/milk-tanks/${target.row.id}` : `/inventory/semen/tanks/${target.row.id}`,
      );
      setArchiveTarget(null);
      closeDetailSheet();
      toast.show({ message: t('inventory.archive.saved'), tone: 'success', bottomOffset: 90 });
      data.reload();
    } catch (error) {
      toast.show({
        message: medicineErrorMessage(error, { conflict: t('inventory.archive.conflict'), fallback: t('inventory.archive.failed') }),
        tone: 'error',
        bottomOffset: 90,
      });
    } finally {
      archiveBusyRef.current = false;
      setArchiveBusy(false);
    }
  };

  const onCategory = useCallback((key: InventoryCategoryKey) => {
    // B2 (review): the search box is per-category UI — switching categories must fully reset the
    // term, or a hidden leftover leaks into the next list's query (and Milk's whitelist DTO 400s
    // on `search`). Clear both the input and the debounced value.
    setCategory(key);
    setLocalSearch('');
    setSearch('');
    setDetail(null);
    setDetailRow(null);
    setDetailFeed(null);
    setDetailEquip(null);
    setDetailTank(null);
    setDetailBatch(null);
    setDetailMilk(null);
    setArchiveTarget(null);
  }, []);

  const hasQuery = search.trim() !== '' || filterCount > 0;

  const tankNameById = new Map<string, string>();
  for (const tank of data.semenTanks) tankNameById.set(tank.id, tank.name);

  // Sticky search/filter block — CattleList parity (T-20261207-galib-03). Metrics copied EXACTLY
  // from CattleList.tsx renderStickyControls: container gap sm / paddingHorizontal md /
  // paddingTop xs / paddingBottom sm / bg card (:263-272); search field :309-367; filter button
  // :369-413; fog vignette :644-665. Rendered as the `controls` section header with
  // stickySectionHeadersEnabled, mirroring the Animal page (switcher = non-sticky top block like
  // the KPI bar). Shared-component extraction with cattle is a later cleanup (claim note).
  const renderStickyControls = (extra?: ReactNode) => (
    <View
      testID="inventory-sticky-controls"
      style={{
        gap: tokens.spacing.sm,
        paddingHorizontal: tokens.spacing.md,
        paddingTop: tokens.spacing.xs,
        paddingBottom: tokens.spacing.sm,
        backgroundColor: colors.card,
        zIndex: 10,
      }}
    >
      {/* Title + Add row per writable category (T-20261207-galib-05: medicine, feed, equipment),
          only with inventory.create — Animal page's Add Animal feel. */}
      {canCreate && (category === 'medicine' || category === 'feed' || category === 'equipment') ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            columnGap: tokens.spacing.sm,
            rowGap: tokens.spacing.xs,
          }}
        >
          <Text
            role="title"
            weight="semibold"
            color="foreground"
            style={{ flexShrink: 0, maxWidth: '100%' }}
            testID={`inventory-count-${category}`}
          >
            {t('inventory.count', {
              count: format.numberSafe(
                category === 'medicine'
                  ? data.medicine.length
                  : category === 'feed'
                    ? data.feed.length
                    : data.equipment.length,
              ),
            })}
          </Text>
          <View style={{ maxWidth: '100%' }}>
          <Button
            label={t(
              category === 'medicine'
                ? 'inventory.form.addTitle'
                : category === 'feed'
                  ? 'inventory.form.addFeedTitle'
                  : 'inventory.form.addEquipmentTitle',
            )}
            leadingIcon="plus"
            variant="primary"
            size="md"
            fullWidth={false}
            onPress={() => {
              if (category === 'medicine') setFormTarget({ mode: 'create' });
              else if (category === 'feed') setFeedFormTarget({ mode: 'create' });
              else setEquipmentFormTarget({ mode: 'create' });
            }}
            testID={
              category === 'medicine'
                ? 'inventory-add-medicine'
                : category === 'feed'
                  ? 'inventory-add-feed'
                  : 'inventory-add-equipment'
            }
          />
          </View>
        </View>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.spacing.xs + 2,
          justifyContent: cfg.searchable ? 'flex-start' : 'flex-end',
        }}
      >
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
              borderColor: colors.border,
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
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: tokens.touchTarget.min,
              minHeight: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              paddingHorizontal: tokens.spacing.xs + 2,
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
        {/* Milk tab has no search field (its list DTO rejects one) — the gated Add-tank button
            sits right of the filter button in this row (T-20261207-galib-07). */}
        {cfg.key === 'milk' && canCreate ? (
          <Button
            label={t('inventory.milk.form.addTitle')}
            leadingIcon="plus"
            variant="secondary"
            size="md"
            fullWidth={false}
            onPress={() => setMilkFormTarget({ mode: 'create' })}
            testID="inventory-milk-add-tank"
          />
        ) : null}
        {/* Semen empty-tanks control (owner bug 2026-12-08): the Add-tank action lived on the
            TANKS heading, which only renders when tanks exist — with 0 tanks (with or without
            batches) there was no Add-tank anywhere. The controls row takes it while the tanks
            list is empty (same TankFormSheet `mode: 'create'` the heading uses); when tanks
            exist the heading Add stays and this row button is NOT duplicated. */}
        {cfg.key === 'semen' && canCreate && data.semenTanks.length === 0 ? (
          <Button
            label={t('inventory.semen.form.addTankTitle')}
            leadingIcon="plus"
            variant="secondary"
            size="md"
            fullWidth={false}
            onPress={() => setTankFormTarget({ mode: 'create' })}
            testID="inventory-add-tank"
          />
        ) : null}
      </View>
      {extra ?? null}
      {/* Soft foggy vignette under the sticky block (ADR-007 compliant: zero drop shadows) —
          same SVG gradient as CattleList.tsx:644-665, canvas colour. */}
      <View
        pointerEvents="none"
        testID="inventory-sticky-fog"
        style={{
          position: 'absolute',
          bottom: -16,
          left: 0,
          right: 0,
          height: 16,
          zIndex: 10,
        }}
      >
        <Svg width="100%" height={16}>
          <Defs>
            <LinearGradient id="inventoryStickyFog" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={16} fill="url(#inventoryStickyFog)" />
        </Svg>
      </View>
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
      // Empty tab (owner bug 2026-12-08): the controls rendered only as the SectionList header,
      // so search/filter/Add vanished with the data. They now render in-flow ABOVE the empty
      // state (the sticky behaviour only matters when there is content to scroll). Add tank
      // rides the controls row itself (tanks list empty); Add batch keeps its own spot in the
      // controls' `extra` slot so it stays reachable without two competing Add-tank buttons.
      body = (
        <View style={{ flex: 1 }}>
          {renderStickyControls(
            canCreate ? (
              <Button
                label={t('inventory.semen.form.addBatchTitle')}
                leadingIcon="plus"
                variant="primary"
                size="md"
                fullWidth={false}
                onPress={() => setBatchFormTarget({ mode: 'create' })}
                testID="inventory-add-batch"
              />
            ) : null,
          )}
          {emptyBody}
        </View>
      );
    } else {
      // Sticky pattern (CattleList parity): `controls` section header pins while scrolling;
      // section headings are in-flow items so exactly ONE header (the controls) is ever stuck,
      // like the Animal page (multiple sticky headers overlap on Android otherwise).
      type SemenEntry =
        | { kind: 'heading'; which: 'tanks' | 'unassigned' }
        | { kind: 'tank'; row: SemenTankRow }
        | { kind: 'batch'; row: SemenBatchRow };
      const entries: SemenEntry[] = [];
      if (data.semenTanks.length > 0) {
        entries.push({ kind: 'heading', which: 'tanks' });
        for (const row of data.semenTanks) entries.push({ kind: 'tank', row });
      }
      // Batches with no tank (or a tank that is not in the list) are the ONLY ones listed on their
      // own; every other batch is inside its tank's tree above.
      const unassigned = batchesOutsideTanks(data.semenBatches, data.semenTanks);
      if (unassigned.length > 0) {
        entries.push({ kind: 'heading', which: 'unassigned' });
        for (const row of unassigned) entries.push({ kind: 'batch', row });
      }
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
      body = (
        <SectionList<SemenEntry, { key: string; data: SemenEntry[] }>
          testID="inventory-semen-list"
          sections={[{ key: 'items', data: entries }]}
          renderSectionHeader={() =>
            renderStickyControls(
              <>
                {canCreate ? (
                  <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, alignItems: 'flex-start' }}>
                    <Button
                      label={t('inventory.semen.form.addBatchTitle')}
                      leadingIcon="plus"
                      variant="secondary"
                      size="md"
                      fullWidth={false}
                      onPress={() => setBatchFormTarget({ mode: 'create' })}
                      testID="inventory-add-batch"
                    />
                  </View>
                ) : null}
                {tanksEmptyHint}
              </>,
            )
          }
          renderItem={({ item }: { item: SemenEntry }) => {
            if (item.kind === 'heading') {
              return (
                <View
                  style={{
                    paddingHorizontal: tokens.spacing.md,
                    marginTop: item.which === 'tanks' ? tokens.spacing.sm : tokens.spacing.xs,
                  }}
                >
                  <SectionHeading
                    testID={`inventory-semen-heading-${item.which}`}
                    title={item.which === 'tanks' ? t('inventory.semen.tanksTitle') : t('inventory.semen.tree.unassignedTitle')}
                    countText={format.numberSafe(item.which === 'tanks' ? data.semenTanks.length : unassigned.length)}
                    icon={
                      item.which === 'tanks' ? (
                        <TankIcon size={16} color={colors.primaryText} />
                      ) : (
                        <PillIcon size={16} color={colors.primaryText} />
                      )
                    }
                    action={
                      canCreate && item.which === 'tanks' ? (
                        <Button
                          label={t('inventory.semen.form.addTankTitle')}
                          leadingIcon="plus"
                          variant="secondary"
                          size="md"
                          fullWidth={false}
                          onPress={() => setTankFormTarget({ mode: 'create' })}
                          testID="inventory-add-tanks"
                        />
                      ) : undefined
                    }
                  />
                </View>
              );
            }
            if (item.kind === 'tank') {
              return (
                <View style={{ paddingHorizontal: tokens.spacing.md }}>
                  <SemenTankCard
                    row={item.row}
                    map={storageMaps.get(item.row.id) ?? buildStorageMap(item.row, data.semenBatches)}
                    hasMoreBatches={data.hasMore}
                    onOpenTank={(tank) => openDetailSheet(buildSemenTankDetail(tank, t, format), { tank })}
                    onOpenBatch={(batchId) => {
                      const batch = data.semenBatches.find((b) => b.id === batchId);
                      if (batch) {
                        openDetailSheet(
                          buildSemenBatchDetail(batch, batch.tankId ? tankNameById.get(batch.tankId) ?? null : null, t, format),
                          { batch },
                        );
                      }
                    }}
                  />
                </View>
              );
            }
            return (
              <View style={{ paddingHorizontal: tokens.spacing.md }}>
                <SemenBatchCard
                  row={item.row}
                  tankName={item.row.tankId ? tankNameById.get(item.row.tankId) ?? null : null}
                  onOpen={(batch) =>
                    openDetailSheet(
                      buildSemenBatchDetail(batch, batch.tankId ? tankNameById.get(batch.tankId) ?? null : null, t, format),
                      { batch },
                    )
                  }
                />
              </View>
            );
          }}
          keyExtractor={(item: SemenEntry) => (item.kind === 'heading' ? `h-${item.which}` : item.row.id)}
          contentContainerStyle={{ paddingBottom: tokens.spacing.md, backgroundColor: colors.card }}
          ItemSeparatorComponent={() => <View style={{ height: tokens.spacing.sm }} />}
          stickySectionHeadersEnabled
          refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
          ListFooterComponent={
            <>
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
      // Empty tab (owner bug 2026-12-08): same in-flow controls fix as the other empty
      // branches — the filter button must not vanish with the data. The controls row already
      // carries the gated Add-tank button (`cfg.key === 'milk' && canCreate`), so the old
      // standalone Add-tank block above the empty state is gone (no duplicate).
      body = (
        <View style={{ flex: 1 }}>
          {renderStickyControls()}
          {emptyBody}
        </View>
      );
    } else {
      type MilkEntry = { kind: 'stats' } | { kind: 'tank'; row: MilkTankRow };
      const milkData: MilkEntry[] = [
        { kind: 'stats' },
        ...data.milkTanks.map((row): MilkEntry => ({ kind: 'tank', row })),
      ];
      body = (
        <SectionList<MilkEntry, { key: string; data: MilkEntry[] }>
          testID="inventory-list-milk"
          sections={[{ key: 'items', data: milkData }]}
          renderSectionHeader={() => renderStickyControls()}
          renderItem={({ item }: { item: MilkEntry }) =>
            item.kind === 'stats' ? (
              <View style={{ paddingHorizontal: tokens.spacing.md }}>
                <MilkStatsPanel totals={computeMilkTotals(data.milkTanks)} />
              </View>
            ) : (
              <View style={{ paddingHorizontal: tokens.spacing.md }}>
                <MilkTankCard
                  row={item.row}
                  onOpen={(m) => openDetailSheet(buildMilkTankDetail(m, t, format), { milk: m })}
                />
              </View>
            )
          }
          keyExtractor={(item: MilkEntry) => (item.kind === 'stats' ? 'stats' : `tank-${item.row.id}`)}
          contentContainerStyle={{ paddingBottom: tokens.spacing.md, backgroundColor: colors.card }}
          ItemSeparatorComponent={({ leadingItem }: { leadingItem?: MilkEntry }) =>
            leadingItem?.kind === 'stats' ? null : <View style={{ height: tokens.spacing.sm }} />
          }
          stickySectionHeadersEnabled
          refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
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
      // Empty tab (owner bug 2026-12-08): the controls lived only on the SectionList header,
      // so with 0 rows the EmptyState rendered alone — no search, filter or Add. They render
      // in-flow above the empty state instead (sticky only matters with content to scroll).
      body = (
        <View style={{ flex: 1 }}>
          {renderStickyControls()}
          {emptyBody}
        </View>
      );
    } else {
      body = (
        <SectionList<MedicineRow | FeedRow | EquipmentRow, { key: string; data: (MedicineRow | FeedRow | EquipmentRow)[] }>
          testID={`inventory-list-${category}`}
          sections={[{ key: 'items', data: rows }]}
          renderSectionHeader={() => renderStickyControls()}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingBottom: tokens.spacing.md, backgroundColor: colors.card }}
          ItemSeparatorComponent={() => <View style={{ height: tokens.spacing.sm }} />}
          stickySectionHeadersEnabled
          refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
          ListFooterComponent={loadMoreFooter}
          renderItem={({ item }) => {
            if (category === 'medicine') {
              const row = item as MedicineRow;
              return (
                <View style={{ paddingHorizontal: tokens.spacing.md }}>
                  <MedicineCard
                    row={row}
                    onOpen={(m) => openDetailSheet(buildMedicineDetail(m, t, format), { medicine: m })}
                  />
                </View>
              );
            }
            if (category === 'feed') {
              const row = item as FeedRow;
              return (
                <View style={{ paddingHorizontal: tokens.spacing.md }}>
                  <FeedCard row={row} onOpen={(f) => openDetailSheet(buildFeedDetail(f, t, format), { feed: f })} />
                </View>
              );
            }
            const row = item as EquipmentRow;
            return (
              <View style={{ paddingHorizontal: tokens.spacing.md }}>
                <EquipmentCard row={row} onOpen={(e) => openDetailSheet(buildEquipmentDetail(e, t, format), { equipment: e })} />
              </View>
            );
          }}
        />
      );
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-inventory">
      <CategorySwitcher active={category} onSelect={onCategory} />
      {body}
      <InventoryFilterSheet
        visible={filterSheetOpen}
        category={category}
        filters={filters}
        onChange={setFilters}
        onClose={() => setFilterSheetOpen(false)}
      />
      <InventoryDetailSheet
        content={detail}
        onClose={closeDetailSheet}
        actions={
          // Owner rule (T-20261208-galib-03): in an action ROW every button shares the row equally
          // and it fills the full width — 2 buttons → 50/50, 1 button → 100%. `Button` has no
          // `style` prop, so each row button gets its own flex-1 wrapper View. The
          // single buttons below (set-primary / archive) live on the outer column, where the
          // default `alignItems: 'stretch'` already gives them 100% width (same as Close).
          showEditRow || showArchive ? (
            <View style={{ gap: tokens.spacing.sm }}>
              {showEditRow ? (
                <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      label={t('inventory.action.edit')}
                      variant="secondary"
                      size="md"
                      onPress={() => {
                        if (detailRow) {
                          const row = detailRow;
                          setFormTarget({ mode: 'edit', row });
                        } else if (detailFeed) {
                          const row = detailFeed;
                          setFeedFormTarget({ mode: 'edit', row });
                        } else if (detailEquip) {
                          const row = detailEquip;
                          setEquipmentFormTarget({ mode: 'edit', row });
                        } else if (detailTank) {
                          const row = detailTank;
                          setTankFormTarget({ mode: 'edit', row });
                        } else if (detailBatch) {
                          const row = detailBatch;
                          setBatchFormTarget({ mode: 'edit', row });
                        } else if (detailMilk) {
                          const row = detailMilk;
                          setMilkFormTarget({ mode: 'edit', row });
                        }
                        closeDetailSheet();
                      }}
                      testID="inventory-detail-edit"
                    />
                  </View>
                  {/* Adjust exists for ALL THREE stock categories (medicine since galib-04; feed +
                      equipment since the API routes landed, galib-02) plus MILK (volume). */}
                  {detailRow || detailFeed || detailEquip || detailMilk ? (
                    <View style={{ flex: 1 }}>
                      <Button
                        label={t(detailMilk ? 'inventory.milk.adjust.action' : 'inventory.action.adjust')}
                        variant="primary"
                        size="md"
                        onPress={() => {
                          if (detailMilk) {
                            const row = detailMilk;
                            setMilkAdjustTarget(row);
                          } else if (detailRow) {
                            const row = detailRow;
                            setAdjustTarget({ category: 'medicine', row });
                          } else if (detailFeed) {
                            const row = detailFeed;
                            setAdjustTarget({ category: 'feed', row });
                          } else if (detailEquip) {
                            const row = detailEquip;
                            setAdjustTarget({ category: 'equipment', row });
                          }
                          closeDetailSheet();
                        }}
                        testID="inventory-detail-adjust"
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}
              {canUpdate && detailFeed ? (
                <Button
                  label={t('inventory.action.editNutrition')}
                  variant="secondary"
                  size="md"
                  onPress={() => {
                    const row = detailFeed;
                    setNutritionTarget(row);
                    closeDetailSheet();
                  }}
                  testID="inventory-detail-nutrition"
                />
              ) : null}
              {canUpdate && detailMilk && !detailMilk.isPrimary ? (
                <Button
                  label={t('inventory.milk.primary.action')}
                  variant="secondary"
                  size="md"
                  loading={primaryBusy}
                  onPress={() => void onSetPrimary()}
                  testID="inventory-detail-set-primary"
                />
              ) : null}
              {/* Archive — tanks only (milk + semen), gated on inventory.delete alone (it no
                  longer depends on inventory.update, see the flags above). Both are soft-deletes
                  with NO restore route, so it confirms via ConfirmSheet. */}
              {showArchive ? (
                <Button
                  label={t('inventory.action.archive')}
                  variant="destructive"
                  size="md"
                  onPress={() => {
                    if (detailMilk) {
                      const row = detailMilk;
                      setArchiveTarget({ kind: 'milk', row });
                    } else if (detailTank) {
                      const row = detailTank;
                      setArchiveTarget({ kind: 'semenTank', row });
                    }
                  }}
                  testID="inventory-detail-archive"
                />
              ) : null}
            </View>
          ) : undefined
        }
      />
      <MedicineFormSheet
        visible={formTarget !== null}
        mode={formTarget?.mode ?? 'create'}
        initial={formTarget?.row ?? null}
        onClose={() => setFormTarget(null)}
        onSuccess={(message) => {
          setFormTarget(null);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
      <AdjustStockSheet
        visible={adjustTarget !== null}
        category={adjustTarget?.category ?? 'medicine'}
        row={adjustTarget?.row ?? null}
        onClose={() => setAdjustTarget(null)}
        onSuccess={(message) => {
          setAdjustTarget(null);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
      <ConfirmSheet
        visible={archiveTarget !== null}
        title={t('inventory.archive.title', { name: archiveTarget?.row.name ?? '' })}
        message={t('inventory.archive.message')}
        confirmLabel={t('inventory.action.archive')}
        tone="destructive"
        loading={archiveBusy}
        onConfirm={() => void onArchiveConfirm()}
        onCancel={() => (archiveBusy ? undefined : setArchiveTarget(null))}
      />
      <FeedFormSheet
        visible={feedFormTarget !== null}
        mode={feedFormTarget?.mode ?? 'create'}
        initial={feedFormTarget?.row ?? null}
        onClose={() => setFeedFormTarget(null)}
        onSuccess={(message) => {
          setFeedFormTarget(null);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
      <FeedNutritionSheet
        visible={nutritionTarget !== null}
        row={nutritionTarget}
        onClose={() => setNutritionTarget(null)}
        onSuccess={(message) => {
          setNutritionTarget(null);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
      <EquipmentFormSheet
        visible={equipmentFormTarget !== null}
        mode={equipmentFormTarget?.mode ?? 'create'}
        initial={equipmentFormTarget?.row ?? null}
        onClose={() => setEquipmentFormTarget(null)}
        onSuccess={(message) => {
          setEquipmentFormTarget(null);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
      <TankFormSheet
        visible={tankFormTarget !== null}
        mode={tankFormTarget?.mode ?? 'create'}
        initial={tankFormTarget?.row ?? null}
        onClose={() => setTankFormTarget(null)}
        onSuccess={(message) => {
          setTankFormTarget(null);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
      <BatchFormSheet
        visible={batchFormTarget !== null}
        mode={batchFormTarget?.mode ?? 'create'}
        initial={batchFormTarget?.row ?? null}
        tanks={toTankPickOptions(data.semenTanks)}
        onClose={() => setBatchFormTarget(null)}
        onSuccess={(message) => {
          setBatchFormTarget(null);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
      <MilkFormSheet
        visible={milkFormTarget !== null}
        mode={milkFormTarget?.mode ?? 'create'}
        initial={milkFormTarget?.row ?? null}
        onClose={() => setMilkFormTarget(null)}
        onSuccess={(message) => {
          setMilkFormTarget(null);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
      <MilkAdjustSheet
        visible={milkAdjustTarget !== null}
        row={milkAdjustTarget}
        onClose={() => setMilkAdjustTarget(null)}
        onSuccess={(message) => {
          setMilkAdjustTarget(null);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
    </View>
  );
}

