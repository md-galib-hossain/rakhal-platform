/**
 * The four Finance sections as one segmented row that fits the width (same look as the Inventory switcher). Segments
 * share the free space in proportion to their labels, so nothing is cut or scrolled away at 360dp; at large system font
 * they wrap two per row. No numberOfLines on the scaled layout: a label wraps rather than clips.
 */
import { View, useWindowDimensions } from 'react-native';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { Text } from '../components/primitives/Text.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';

export function FinanceTabs<K extends string>({
  options,
  selected,
  onSelect,
  accessibilityLabel,
}: {
  options: readonly { key: K; label: string }[];
  selected: K;
  onSelect: (key: K) => void;
  accessibilityLabel: string;
}) {
  const { colors, tokens } = useTheme();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  return (
    <View
      testID="finance-tabs"
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={{ flexDirection: 'row', flexWrap: stacked ? 'wrap' : 'nowrap', gap: 3, padding: 3, borderRadius: tokens.radius.md, backgroundColor: colors.muted }}
    >
      {options.map((o) => {
        const on = o.key === selected;
        return (
          <PressableSurface
            // Keyed by selection so the label is measured again at its new weight (the FilterChips Bangla trap).
            key={`${o.key}:${on ? 'on' : 'off'}`}
            accessibilityRole="tab"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            pressedStyle="overlay"
            onPress={() => onSelect(o.key)}
            testID={`finance-tab-${o.key}`}
            style={{
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: stacked ? '45%' : 'auto',
              minHeight: tokens.touchTarget.min,
              paddingHorizontal: 2,
              paddingVertical: 6,
              borderRadius: tokens.radius.md - 2,
              borderWidth: 1,
              borderColor: on ? colors.border : 'transparent',
              backgroundColor: on ? colors.card : 'transparent',
              justifyContent: 'center',
            }}
          >
            <Text
              role="label"
              color={on ? 'foreground' : 'mutedForeground'}
              style={{ alignSelf: 'stretch', textAlign: 'center', fontSize: 13, fontWeight: on ? '700' : '500' }}
            >
              {o.label}
            </Text>
          </PressableSurface>
        );
      })}
    </View>
  );
}
