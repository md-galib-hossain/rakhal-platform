/**
 * The Semen tab's tank card (T-20261216-claude-02): ONE card per tank that shows what is physically
 * inside it, top to bottom — tank → canisters → goblets → straw batches — so a farmer never has to
 * match a tank list against a separate batch list.
 *
 *  · `SemenTankCutaway` — a see-through drawing of the tank: LN2 at the bottom, one tube per canister,
 *    each tube filled by how many straws it holds (relative to the fullest canister).
 *  · three count tiles (canisters, goblets, straws) — the same numbers the drawing hints at, in words.
 *  · "What is inside" — expands to the canister rows; a canister expands to its goblets; a goblet lists
 *    its batches (tap one for the batch detail / edit sheet).
 *
 * Placement is free text on the batch (`semen-storage.ts` parses it), so the tree is a VIEW over the
 * LOADED batches: the tree says so while the batch cursor still has a next page. Anything that cannot
 * be placed ("Goblet not set", "Canister not set") is listed, never dropped.
 *
 * Rules honoured: no shadows (ADR-007: 1px/2px borders + fill differences), tap targets ≥ 48dp, colour
 * is never the only signal (every fill is also a number/word), Bangla and English both wrap, all text
 * via i18n keys.
 */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { TankIcon } from '../assets/icons/TankIcon.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing } from '../theme/tokens.ts';
import { semenTankNeedsRefill, type SemenTankRow } from './inventory-model.ts';
import { CanisterMark, ColdMark, GobletMark, StrawMark } from './InventoryVisuals.tsx';
import { tubeFill } from './semen-tree-model.ts';
import { ln2Pct as toLn2Pct, strawOccupancyPct, type CanisterSlot, type PlacedBatch, type TankStorageMap } from './semen-storage.ts';

/** Tubes drawn in the cutaway; further canisters are counted in the tiles and the rows below. */
const CUTAWAY_MAX_TUBES = 8;

/* ------------------------------------------------------------------ cutaway drawing */

export interface SemenTankCutawayProps {
  canisters: readonly Pick<CanisterSlot, 'index' | 'strawCount'>[];
  ln2Pct: number | null;
  needsRefill: boolean;
  testID: string;
}

/**
 * A see-through storage tank built from flat Views (no shadows): lid + neck, a rounded body that
 * shows the LN2 level as a wash from the bottom, and one tube per canister filled with its straws.
 * Decorative — every number it hints at is written in the tiles next to it.
 */
export function SemenTankCutaway({ canisters, ln2Pct, needsRefill, testID }: SemenTankCutawayProps) {
  const { colors } = useTheme();
  const format = useFormat();
  const shown = canisters.slice(0, CUTAWAY_MAX_TUBES);
  const hidden = canisters.length - shown.length;
  const maxStraws = canisters.reduce((max, c) => Math.max(max, c.strawCount), 0);
  const showNumbers = shown.length <= 6;
  const level = ln2Pct === null ? 0 : ln2Pct;
  const bodyHeight = 136;
  const tubeHeight = 84;
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 150, alignItems: 'center' }}
    >
      {/* Lid and neck */}
      <View style={{ width: 54, height: 10, borderRadius: 5, borderWidth: 2, borderColor: colors.inputBorder, backgroundColor: colors.card }} />
      <View style={{ width: 34, height: 9, borderLeftWidth: 2, borderRightWidth: 2, borderColor: colors.inputBorder, backgroundColor: colors.card }} />
      {/* Body */}
      <View
        style={{
          width: '100%',
          height: bodyHeight,
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          borderBottomLeftRadius: 40,
          borderBottomRightRadius: 40,
          borderWidth: 2,
          borderColor: needsRefill ? colors.warningEdge : colors.inputBorder,
          backgroundColor: colors.muted,
          overflow: 'hidden',
          justifyContent: 'flex-end',
        }}
      >
        {/* LN2 level wash, rising from the bottom */}
        {level > 0 ? (
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${level}%`, backgroundColor: colors.accentTeal, opacity: 0.22 }} />
        ) : null}
        {/* Canister tubes, hanging from the neck */}
        <View style={{ position: 'absolute', top: 10, left: 12, right: 12, flexDirection: 'row', gap: 3, alignItems: 'flex-start', justifyContent: 'center' }}>
          {shown.map((canister) => {
            const fill = tubeFill(canister.strawCount, maxStraws);
            return (
              <View key={canister.index} style={{ flex: 1, maxWidth: 26, alignItems: 'center', gap: 2 }}>
                {/* handle ring */}
                <View style={{ width: 6, height: 5, borderTopLeftRadius: 3, borderTopRightRadius: 3, borderWidth: 1.5, borderBottomWidth: 0, borderColor: colors.inputBorder }} />
                <View
                  style={{
                    width: '100%',
                    height: tubeHeight,
                    borderRadius: 6,
                    borderWidth: 1.5,
                    borderColor: canister.strawCount > 0 ? colors.primaryEdge : colors.inputBorder,
                    backgroundColor: colors.background,
                    overflow: 'hidden',
                    justifyContent: 'flex-end',
                  }}
                >
                  {fill > 0 ? <View style={{ height: `${Math.round(fill * 100)}%`, backgroundColor: colors.info }} /> : null}
                </View>
                {showNumbers ? (
                  <Text role="caption" weight="semibold" color="foreground">
                    {format.numberSafe(canister.index)}
                  </Text>
                ) : null}
              </View>
            );
          })}
          {hidden > 0 ? (
            <View style={{ alignSelf: 'center', paddingHorizontal: 2 }}>
              <Text role="caption" weight="semibold" color="mutedForeground">
                {`+${format.numberSafe(hidden)}`}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ count tiles */

function CountTile({
  mark,
  label,
  value,
  sub,
  testID,
}: {
  mark: ReactNode;
  label: string;
  value: string;
  sub: string | null;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${label}: ${value}${sub ? `, ${sub}` : ''}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        minHeight: 48,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.muted,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
      }}
    >
      {mark}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text role="caption" color="mutedForeground">
          {label}
        </Text>
        {sub ? (
          <Text role="caption" color="foreground">
            {sub}
          </Text>
        ) : null}
      </View>
      <Text role="h1" weight="semibold" color="foreground" style={{ flexShrink: 0 }}>
        {value}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ the tree */

function Chevron({ open }: { open: boolean }) {
  return (
    <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
      <Glyph name="chevronRight" size={16} color="mutedForeground" />
    </View>
  );
}

/** A batch line inside a goblet: the straw number is the point, the name is the handle to its sheet. */
function TreeBatch({ batch, onOpenBatch }: { batch: PlacedBatch; onOpenBatch: (id: string) => void }) {
  const { colors } = useTheme();
  const format = useFormat();
  const { t } = useLocale();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={`${batch.name}, ${t('inventory.semen.tree.straws', { count: format.numberSafe(batch.strawQuantity) })}`}
      pressedStyle="overlay"
      onPress={() => onOpenBatch(batch.id)}
      testID={`inventory-semen-tree-batch-${batch.id}`}
      style={{
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
      }}
    >
      <StrawMark count={batch.strawQuantity} color={colors.infoText} />
      <Text role="label" weight="semibold" color="foreground" style={{ flex: 1, minWidth: 0 }}>
        {batch.name}
      </Text>
      <Text role="title" weight="semibold" color="foreground" style={{ flexShrink: 0 }}>
        {format.numberSafe(batch.strawQuantity)}
      </Text>
      <Glyph name="chevronRight" size={16} color="mutedForeground" />
    </PressableSurface>
  );
}

function GobletGroup({
  label,
  straws,
  batches,
  tone,
  testID,
  onOpenBatch,
}: {
  label: string;
  straws: number;
  batches: readonly PlacedBatch[];
  tone: 'ok' | 'loose';
  testID: string;
  onOpenBatch: (id: string) => void;
}) {
  const { colors } = useTheme();
  const format = useFormat();
  return (
    <View
      testID={testID}
      style={{
        gap: spacing.xs,
        borderLeftWidth: 2,
        borderLeftColor: tone === 'ok' ? colors.primaryEdge : colors.warningEdge,
        paddingLeft: spacing.sm,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <GobletMark size={14} color={tone === 'ok' ? colors.primaryText : colors.warningText} />
        <Text role="label" weight="semibold" color="foreground" style={{ flex: 1 }}>
          {label}
        </Text>
        <Text role="label" weight="semibold" color="mutedForeground">
          {format.numberSafe(straws)}
        </Text>
      </View>
      {batches.map((batch) => (
        <TreeBatch key={`${batch.id}-${label}`} batch={batch} onOpenBatch={onOpenBatch} />
      ))}
    </View>
  );
}

function CanisterBranch({
  canister,
  gobletCount,
  open,
  onToggle,
  onOpenBatch,
}: {
  canister: CanisterSlot;
  gobletCount: number;
  open: boolean;
  onToggle: () => void;
  onOpenBatch: (id: string) => void;
}) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const used = canister.batches.length > 0;
  const emptyGoblets = canister.goblets.filter((g) => g.batches.length === 0).map((g) => format.numberSafe(g.index));
  const sub = used
    ? gobletCount > 0
      ? t('inventory.semen.tree.canisterSub', {
          straws: format.numberSafe(canister.strawCount),
          used: format.numberSafe(canister.usedGobletCount),
          total: format.numberSafe(gobletCount),
        })
      : t('inventory.semen.tree.canisterSubNoGoblets', { straws: format.numberSafe(canister.strawCount) })
    : t('inventory.semen.tree.canisterEmpty');
  return (
    <View
      testID={`inventory-semen-canister-${canister.index}`}
      style={{
        borderRadius: radius.md,
        borderWidth: open ? 2 : 1,
        borderColor: open ? colors.primaryEdge : colors.border,
        backgroundColor: used ? colors.infoTint : colors.background,
        overflow: 'hidden',
      }}
    >
      <PressableSurface
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${t('inventory.semen.canisterValue', { value: format.numberSafe(canister.index) })}, ${sub}`}
        pressedStyle="overlay"
        onPress={onToggle}
        testID={`inventory-semen-canister-toggle-${canister.index}`}
        style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs }}
      >
        <CanisterMark size={20} color={used ? colors.infoText : colors.mutedForeground} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text role="label" weight="semibold" color="foreground">
            {t('inventory.semen.canisterValue', { value: format.numberSafe(canister.index) })}
          </Text>
          <Text role="caption" color="mutedForeground">
            {sub}
          </Text>
        </View>
        <Chevron open={open} />
      </PressableSurface>
      {open ? (
        <View style={{ gap: spacing.sm, padding: spacing.sm, paddingTop: 0 }}>
          {canister.goblets
            .filter((g) => g.batches.length > 0)
            .map((g) => (
              <GobletGroup
                key={g.index}
                label={t('inventory.semen.gobletValue', { value: format.numberSafe(g.index) })}
                straws={g.strawCount}
                batches={g.batches}
                tone="ok"
                testID={`inventory-semen-goblet-${canister.index}-${g.index}`}
                onOpenBatch={onOpenBatch}
              />
            ))}
          {canister.looseBatches.length > 0 ? (
            <GobletGroup
              label={t('inventory.semen.tree.gobletNotSet')}
              straws={canister.looseBatches.reduce((sum, b) => sum + b.strawQuantity, 0)}
              batches={canister.looseBatches}
              tone="loose"
              testID={`inventory-semen-goblet-${canister.index}-loose`}
              onOpenBatch={onOpenBatch}
            />
          ) : null}
          {emptyGoblets.length > 0 && gobletCount > 0 ? (
            <Text role="caption" color="mutedForeground" testID={`inventory-semen-empty-goblets-${canister.index}`}>
              {t('inventory.semen.tree.emptyGoblets', { list: emptyGoblets.join(', ') })}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export interface SemenTankCardProps {
  row: SemenTankRow;
  map: TankStorageMap;
  /** Cursor state of the batch list: the tree can only show what is loaded. */
  hasMoreBatches: boolean;
  onOpenTank: (row: SemenTankRow) => void;
  onOpenBatch: (batchId: string) => void;
  testID?: string;
}

export function SemenTankCard({ row, map, hasMoreBatches, onOpenTank, onOpenBatch, testID }: SemenTankCardProps) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const [openCanisters, setOpenCanisters] = useState<ReadonlySet<number>>(new Set());
  const needsRefill = semenTankNeedsRefill(row);
  const occupancy = strawOccupancyPct(row.strawInStock, row.strawCapacity);
  const ln2 = toLn2Pct(row.ln2LevelPct);
  const hasLayout = map.canisterCount > 0;
  const totalGoblets = map.canisterCount * map.gobletCount;
  const dash = '-';

  const toggleCanister = (index: number) =>
    setOpenCanisters((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  const contentsSummary =
    map.totalBatchCount === 0
      ? t('inventory.semen.tree.emptyTank')
      : t('inventory.semen.tree.contentsSummary', {
          batches: format.numberSafe(map.totalBatchCount),
          straws: format.numberSafe(map.canisters.reduce((s, c) => s + c.strawCount, 0) + map.unmapped.reduce((s, b) => s + b.strawQuantity, 0)),
        });

  return (
    <View
      testID={testID ?? `inventory-semen-card-${row.id}`}
      style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' }}
    >
      {/* Header: the tank itself — tap for its detail / edit sheet. */}
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={`${row.name}, ${format.numberSafe(row.strawInStock)} / ${format.numberSafe(row.strawCapacity)}, ${t(needsRefill ? 'inventory.semen.needsRefill' : 'inventory.semen.stable')}`}
        pressedStyle="overlay"
        onPress={() => onOpenTank(row)}
        testID={`inventory-semen-tank-${row.id}`}
        style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, paddingBottom: spacing.sm }}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ width: 36, height: 36, borderRadius: radius.md, borderWidth: 1, borderColor: colors.primaryEdge, backgroundColor: colors.successTint, alignItems: 'center', justifyContent: 'center' }}
        >
          <TankIcon size={20} color={colors.primaryText} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text role="title" weight="semibold" color="foreground">
            {row.name}
          </Text>
          <Text role="caption" color="mutedForeground">
            {row.storageLocation ? t('inventory.semen.locatedAt', { location: row.storageLocation }) : t('inventory.semen.noLocation')}
          </Text>
        </View>
        <StatusBadge label={t(needsRefill ? 'inventory.semen.needsRefill' : 'inventory.semen.stable')} tone={needsRefill ? 'warning' : 'info'} testID={`inventory-semen-status-${row.id}`} />
        <Glyph name="chevronRight" size={16} color="mutedForeground" />
      </PressableSurface>

      {/* Drawing + the three counts a farmer asks for: canisters, goblets, straws. */}
      <View style={{ flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.md, alignItems: 'center' }}>
        <SemenTankCutaway canisters={map.canisters} ln2Pct={ln2} needsRefill={needsRefill} testID={`inventory-semen-cutaway-${row.id}`} />
        <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
          <CountTile
            testID={`inventory-semen-count-canisters-${row.id}`}
            mark={<CanisterMark size={22} color={colors.primaryText} />}
            label={t('inventory.semen.tree.canisters')}
            value={hasLayout ? format.numberSafe(map.canisterCount) : dash}
            sub={hasLayout ? t('inventory.semen.tree.inUse', { used: format.numberSafe(map.usedCanisterCount) }) : t('inventory.semen.tree.notSet')}
          />
          <CountTile
            testID={`inventory-semen-count-goblets-${row.id}`}
            mark={<GobletMark size={22} color={colors.primaryText} />}
            label={t('inventory.semen.tree.goblets')}
            value={totalGoblets > 0 ? format.numberSafe(totalGoblets) : dash}
            sub={totalGoblets > 0 ? t('inventory.semen.tree.inUse', { used: format.numberSafe(map.usedGobletCount) }) : t('inventory.semen.tree.notSet')}
          />
          <CountTile
            testID={`inventory-semen-count-straws-${row.id}`}
            mark={<StrawMark count={row.strawInStock} color={needsRefill ? colors.warningText : colors.infoText} />}
            label={t('inventory.semen.tree.strawsLabel')}
            value={format.numberSafe(row.strawInStock)}
            sub={t('inventory.semen.tree.ofCapacity', { capacity: format.numberSafe(row.strawCapacity), pct: format.numberSafe(occupancy) })}
          />
        </View>
      </View>

      {/* LN2 + temperature, one line: mark + word + the number. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.sm }}>
        <ColdMark size={14} color={ln2 === null ? colors.mutedForeground : colors.accentTeal} />
        <Text role="caption" color="mutedForeground">
          {`${t('inventory.semen.ln2')}: ${ln2 === null ? dash : `${format.numberSafe(ln2)}%`}`}
        </Text>
        {row.currentTempC !== null ? (
          <Text role="caption" color="mutedForeground">
            {`${t('inventory.semen.temp')}: ${t('inventory.semen.tempValue', { value: format.numberSafe(row.currentTempC) })}`}
          </Text>
        ) : null}
      </View>

      {/* What is inside: canister → goblet → batch. */}
      <View style={{ padding: spacing.md, gap: spacing.sm }}>
        <PressableSurface
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${t(open ? 'inventory.semen.tree.hide' : 'inventory.semen.tree.show')}: ${contentsSummary}`}
          pressedStyle="overlay"
          onPress={() => setOpen((v) => !v)}
          testID={`inventory-semen-contents-toggle-${row.id}`}
          style={{
            minHeight: 52,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.inputBorder,
            backgroundColor: colors.muted,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.xs,
          }}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text role="label" weight="semibold" color="foreground">
              {t(open ? 'inventory.semen.tree.hide' : 'inventory.semen.tree.show')}
            </Text>
            <Text role="caption" color="mutedForeground">
              {contentsSummary}
            </Text>
          </View>
          <Chevron open={open} />
        </PressableSurface>

        {open ? (
          <View testID={`inventory-semen-contents-${row.id}`} style={{ gap: spacing.sm }}>
            {map.canisterCount === 0 && map.unmapped.length === 0 ? (
              <Text role="caption" color="mutedForeground" testID={`inventory-semen-contents-empty-${row.id}`}>
                {map.totalBatchCount === 0 ? t('inventory.semen.tree.emptyTank') : t('inventory.semen.map.noNumbers')}
              </Text>
            ) : null}
            {map.canisters.map((canister) => (
              <CanisterBranch
                key={canister.index}
                canister={canister}
                gobletCount={map.gobletCount}
                open={openCanisters.has(canister.index)}
                onToggle={() => toggleCanister(canister.index)}
                onOpenBatch={onOpenBatch}
              />
            ))}
            {map.hiddenCanisterCount > 0 ? (
              <Text role="caption" color="mutedForeground">
                {t('inventory.semen.map.hidden', { count: format.numberSafe(map.hiddenCanisterCount) })}
              </Text>
            ) : null}
            {map.unmapped.length > 0 ? (
              <GobletGroup
                key="unmapped"
                label={t('inventory.semen.tree.canisterNotSet')}
                straws={map.unmapped.reduce((sum, b) => sum + b.strawQuantity, 0)}
                batches={map.unmapped}
                tone="loose"
                testID={`inventory-semen-unmapped-${row.id}`}
                onOpenBatch={onOpenBatch}
              />
            ) : null}
            {hasMoreBatches ? (
              <Text role="caption" color="mutedForeground" testID={`inventory-semen-loaded-only-${row.id}`}>
                {t('inventory.semen.tree.loadedOnly')}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
