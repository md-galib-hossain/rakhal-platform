/**
 * Read-only inventory cards (T-20261206-galib-05; restructured in T-20261206-galib-06;
 * medicine/feed/equipment card anatomy redesigned in T-20261208-galib-04 to the owner's sample).
 *
 * Stock-card anatomy (the three categories, one family with the shipped milk/semen cards):
 * tinted icon tile LEFT (id-hash `iconTint`, type-appropriate glyph) · name (wraps — Bangla rule)
 * · chips row under the name (type/category and whatever real fields the row has) · bottom meta
 * row with the stock AMOUNT (colour from `stockNumberColor`, paired with the badge word) plus the
 * category's one key secondary fact (medicine: expiry date, feed: supplier, equipment: type) ·
 * stock BADGE top-right (glyph + word — colour never alone: check/exclamation/close per value) ·
 * chevron affordance right, whole card tappable. The Received date left the medicine LIST card
 * (owner 2026-12-08); it stays in the detail sheet, as do cost and the remaining fields.
 *
 * ADR-007: every card is a `card` container ON the `background` page — fill difference + 1px
 * border, never a shadow.
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { MilkIcon } from '../assets/icons/MilkIcon.tsx';
import { FeedIcon } from '../assets/icons/FeedIcon.tsx';
import { InventoryIcon } from '../assets/icons/InventoryIcon.tsx';
import { PillIcon } from '../assets/icons/PillIcon.tsx';
import { TankIcon } from '../assets/icons/TankIcon.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat, type Formatters } from '../i18n/useFormat.ts';
import { SAFE_PLACEHOLDER } from '../i18n/formatters.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing, type AnyColorName } from '../theme/tokens.ts';
import {
  EQUIPMENT_TYPE_KEYS,
  FEED_CLASS_KEYS,
  FEED_SUBTYPE_KEYS,
  MEDICINE_CATEGORY_KEYS,
  MEDICINE_TYPE_KEYS,
  expiryBadge,
  iconTint,
  semenTankNeedsRefill,
  stockBadge,
  stockNumberColor,
  type EquipmentRow,
  type FeedRow,
  type MedicineRow,
  type MilkTankRow,
  type SemenBatchRow,
  type SemenTankRow,
} from './inventory-model.ts';
import {
  CornerBadge,
  ColdMark,
  KVRow,
  MilkCanFill,
  SemenDewarVisual,
  StatStrip,
  StatTile,
  StockBadge,
  StrawMark,
} from './InventoryVisuals.tsx';
import { PlacementChip, StorageMapRow } from './SemenStorageMap.tsx';
import { ln2Pct, strawOccupancyPct, type TankStorageMap } from './semen-storage.ts';

/* ------------------------------------------------------------------ shared pieces */

export type TintIconKind = 'pill' | 'feed' | 'crate' | 'milk' | 'tank';

const TINT_ICON: Record<TintIconKind, (props: { size?: number; color?: string }) => ReactNode> = {
  pill: (p) => <PillIcon {...p} />,
  feed: (p) => <FeedIcon {...p} />,
  crate: (p) => <InventoryIcon {...p} />,
  milk: (p) => <MilkIcon {...p} />,
  tank: (p) => <TankIcon {...p} />,
};

interface TintBlockProps {
  id: string;
  kind: TintIconKind;
  size?: number;
}

function TintBlock({ id, kind, size = 44 }: TintBlockProps) {
  const { colors } = useTheme();
  const tint = iconTint(id);
  const Icon = TINT_ICON[kind];
  return (
    <View
      testID="inventory-tint"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors[tint.fg],
        backgroundColor: colors[tint.fill],
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon size={22} color={colors[tint.fg]} />
    </View>
  );
}

/** Static (non-interactive) chip label — the card's category/type/batch/location markers.
 * No numberOfLines: long codes or Bangla location names WRAP (app rule: never truncate). */
function MetaChip({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.muted,
        paddingHorizontal: spacing.sm,
        paddingVertical: 2,
        maxWidth: '100%',
      }}
    >
      <Text role="caption" color="foreground" style={{ textAlign: 'center' }}>
        {label}
      </Text>
    </View>
  );
}

/** Speech-safe stock text (O4): no trailing separator when the unit symbol is empty. */
function stockSpeech(value: number, unit: string, fmt: Formatters): string {
  return [fmt.numberSafe(value), unit].filter((part) => part !== '').join(' ');
}

interface CardShellProps {
  onPress: () => void;
  testID: string;
  accessibilityLabel: string;
  children: ReactNode;
}

function CardShell({ onPress, testID, accessibilityLabel, children }: CardShellProps) {
  const { colors, tokens } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      pressedStyle="overlay"
      onPress={onPress}
      testID={testID}
      style={{
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: tokens.radius.lg,
        padding: tokens.spacing.md,
        gap: tokens.spacing.sm,
        minHeight: tokens.touchTarget.primary,
      }}
    >
      {children}
    </PressableSurface>
  );
}

/* ------------------------------------------------------------------ stock item cards */

export interface CardProps<T> {
  row: T;
  onOpen: (row: T) => void;
  testID?: string;
}

/** Header row shared by the three stock categories: tint + name + chip line + top-right badge. */
function ItemHeader({
  id,
  kind,
  name,
  chips,
  right,
}: {
  id: string;
  kind: TintIconKind;
  name: string;
  chips: ReactNode;
  right?: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: tokens.spacing.md, alignItems: 'flex-start' }}>
      <TintBlock id={id} kind={kind} />
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <Text role="title" weight="semibold" color="foreground">
          {name}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs, paddingTop: 2 }}>{chips}</View>
      </View>
      {right ?? null}
    </View>
  );
}

/**
 * Bottom meta row of a stock card (owner sample, T-20261208-galib-04): stock AMOUNT left,
 * `stockNumberColor`-paired but always next to a unit and the header badge word (colour never
 * alone), the one key secondary fact as a muted note, and the chevron affordance right.
 * The hairline above mirrors the shipped KVRow separator — no shadow, no nested card (ADR-007).
 */
function CardMetaRow({
  testID,
  amount,
  amountColor,
  note,
}: {
  testID: string;
  amount: string;
  amountColor: AnyColorName;
  note: string | null;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: tokens.spacing.sm,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        paddingTop: tokens.spacing.sm,
      }}
    >
      <View
        testID={testID}
        style={{ flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: tokens.spacing.sm }}
      >
        <Text role="title" weight="semibold" color={amountColor}>
          {amount}
        </Text>
        {note ? (
          <Text role="label" color="mutedForeground">
            {note}
          </Text>
        ) : null}
      </View>
      {/* Decorative affordance; the card is the single a11y element (CardShell label). */}
      <Glyph name="chevronRight" size={16} color="mutedForeground" />
    </View>
  );
}

export function MedicineCard({ row, onOpen, testID }: CardProps<MedicineRow>) {
  const { t } = useLocale();
  const format = useFormat();
  const typeLabel = t(MEDICINE_TYPE_KEYS[row.type] ?? MEDICINE_TYPE_KEYS['OTHER']!);
  const categoryLabel = t(MEDICINE_CATEGORY_KEYS[row.category] ?? MEDICINE_CATEGORY_KEYS['OTHER']!);
  const expiry = expiryBadge(row.expiryStatus);
  const stock = stockBadge(row.stockStatus);
  const amount = stockSpeech(row.currentStock, row.unitSymbol, format);
  // Received date intentionally NOT on the list card (owner 2026-12-08) — it stays in the
  // detail sheet (buildMedicineDetail), like cost and the withdrawal fields.
  return (
    <CardShell
      testID={testID ?? `inventory-medicine-${row.id}`}
      accessibilityLabel={stock ? `${row.name}, ${amount}, ${t(stock.labelKey)}` : `${row.name}, ${amount}`}
      onPress={() => onOpen(row)}
    >
      <ItemHeader
        id={row.id}
        kind="pill"
        name={row.name}
        chips={
          <>
            <MetaChip label={typeLabel} />
            <MetaChip label={categoryLabel} />
            {row.batchId ? <MetaChip label={row.batchId} /> : null}
            {expiry ? <MetaChip label={t(expiry.labelKey)} /> : null}
          </>
        }
        right={<StockBadge status={row.stockStatus} testID={`inventory-medicine-badge-${row.id}`} />}
      />
      <CardMetaRow
        testID={`inventory-medicine-stock-${row.id}`}
        amount={amount}
        amountColor={stockNumberColor(row.stockStatus)}
        note={row.expiryDate ? t('inventory.card.expiry', { date: format.dateSafe(new Date(row.expiryDate)) }) : null}
      />
    </CardShell>
  );
}

export function FeedCard({ row, onOpen, testID }: CardProps<FeedRow>) {
  const { t } = useLocale();
  const format = useFormat();
  const classLabel = t(FEED_CLASS_KEYS[row.feedClass] ?? FEED_CLASS_KEYS['OTHER']!);
  const subTypeLabel = row.feedSubType ? FEED_SUBTYPE_KEYS[row.feedSubType] : undefined;
  const stock = stockBadge(row.stockStatus);
  const amount = stockSpeech(row.currentStock, row.unitSymbol, format);
  return (
    <CardShell
      testID={testID ?? `inventory-feed-${row.id}`}
      accessibilityLabel={stock ? `${row.name}, ${amount}, ${t(stock.labelKey)}` : `${row.name}, ${amount}`}
      onPress={() => onOpen(row)}
    >
      <ItemHeader
        id={row.id}
        kind="feed"
        name={row.name}
        chips={
          <>
            <MetaChip label={classLabel} />
            {subTypeLabel ? <MetaChip label={t(subTypeLabel)} /> : null}
            {row.batches.length > 0 ? (
              <MetaChip label={t('inventory.feed.lots', { count: format.numberSafe(row.batches.length) })} />
            ) : null}
          </>
        }
        right={<StockBadge status={row.stockStatus} testID={`inventory-feed-badge-${row.id}`} />}
      />
      {/* Meta carries what feed actually has: the amount (above) + supplier when known.
          Lot-level detail (codes, per-lot cost, received) stays in the detail sheet. */}
      <CardMetaRow
        testID={`inventory-feed-stock-${row.id}`}
        amount={amount}
        amountColor={stockNumberColor(row.stockStatus)}
        note={row.supplier}
      />
    </CardShell>
  );
}

export function EquipmentCard({ row, onOpen, testID }: CardProps<EquipmentRow>) {
  const { t } = useLocale();
  const format = useFormat();
  const typeLabel = t(EQUIPMENT_TYPE_KEYS[row.type] ?? EQUIPMENT_TYPE_KEYS['OTHER']!);
  const stock = stockBadge(row.stockStatus);
  const amount = stockSpeech(row.currentStock, row.unitSymbol ?? t('inventory.equipment.pieces'), format);
  return (
    <CardShell
      testID={testID ?? `inventory-equipment-${row.id}`}
      accessibilityLabel={stock ? `${row.name}, ${amount}, ${t(stock.labelKey)}` : `${row.name}, ${amount}`}
      onPress={() => onOpen(row)}
    >
      <ItemHeader
        id={row.id}
        kind="crate"
        name={row.name}
        chips={row.assetId ? <MetaChip label={row.assetId} /> : null}
        right={<StockBadge status={row.stockStatus} testID={`inventory-equipment-badge-${row.id}`} />}
      />
      {/* Equipment: stock + type (owner), asset id as a chip when the row carries one. */}
      <CardMetaRow
        testID={`inventory-equipment-stock-${row.id}`}
        amount={amount}
        amountColor={stockNumberColor(row.stockStatus)}
        note={typeLabel}
      />
    </CardShell>
  );
}

/* ------------------------------------------------------------------ milk hero card */

export function MilkTankCard({ row, onOpen, testID }: CardProps<MilkTankRow>) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const sellable = row.tankType === 'SELLABLE';
  const litre = t('inventory.unit.litre');
  return (
    <View style={{ position: 'relative' }}>
      <CardShell
        testID={testID ?? `inventory-milk-${row.id}`}
        accessibilityLabel={
          row.isPrimary
            ? `${row.name}, ${format.numberSafe(row.currentVolumeL)} ${litre}, ${t('inventory.milk.primary')}`
            : `${row.name}, ${format.numberSafe(row.currentVolumeL)} ${litre}`
        }
        onPress={() => onOpen(row)}
      >
        <View style={{ flexDirection: 'row', gap: tokens.spacing.md }}>
          <View style={{ flex: 1, gap: 2, minWidth: 0, paddingRight: row.isPrimary ? 96 : 0 }}>
            <Text role="h2" weight="semibold" color="foreground">
              {row.name}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs, paddingTop: tokens.spacing.xs }}>
              <MetaChip label={t(sellable ? 'inventory.milkType.sellable' : 'inventory.milkType.withholding')} />
              {!row.isActive ? <MetaChip label={t('inventory.milk.inactive')} /> : null}
            </View>
            <Text role="h1" weight="semibold" color={sellable ? 'infoText' : 'warningText'} style={{ paddingTop: tokens.spacing.sm }}>
              {`${format.numberSafe(row.currentVolumeL)} ${litre}`}
            </Text>
            <Text role="caption" color="mutedForeground">
              {t('inventory.milk.capacity', { value: format.numberSafe(row.totalCapacityL) })}
            </Text>
            <Text role="caption" color="mutedForeground">
              {t('inventory.milk.fill', { pct: format.numberSafe(Math.round(row.fillPct)) })}
            </Text>
          </View>
          <MilkCanFill
            fillPct={row.fillPct}
            liquidColor={sellable ? colors.info : colors.warningEdge}
            testID={`inventory-milk-can-${row.id}`}
          />
        </View>
        {row.fatPct !== null || row.proteinPct !== null || row.snfPct !== null ? (
          <View style={{ flexDirection: 'row', gap: spacing.xs }}>
            <StatTile label={t('inventory.milk.fat')} value={row.fatPct !== null ? `${format.numberSafe(row.fatPct)}%` : SAFE_PLACEHOLDER} />
            <StatTile
              label={t('inventory.milk.protein')}
              value={row.proteinPct !== null ? `${format.numberSafe(row.proteinPct)}%` : SAFE_PLACEHOLDER}
            />
            <StatTile label={t('inventory.milk.snf')} value={row.snfPct !== null ? `${format.numberSafe(row.snfPct)}%` : SAFE_PLACEHOLDER} />
          </View>
        ) : null}
      </CardShell>
      {row.isPrimary ? <CornerBadge label={t('inventory.milk.primary')} testID={`inventory-milk-primary-${row.id}`} /> : null}
    </View>
  );
}

/* ------------------------------------------------------------------ semen cards */

/**
 * Tank hero card (T-20261208-galib-05: physical-storage redesign). The card is ONE container with
 * TWO tap targets — the body (detail sheet, the stable `inventory-semen-tank-*` id) and the
 * canister/goblet row below it (storage map). They are siblings, not nested pressables: a nested
 * button inside an `accessible` parent disappears from TalkBack on Android, and the map must be
 * reachable by keyboard and screen reader too.
 *
 * The body reads the physical model instead of key/value text: an LN2 dewar figure whose fill is
 * straw occupancy and whose shelf lines are the canisters (`SemenDewarVisual`), an LN2 sight bar,
 * and the temperature. Every figure the drawing states, the text states too (colour never alone).
 */
export function SemenTankCard({
  row,
  map,
  onOpen,
  onOpenMap,
  testID,
}: CardProps<SemenTankRow> & { map: TankStorageMap; onOpenMap: () => void }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const needsRefill = semenTankNeedsRefill(row);
  const occupancy = strawOccupancyPct(row.strawInStock, row.strawCapacity);
  const ln2 = ln2Pct(row.ln2LevelPct);
  const capacityText = `${format.numberSafe(row.strawInStock)} / ${format.numberSafe(row.strawCapacity)}`;
  return (
    <View style={{ gap: tokens.spacing.xs }}>
      <View
        style={{
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          borderTopLeftRadius: tokens.radius.lg,
          borderTopRightRadius: tokens.radius.lg,
          borderBottomLeftRadius: 0,
          borderBottomRightRadius: 0,
        }}
      >
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={`${row.name}, ${format.numberSafe(row.strawInStock)} / ${format.numberSafe(row.strawCapacity)}, ${t(needsRefill ? 'inventory.semen.needsRefill' : 'inventory.semen.stable')}`}
          pressedStyle="overlay"
          onPress={() => onOpen(row)}
          testID={testID ?? `inventory-semen-tank-${row.id}`}
          style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}
        >
          <ItemHeader
            id={row.id}
            kind="tank"
            name={row.name}
            chips={
              row.storageLocation ? (
                <MetaChip label={t('inventory.semen.locatedAt', { location: row.storageLocation })} />
              ) : (
                <MetaChip label={t('inventory.semen.noLocation')} />
              )
            }
            right={
              <Text role="title" weight="semibold" color={needsRefill ? 'warningText' : 'infoText'} style={{ flexShrink: 0 }}>
                {capacityText}
              </Text>
            }
          />
          <View style={{ flexDirection: 'row', gap: tokens.spacing.md, alignItems: 'center' }}>
            <SemenDewarVisual
              occupancyPct={occupancy}
              ln2Pct={ln2}
              canisterCount={map.canisterCount}
              liquidColor={needsRefill ? colors.warningEdge : colors.info}
              testID={`inventory-semen-dewar-${row.id}`}
            />
            <View style={{ flex: 1, minWidth: 0, gap: tokens.spacing.xs + 2 }}>
              <Text role="h1" weight="semibold" color={needsRefill ? 'warningText' : 'infoText'}>
                {format.numberSafe(row.strawInStock)}
              </Text>
              <Text role="caption" color="mutedForeground">
                {t('inventory.semen.occupancy', {
                  inStock: format.numberSafe(row.strawInStock),
                  capacity: format.numberSafe(row.strawCapacity),
                })}
              </Text>
              {/* LN2 sight row: mark + word + bar + the number, so the bar is never the only
                  signal and there is no second redundant caption row. Unrecorded = a dash. */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
                <ColdMark size={14} color={ln2 === null ? colors.mutedForeground : colors.accentTeal} />
                <Text role="caption" color="mutedForeground" style={{ flexShrink: 0 }}>
                  {t('inventory.semen.ln2')}
                </Text>
                <View
                  style={{
                    flex: 1,
                    minWidth: 24,
                    height: 6,
                    borderRadius: radius.full,
                    borderWidth: 1,
                    borderColor: colors.inputBorder,
                    backgroundColor: colors.background,
                    overflow: 'hidden',
                  }}
                >
                  {ln2 === null ? null : (
                    <View style={{ width: `${ln2}%`, height: 4, borderRadius: radius.full, backgroundColor: colors.accentTeal }} />
                  )}
                </View>
                <Text role="caption" weight="semibold" color="foreground" style={{ flexShrink: 0 }}>
                  {ln2 === null ? '-' : `${format.numberSafe(ln2)}%`}
                </Text>
              </View>
              {row.currentTempC !== null ? (
                <Text role="caption" color="mutedForeground">
                  {`${t('inventory.semen.temp')}: ${t('inventory.semen.tempValue', { value: format.numberSafe(row.currentTempC) })}`}
                </Text>
              ) : null}
            </View>
          </View>
          <StatStrip
            testID={`inventory-semen-status-${row.id}`}
            label={t('inventory.semen.capacityTitle')}
            value={`${occupancy}%`}
            unit={null}
            tone={needsRefill ? 'warning' : 'info'}
            badge={{ word: t(needsRefill ? 'inventory.semen.needsRefill' : 'inventory.semen.stable'), tone: needsRefill ? 'warning' : 'info' }}
          />
        </PressableSurface>
      </View>
      {/* The interactive placement affordance: same container, its own control (48dp). */}
      <View
        style={{
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          borderTopWidth: 0,
          borderBottomLeftRadius: tokens.radius.lg,
          borderBottomRightRadius: tokens.radius.lg,
          padding: tokens.spacing.sm,
        }}
      >
        <StorageMapRow map={map} tankId={row.id} onPress={onOpenMap} />
      </View>
    </View>
  );
}

export function SemenBatchCard({
  row,
  tankName,
  onOpen,
  testID,
}: CardProps<SemenBatchRow> & { tankName: string | null }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const typeValue = row.semenType
    ? `${t(row.semenType === 'SEX_SORTED' ? 'inventory.semenType.sexSorted' : 'inventory.semenType.conventional')}${
        row.semenType === 'SEX_SORTED' && row.targetSex
          ? ` (${t(row.targetSex === 'FEMALE' ? 'inventory.targetSex.female' : 'inventory.targetSex.male')})`
          : ''
      }`
    : SAFE_PLACEHOLDER;
  return (
    <CardShell
      testID={testID ?? `inventory-semen-batch-${row.id}`}
      accessibilityLabel={`${row.name}, ${t('inventory.semen.strawLeft')}: ${format.numberSafe(row.strawQuantity)}`}
      onPress={() => onOpen(row)}
    >
      <ItemHeader
        id={row.id}
        kind="pill"
        name={row.name}
        chips={
          <>
            {row.batchCode ? <MetaChip label={row.batchCode} /> : null}
            {row.strawColor ? <MetaChip label={row.strawColor} /> : null}
            {row.initialVitalityPct !== null ? (
              <MetaChip label={t('inventory.semen.vitalityValue', { value: format.numberSafe(row.initialVitalityPct) })} />
            ) : null}
          </>
        }
      />
      {/* WHERE it physically is: tank (dewar mark) + the canister/goblet placement chip. The
          placement used to be two key/value rows and two stat tiles (owner: "simple card with
          texts"); it is now one marker with an icon per level of the model. */}
      <View style={{ gap: tokens.spacing.xs }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs + 2 }}>
          <TankIcon size={14} color={colors.primaryText} />
          <Text role="label" weight="semibold" color="foreground">
            {tankName ?? t('inventory.semen.noTank')}
          </Text>
        </View>
        <PlacementChip canister={row.canister} goblet={row.goblet} testID={`inventory-semen-placement-${row.id}`} />
      </View>
      <View>
        <KVRow label={t('inventory.semen.breed')} value={row.breed ?? SAFE_PLACEHOLDER} />
        <KVRow label={t('inventory.semen.type')} value={typeValue} />
      </View>
      <StatStrip
        testID={`inventory-semen-straw-${row.id}`}
        label={t('inventory.semen.strawLeft')}
        value={format.numberSafe(row.strawQuantity)}
        unit={null}
        tone={row.lowStraw ? 'destructive' : 'success'}
        badge={row.lowStraw ? { word: t('inventory.semen.lowStraw'), tone: 'destructive' } : null}
        mark={<StrawMark count={row.strawQuantity} color={row.lowStraw ? colors.destructiveText : colors.primaryText} />}
      />
    </CardShell>
  );
}
