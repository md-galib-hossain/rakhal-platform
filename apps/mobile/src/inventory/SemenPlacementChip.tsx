/**
 * `PlacementChip` — the batch card's "Canister C2 · Goblet G5" marker (icon + word, not KV text).
 * The tank → canister → goblet → straw view itself lives in `SemenTankTree.tsx`.
 *
 * Rules honoured: no shadows (ADR-007), colour never the only signal, Bangla and English both wrap.
 */
import { View } from 'react-native';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing } from '../theme/tokens.ts';
import { CanisterMark, GobletMark } from './InventoryVisuals.tsx';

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
