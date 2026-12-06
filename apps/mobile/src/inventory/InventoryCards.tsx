/**
 * Read-only inventory cards (T-20261206-galib-05), one per web category.
 *
 * Mobile-native interpretation of the web grids (`medicine-grid.tsx`, `feed-item-grid.tsx`,
 * `equipment-grid.tsx`, `semen-tank-card.tsx`, `semen-batch-card.tsx`, `milk-tank-card.tsx`):
 * the web shows tall image cards in a multi-column grid; on a phone that becomes a compact
 * bordered row card — tinted icon block (same id-hash rotation), name + chips, date/price meta,
 * and the stock count with BOTH a tone colour and a StatusBadge word (ADR-007: no shadows;
 * colour is never the only signal). Tapping opens a detail sheet — these cards are display-only.
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { MilkIcon } from '../assets/icons/MilkIcon.tsx';
import { FeedIcon } from '../assets/icons/FeedIcon.tsx';
import { InventoryIcon } from '../assets/icons/InventoryIcon.tsx';
import { PillIcon } from '../assets/icons/PillIcon.tsx';
import { TankIcon } from '../assets/icons/TankIcon.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat, type Formatters } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing } from '../theme/tokens.ts';
import {
  EQUIPMENT_TYPE_KEYS,
  FEED_CLASS_KEYS,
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

/** Static (non-interactive) chip label — the card's category/type/batch markers. */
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
      }}
    >
      <Text role="caption" color="foreground" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Speech-safe stock text (O4): no trailing separator when the unit symbol is empty. */
function stockSpeech(value: number, unit: string, fmt: Formatters): string {
  return [fmt.numberSafe(value), unit].filter((part) => part !== '').join(' ');
}

interface StockBlockProps {
  value: number;
  unit: string;
  status: Parameters<typeof stockBadge>[0];
}

/** Right-hand stock cluster: coloured number + unit + a badge WORD (colour never alone). */
function StockBlock({ value, unit, status }: StockBlockProps) {
  const { t } = useLocale();
  const format: Formatters = useFormat();
  const badge = stockBadge(status);
  return (
    <View style={{ alignItems: 'flex-end', gap: spacing.xs, flexShrink: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs }}>
        <Text role="h2" weight="semibold" color={stockNumberColor(status)}>
          {format.numberSafe(value)}
        </Text>
        {unit ? (
          <Text role="caption" color="mutedForeground" numberOfLines={1}>
            {unit}
          </Text>
        ) : null}
      </View>
      {badge ? <StatusBadge label={t(badge.labelKey)} tone={badge.tone} testID="inventory-stock-badge" /> : null}
    </View>
  );
}

function DateMeta({ received, expiry }: { received: string | null; expiry: string | null }) {
  const { t } = useLocale();
  const format = useFormat();
  if (!received && !expiry) return null;
  const parts: string[] = [];
  if (received) parts.push(`${t('inventory.field.received')} ${format.dateSafe(new Date(received))}`);
  if (expiry) parts.push(`${t('inventory.field.expiry')} ${format.dateSafe(new Date(expiry))}`);
  return (
    <Text role="caption" color="mutedForeground">
      {parts.join(' · ')}
    </Text>
  );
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

/* ------------------------------------------------------------------ cards */

export interface CardProps<T> {
  row: T;
  onOpen: (row: T) => void;
  testID?: string;
}

export function MedicineCard({ row, onOpen, testID }: CardProps<MedicineRow>) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const format = useFormat();
  const typeLabel = t(MEDICINE_TYPE_KEYS[row.type] ?? MEDICINE_TYPE_KEYS['OTHER']!);
  const categoryLabel = t(MEDICINE_CATEGORY_KEYS[row.category] ?? MEDICINE_CATEGORY_KEYS['OTHER']!);
  const expiry = expiryBadge(row.expiryStatus);
  return (
    <CardShell
      testID={testID ?? `inventory-medicine-${row.id}`}
      accessibilityLabel={`${row.name}, ${stockSpeech(row.currentStock, row.unitSymbol, format)}`}
      onPress={() => onOpen(row)}
    >
      <View style={{ flexDirection: 'row', gap: tokens.spacing.md, alignItems: 'flex-start' }}>
        <TintBlock id={row.id} kind="pill" />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text role="title" weight="semibold" color="foreground">
            {row.name}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs, paddingTop: 2 }}>
            <MetaChip label={typeLabel} />
            <MetaChip label={categoryLabel} />
            {row.batchId ? <MetaChip label={row.batchId} /> : null}
          </View>
        </View>
        <StockBlock value={row.currentStock} unit={row.unitSymbol} status={row.stockStatus} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
        <DateMeta received={row.purchaseDate} expiry={row.expiryDate} />
        {expiry ? <StatusBadge label={t(expiry.labelKey)} tone={expiry.tone} testID={`inventory-expiry-${row.id}`} /> : null}
      </View>
      <Text role="caption" color="mutedForeground">
        {`${t('inventory.field.costPerUnit')}: ${format.moneySafe(row.costPerUnit)}`}
      </Text>
    </CardShell>
  );
}

export function FeedCard({ row, onOpen, testID }: CardProps<FeedRow>) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const format = useFormat();
  const classLabel = t(FEED_CLASS_KEYS[row.feedClass] ?? FEED_CLASS_KEYS['OTHER']!);
  return (
    <CardShell
      testID={testID ?? `inventory-feed-${row.id}`}
      accessibilityLabel={`${row.name}, ${stockSpeech(row.currentStock, row.unitSymbol, format)}`}
      onPress={() => onOpen(row)}
    >
      <View style={{ flexDirection: 'row', gap: tokens.spacing.md, alignItems: 'flex-start' }}>
        <TintBlock id={row.id} kind="feed" />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text role="title" weight="semibold" color="foreground">
            {row.name}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs, paddingTop: 2 }}>
            <MetaChip label={classLabel} />
            {row.batches.length > 0 ? (
              <MetaChip label={t('inventory.feed.lots', { count: format.numberSafe(row.batches.length) })} />
            ) : null}
          </View>
        </View>
        <StockBlock value={row.currentStock} unit={row.unitSymbol} status={row.stockStatus} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
        <DateMeta received={row.purchaseDate} expiry={null} />
        {row.kgEquivalent !== null ? (
          <Text role="caption" color="mutedForeground">
            {t('inventory.feed.kgEquivalent', { value: format.numberSafe(row.kgEquivalent) })}
          </Text>
        ) : null}
      </View>
      <Text role="caption" color="mutedForeground">
        {`${t('inventory.field.costPerUnit')}: ${format.moneySafe(row.costPerUnit)}`}
      </Text>
    </CardShell>
  );
}

export function EquipmentCard({ row, onOpen, testID }: CardProps<EquipmentRow>) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const format = useFormat();
  const typeLabel = t(EQUIPMENT_TYPE_KEYS[row.type] ?? EQUIPMENT_TYPE_KEYS['OTHER']!);
  return (
    <CardShell
      testID={testID ?? `inventory-equipment-${row.id}`}
      accessibilityLabel={`${row.name}, ${format.numberSafe(row.currentStock)}`}
      onPress={() => onOpen(row)}
    >
      <View style={{ flexDirection: 'row', gap: tokens.spacing.md, alignItems: 'flex-start' }}>
        <TintBlock id={row.id} kind="crate" />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text role="title" weight="semibold" color="foreground">
            {row.name}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs, paddingTop: 2 }}>
            <MetaChip label={typeLabel} />
            {row.assetId ? <MetaChip label={row.assetId} /> : null}
          </View>
        </View>
        <StockBlock
          value={row.currentStock}
          unit={row.unitSymbol ?? t('inventory.equipment.pieces')}
          status={row.stockStatus}
        />
      </View>
      <DateMeta received={row.purchaseDate} expiry={null} />
      <Text role="caption" color="mutedForeground">
        {`${t('inventory.field.costPerUnit')}: ${format.moneySafe(row.costPerUnit)}`}
      </Text>
    </CardShell>
  );
}

/** Thin horizontal fill bar: track `muted`, fill a listed UI token; always paired with text. */
function FillBar({ pct, fillColor, testID }: { pct: number; fillColor: string; testID: string }) {
  const { colors } = useTheme();
  const clamped = Math.min(100, Math.max(0, pct));
  return (
    <View
      testID={testID}
      style={{
        height: 8,
        width: '100%',
        borderRadius: radius.full,
        backgroundColor: colors.muted,
        borderWidth: 1,
        borderColor: colors.border,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          height: '100%',
          width: `${clamped}%`,
          backgroundColor: fillColor,
          borderRadius: radius.full,
        }}
      />
    </View>
  );
}

export function MilkTankCard({ row, onOpen, testID }: CardProps<MilkTankRow>) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const sellable = row.tankType === 'SELLABLE';
  return (
    <CardShell
      testID={testID ?? `inventory-milk-${row.id}`}
      accessibilityLabel={`${row.name}, ${format.numberSafe(row.currentVolumeL)} ${t('inventory.unit.litre')}`}
      onPress={() => onOpen(row)}
    >
      <View style={{ flexDirection: 'row', gap: tokens.spacing.md, alignItems: 'flex-start' }}>
        <TintBlock id={row.id} kind="milk" />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text role="title" weight="semibold" color="foreground">
            {row.name}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs, paddingTop: 2 }}>
            <StatusBadge
              label={t(sellable ? 'inventory.milkType.sellable' : 'inventory.milkType.withholding')}
              tone={sellable ? 'info' : 'warning'}
              testID={`inventory-milk-type-${row.id}`}
            />
            {row.isPrimary ? (
              <StatusBadge label={t('inventory.milk.primary')} tone="success" testID={`inventory-milk-primary-${row.id}`} />
            ) : null}
            {!row.isActive ? (
              <StatusBadge label={t('inventory.milk.inactive')} tone="neutral" testID={`inventory-milk-inactive-${row.id}`} />
            ) : null}
          </View>
        </View>
        <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
          <Text role="h2" weight="semibold" color={sellable ? 'infoText' : 'warningText'}>
            {`${format.numberSafe(row.currentVolumeL)} ${t('inventory.unit.litre')}`}
          </Text>
          <Text role="caption" color="mutedForeground">
            {t('inventory.milk.capacity', { value: format.numberSafe(row.totalCapacityL) })}
          </Text>
        </View>
      </View>
      <View style={{ gap: spacing.xs }}>
        <FillBar pct={row.fillPct} fillColor={sellable ? colors.info : colors.warningEdge} testID={`inventory-milk-bar-${row.id}`} />
        <Text role="caption" color="mutedForeground">
          {t('inventory.milk.fill', { pct: format.numberSafe(Math.round(row.fillPct)) })}
        </Text>
      </View>
    </CardShell>
  );
}

export function SemenTankCard({ row, onOpen, testID }: CardProps<SemenTankRow>) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const needsRefill = semenTankNeedsRefill(row);
  const pct = row.strawCapacity > 0 ? (row.strawInStock / row.strawCapacity) * 100 : 0;
  return (
    <CardShell
      testID={testID ?? `inventory-semen-tank-${row.id}`}
      accessibilityLabel={`${row.name}, ${format.numberSafe(row.strawInStock)} / ${format.numberSafe(row.strawCapacity)}`}
      onPress={() => onOpen(row)}
    >
      <View style={{ flexDirection: 'row', gap: tokens.spacing.md, alignItems: 'flex-start' }}>
        <TintBlock id={row.id} kind="tank" />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text role="title" weight="semibold" color="foreground">
            {row.name}
          </Text>
          <Text role="caption" color="mutedForeground">
            {row.storageLocation
              ? t('inventory.semen.locatedAt', { location: row.storageLocation })
              : t('inventory.semen.noLocation')}
          </Text>
        </View>
        <StatusBadge
          label={t(needsRefill ? 'inventory.semen.needsRefill' : 'inventory.semen.stable')}
          tone={needsRefill ? 'warning' : 'info'}
          testID={`inventory-semen-status-${row.id}`}
        />
      </View>
      <View style={{ gap: spacing.xs }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Text role="caption" color="mutedForeground">
            {t('inventory.semen.strawInStock')}
          </Text>
          <Text role="label" weight="semibold" color="foreground">
            {`${format.numberSafe(row.strawInStock)} / ${format.numberSafe(row.strawCapacity)}`}
          </Text>
        </View>
        <FillBar
          pct={pct}
          fillColor={needsRefill ? colors.warningEdge : colors.info}
          testID={`inventory-semen-bar-${row.id}`}
        />
      </View>
    </CardShell>
  );
}

export function SemenBatchCard({
  row,
  tankName,
  onOpen,
  testID,
}: CardProps<SemenBatchRow> & { tankName: string | null }) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const format = useFormat();
  return (
    <CardShell
      testID={testID ?? `inventory-semen-batch-${row.id}`}
      accessibilityLabel={`${row.name}, ${t('inventory.semen.strawLeft')}: ${format.numberSafe(row.strawQuantity)}`}
      onPress={() => onOpen(row)}
    >
      <View style={{ flexDirection: 'row', gap: tokens.spacing.md, alignItems: 'flex-start' }}>
        <TintBlock id={row.id} kind="pill" />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text role="title" weight="semibold" color="foreground">
            {row.name}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs, paddingTop: 2 }}>
            {row.batchCode ? <MetaChip label={row.batchCode} /> : null}
            {row.breed ? <MetaChip label={row.breed} /> : null}
            <MetaChip
              label={tankName ?? t('inventory.semen.noTank')}
            />
          </View>
        </View>
        <View style={{ alignItems: 'flex-end', gap: spacing.xs, flexShrink: 0 }}>
          <Text role="h2" weight="semibold" color={row.lowStraw ? 'destructiveText' : 'primaryText'}>
            {format.numberSafe(row.strawQuantity)}
          </Text>
          <Text role="caption" color="mutedForeground">
            {t('inventory.semen.strawLeft')}
          </Text>
          {row.lowStraw ? (
            <StatusBadge label={t('inventory.semen.lowStraw')} tone="destructive" testID={`inventory-semen-low-${row.id}`} />
          ) : null}
        </View>
      </View>
      <Text role="caption" color="mutedForeground">
        {row.canister || row.goblet
          ? [
              row.canister ? t('inventory.semen.canisterValue', { value: row.canister }) : null,
              row.goblet ? t('inventory.semen.gobletValue', { value: row.goblet }) : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : ''}
      </Text>
    </CardShell>
  );
}
