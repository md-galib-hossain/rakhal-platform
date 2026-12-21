/**
 * Purchasing KPI tiles (T-20261221-galib-02): label + big figure in the Tasks tile anatomy (1px border, no shadow).
 * Two per row; one per row from font scale 1.3 so a money figure never clips. Figures show "–" until the first load
 * and count up (LESSONS "Values move"). Colour is never the only signal: the tile always carries its label.
 */
import { View, useWindowDimensions } from 'react-native';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';

export interface KpiTile {
  key: string;
  label: string;
  /** null until the first load: shows "–". */
  value: number | null;
  /** Builds the whole shown string from the (stepping) number: money or count in the user's digits. */
  format: (n: number) => string;
  /** Owed money reads in the destructive text colour. */
  tone?: 'default' | 'owed';
}

export function PurchasingKpiRow({ tiles, testID }: { tiles: readonly KpiTile[]; testID: string }) {
  const { colors, tokens } = useTheme();
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.3;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs + 2 }} testID={testID}>
      {tiles.map((tile) => {
        const color = tile.tone === 'owed' && (tile.value ?? 0) > 0 ? 'destructiveText' : 'foreground';
        return (
          <View
            key={tile.key}
            testID={`${testID}-${tile.key}`}
            accessible
            accessibilityLabel={`${tile.label}, ${tile.value === null ? '–' : tile.format(tile.value)}`}
            style={{
              flexBasis: stacked ? '100%' : '48%',
              flexGrow: 1,
              minWidth: 0,
              gap: 2,
              minHeight: 64,
              padding: tokens.spacing.sm,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              justifyContent: 'center',
            }}
          >
            <Text role="caption" color="mutedForeground" numberOfLines={2} style={{ fontWeight: '600' }}>
              {tile.label}
            </Text>
            {tile.value === null ? (
              <Text role="title" color={color} style={{ fontWeight: '800', fontSize: 20, lineHeight: 26 }} testID={`${testID}-${tile.key}-value`}>
                –
              </Text>
            ) : (
              <AnimatedNumber
                role="title"
                color={color}
                style={{ fontWeight: '800', fontSize: 20, lineHeight: 26 }}
                testID={`${testID}-${tile.key}-value`}
                value={tile.value}
                digits={2}
                format={tile.format}
                fromZero
              />
            )}
          </View>
        );
      })}
    </View>
  );
}
