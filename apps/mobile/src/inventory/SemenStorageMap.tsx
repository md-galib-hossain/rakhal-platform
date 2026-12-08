/**
 * The Semen tab's physical-storage UI (T-20261208-galib-05): the pieces that turn
 * "tank → canisters → goblets → straws" into something a farmer can see instead of a list of
 * key/value rows.
 *
 *  · `StorageMapRow`  — the interactive line on the tank card ("6 canisters · 10 goblets ▸").
 *  · `PlacementChip`  — the batch card's "Canister C2 · Goblet G5" marker (icon + word, not KV text).
 *  · `SemenStorageMapSheet` — tap the row: a canister strip, then the selected canister's goblet
 *    cells with the batches that name that slot. All placement data is free text on the batch, so
 *    the map is a VIEW of the loaded batches (see `semen-storage.ts`): the sheet says so, and a
 *    Load-more action is offered while the cursor still has a next page.
 *
 * Rules honoured here: no shadows anywhere (ADR-007 — fill difference + 1px/2px borders), ≥48dp tap
 * targets, colour never the only signal (every occupied/empty/selected state also carries a word or
 * a glyph), Bangla and English both wrap (no `numberOfLines` on labels), all text via i18n keys.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { SAFE_PLACEHOLDER } from '../i18n/formatters.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing } from '../theme/tokens.ts';
import type { SemenTankRow } from './inventory-model.ts';
import { CanisterMark, GobletMark, StrawMark } from './InventoryVisuals.tsx';
import { storageAffordance, type PlacedBatch, type TankStorageMap } from './semen-storage.ts';

/* ------------------------------------------------------------------ tank card affordance */

export interface StorageMapRowProps {
  map: TankStorageMap;
  tankId: string;
  onPress: () => void;
}

/**
 * The canister/goblet line on the tank card: it is a CONTROL, not dead text — icon + the physical
 * counts + a chevron, 48dp tall, its own a11y label ("Canisters and goblets, 6 canisters …").
 */
export function StorageMapRow({ map, tankId, onPress }: StorageMapRowProps) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const affordance = storageAffordance(map);
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(affordance.params)) {
    params[key] = typeof value === 'number' ? format.numberSafe(value) : String(value);
  }
  const label = t(affordance.key, params);
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={`${t('inventory.semen.map.title')}: ${label}`}
      pressedStyle="overlay"
      onPress={onPress}
      testID={`inventory-semen-map-${tankId}`}
      style={{
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.inputBorder,
        backgroundColor: colors.muted,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
      }}
    >
      <CanisterMark size={18} color={colors.primaryText} />
      <Text role="label" weight="semibold" color="foreground" style={{ flex: 1 }}>
        {label}
      </Text>
      <Glyph name="chevronRight" size={16} color="mutedForeground" />
    </PressableSurface>
  );
}

/* ------------------------------------------------------------------ batch card placement chip */

export interface PlacementChipProps {
  canister: string | null;
  goblet: string | null;
  testID: string;
}

/**
 * "Canister C2 · Goblet G5" as ONE visual marker (two marks + the raw free-text values) instead of
 * two key/value rows. With no placement recorded it says so in words — never a blank gap.
 */
export function PlacementChip({ canister, goblet, testID }: PlacementChipProps) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const parts: string[] = [];
  if (canister) parts.push(t('inventory.semen.canisterValue', { value: canister }));
  if (goblet) parts.push(t('inventory.semen.gobletValue', { value: goblet }));
  const placed = parts.length > 0;
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={placed ? parts.join(' · ') : t('inventory.semen.map.notPlaced')}
      style={{
        alignSelf: 'flex-start',
        maxWidth: '100%',
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: spacing.xs,
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: placed ? colors.primaryEdge : colors.border,
        backgroundColor: colors.muted,
        paddingHorizontal: spacing.sm,
        paddingVertical: 3,
      }}
    >
      {canister ? <CanisterMark size={14} color={colors.primaryText} /> : null}
      {goblet ? <GobletMark size={14} color={colors.primaryText} /> : null}
      <Text role="caption" color="foreground">
        {placed ? parts.join(' · ') : t('inventory.semen.map.notPlaced')}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ the map sheet */

export interface SemenStorageMapSheetProps {
  visible: boolean;
  /** The tank whose map is open; `null` while closed (the sheet content renders nothing then). */
  tank: SemenTankRow | null;
  map: TankStorageMap | null;
  /** Cursor state of the batch list: the map can only show what is loaded (owner limitation). */
  hasMoreBatches: boolean;
  loadingMoreBatches: boolean;
  onLoadMoreBatches: () => void;
  onClose: () => void;
}

/** Tap target for one canister in the strip: number + (when used) its straw total. */
function CanisterChip({ index, used, strawCount, selected, onPress }: { index: number; used: boolean; strawCount: number; selected: boolean; onPress: () => void }) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const label = `${t('inventory.semen.canisterValue', { value: format.numberSafe(index) })}${used ? `, ${format.numberSafe(strawCount)} ${t('inventory.semen.map.straws')}` : `, ${t('inventory.semen.map.emptyCanister')}`}`;
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      pressedStyle="overlay"
      onPress={onPress}
      testID={`inventory-semen-canister-${index}`}
      style={{
        minWidth: 48,
        minHeight: 48,
        flexBasis: 48,
        flexGrow: 1,
        maxWidth: 84,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        borderRadius: radius.md,
        // Selected = 2dp brand outline + check glyph; used = tint fill + straw word. Never colour alone.
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? colors.primaryEdge : colors.border,
        backgroundColor: selected ? colors.successTint : used ? colors.infoTint : colors.muted,
        padding: spacing.xs,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Text role="label" weight="semibold" color="foreground">
          {format.numberSafe(index)}
        </Text>
        {selected ? <Glyph name="check" size={16} color="primaryText" /> : null}
      </View>
      <Text role="caption" color="foreground">
        {used ? `${format.numberSafe(strawCount)} ${t('inventory.semen.map.strawShort')}` : t('inventory.semen.map.emptyShort')}
      </Text>
    </PressableSurface>
  );
}

/** One goblet cell of the selected canister: occupied cells state their count in words. */
function GobletCell({ canisterIndex, slot }: { canisterIndex: number; slot: TankStorageMap['canisters'][number]['goblets'][number] }) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const used = slot.batches.length > 0;
  const label = used
    ? `${t('inventory.semen.gobletValue', { value: format.numberSafe(slot.index) })}: ${format.numberSafe(slot.strawCount)} ${t('inventory.semen.map.straws')}`
    : `${t('inventory.semen.gobletValue', { value: format.numberSafe(slot.index) })}: ${t('inventory.semen.map.emptyGoblet')}`;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      testID={`inventory-semen-goblet-${canisterIndex}-${slot.index}`}
      style={{
        minWidth: 48,
        minHeight: 56,
        flexBasis: 48,
        flexGrow: 1,
        maxWidth: 96,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        borderRadius: radius.md,
        borderWidth: 1,
        borderStyle: used ? 'solid' : 'dashed',
        borderColor: used ? colors.inputBorder : colors.border,
        backgroundColor: used ? colors.infoTint : colors.background,
        padding: spacing.xs,
      }}
    >
      <GobletMark size={14} color={used ? colors.infoText : colors.mutedForeground} />
      <Text role="caption" weight="semibold" color="foreground">
        {format.numberSafe(slot.index)}
      </Text>
      <Text role="caption" color="foreground">
        {used ? `${format.numberSafe(slot.strawCount)}${slot.batches.length > 1 ? ` · ${format.numberSafe(slot.batches.length)}` : ''}` : t('inventory.semen.map.emptyShort')}
      </Text>
    </View>
  );
}

/** A batch inside a goblet / loose in the canister: name + straw marks + what the user typed. */
function BatchPlacement({ batch, where }: { batch: PlacedBatch; where: 'goblet' | 'loose' }) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  return (
    <View
      testID={`inventory-semen-map-batch-${batch.id}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
        padding: spacing.sm,
      }}
    >
      <StrawMark count={batch.strawQuantity} color={colors.infoText} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text role="label" weight="semibold" color="foreground">
          {batch.name}
        </Text>
        <Text role="caption" color="mutedForeground">
          {where === 'loose'
            ? t('inventory.semen.map.looseNote', { goblet: batch.goblet || SAFE_PLACEHOLDER })
            : t('inventory.semen.map.canisterGoblet', { canister: batch.canister || SAFE_PLACEHOLDER, goblet: batch.goblet || SAFE_PLACEHOLDER })}
        </Text>
      </View>
      <Text role="title" weight="semibold" color="foreground">
        {format.numberSafe(batch.strawQuantity)}
      </Text>
    </View>
  );
}

/**
 * The map itself: canister strip → selected canister's goblet grid → the batches in it → anything
 * that could not be matched → the loaded-batches caveat.
 */
export function SemenStorageMapSheet({
  visible,
  tank,
  map,
  hasMoreBatches,
  loadingMoreBatches,
  onLoadMoreBatches,
  onClose,
}: SemenStorageMapSheetProps) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const firstUsed = map?.canisters.find((c) => c.batches.length > 0)?.index ?? 1;
  const [selected, setSelected] = useState(firstUsed);
  // The Modal stays mounted so SheetModal owns the close animation (InventoryDetailSheet pattern);
  // closed = no content, exactly what `visible` false renders after the slide-out.
  const canister =
    map?.canisters.find((c) => c.index === selected) ?? map?.canisters[0] ?? null;

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-semen-storage-sheet">
      {tank && map ? (
      <View style={{ gap: spacing.md }}>
        <SheetTitle>{t('inventory.semen.map.title')}</SheetTitle>
        <Text role="label" color="mutedForeground">
          {t('inventory.semen.map.subtitle', {
            name: tank.name,
            canisters: format.numberSafe(map.canisterCount),
            straws: format.numberSafe(map.placedStrawCount),
          })}
        </Text>

        {/* Physical model stated once, in words: tank → canisters → goblets → straws. */}
        <View
          style={{
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.muted,
            padding: spacing.md,
          }}
        >
          <Text role="caption" color="foreground">
            {t('inventory.semen.map.model')}
          </Text>
        </View>

        {!map.canisterCountDeclared || !map.gobletCountDeclared ? (
          <Text role="caption" color="mutedForeground">
            {t('inventory.semen.map.inferred')}
          </Text>
        ) : null}

        {map.canisterCount === 0 ? (
          <View
            testID="inventory-semen-map-empty"
            style={{
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: colors.border,
              borderRadius: radius.lg,
              padding: spacing.md,
              alignItems: 'center',
            }}
          >
            <Text role="label" color="mutedForeground">
              {map.totalBatchCount === 0 ? t('inventory.semen.map.none') : t('inventory.semen.map.noNumbers')}
            </Text>
          </View>
        ) : (
          <View style={{ gap: spacing.sm }}>
            <Text role="label" weight="semibold" color="foreground">
              {t('inventory.semen.map.canistersTitle')}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
              {map.canisters.map((slot) => (
                <CanisterChip
                  key={slot.index}
                  index={slot.index}
                  used={slot.batches.length > 0}
                  strawCount={slot.strawCount}
                  selected={slot.index === canister?.index}
                  onPress={() => setSelected(slot.index)}
                />
              ))}
            </View>
            {map.hiddenCanisterCount > 0 ? (
              <Text role="caption" color="mutedForeground">
                {t('inventory.semen.map.hidden', { count: format.numberSafe(map.hiddenCanisterCount) })}
              </Text>
            ) : null}
          </View>
        )}

        {canister ? (
          <View style={{ gap: spacing.sm }}>
            <Text role="label" weight="semibold" color="foreground">
              {t('inventory.semen.map.gobletsTitle', {
                canister: format.numberSafe(canister.index),
                count: format.numberSafe(map.gobletCount),
                used: format.numberSafe(canister.usedGobletCount),
              })}
            </Text>
            {map.gobletCount === 0 ? (
              <Text role="caption" color="mutedForeground">
                {t('inventory.semen.map.noGobletCount')}
              </Text>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                {canister.goblets.map((slot) => (
                  <GobletCell key={slot.index} canisterIndex={canister.index} slot={slot} />
                ))}
              </View>
            )}
            {canister.batches.length === 0 ? (
              <Text role="caption" color="mutedForeground">
                {t('inventory.semen.map.emptyCanister')}
              </Text>
            ) : (
              <View style={{ gap: spacing.xs }}>
                {canister.goblets
                  .flatMap((slot) => slot.batches.map((batch) => ({ batch, where: 'goblet' as const })))
                  .map(({ batch, where }) => (
                    <BatchPlacement key={`${batch.id}-g-${batch.goblet}`} batch={batch} where={where} />
                  ))}
                {canister.looseBatches.map((batch) => (
                  <BatchPlacement key={`${batch.id}-loose`} batch={batch} where="loose" />
                ))}
              </View>
            )}
          </View>
        ) : null}

        {map.unmapped.length > 0 ? (
          <View style={{ gap: spacing.xs }} testID="inventory-semen-map-unmapped">
            <Text role="label" weight="semibold" color="foreground">
              {t('inventory.semen.map.unmappedTitle', { count: format.numberSafe(map.unmapped.length) })}
            </Text>
            <Text role="caption" color="mutedForeground">
              {t('inventory.semen.map.unmappedNote')}
            </Text>
            {map.unmapped.map((batch) => (
              <BatchPlacement key={batch.id} batch={batch} where="loose" />
            ))}
          </View>
        ) : null}

        {/* Honest limitation, stated where it matters: cursor-paginated batches = loaded only. */}
        <View
          testID="inventory-semen-map-caveat"
          style={{
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.muted,
            padding: spacing.md,
            gap: spacing.sm,
          }}
        >
          <Text role="caption" color="foreground">
            {t('inventory.semen.map.loadedOnly', { count: format.numberSafe(map.totalBatchCount) })}
          </Text>
          {hasMoreBatches ? (
            <Button
              label={loadingMoreBatches ? t('inventory.loading') : t('inventory.semen.map.loadMore')}
              variant="secondary"
              size="md"
              leadingIcon="plus"
              disabled={loadingMoreBatches}
              onPress={onLoadMoreBatches}
              testID="inventory-semen-map-load-more"
            />
          ) : null}
        </View>

        <Button label={t('inventory.detail.close')} variant="primary" size="md" onPress={onClose} testID="inventory-semen-map-close" />
      </View>
      ) : null}
    </SheetModal>
  );
}
