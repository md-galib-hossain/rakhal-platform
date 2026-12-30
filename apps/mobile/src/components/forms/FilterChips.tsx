/**
 * FilterChips: the horizontal category pills of the Animal list (selected = `primary` fill, optional count badge),
 * made generic so other lists show filters the same way. Selection is owned by the caller. 38dp pill inside a 48dp
 * hit area (hitSlop), no wrapping, scrolls sideways.
 */
import { ScrollView, View } from 'react-native';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { Text } from '../primitives/Text.tsx';

export interface FilterChipOption<K extends string> {
  key: K;
  label: string;
  /** Shown in a small badge when given. */
  count?: string;
  testID?: string;
}

export interface FilterChipsProps<K extends string> {
  options: readonly FilterChipOption<K>[];
  selected: K;
  onSelect: (key: K) => void;
  accessibilityLabel: string;
  testID?: string;
}

export function FilterChips<K extends string>({ options, selected, onSelect, accessibilityLabel, testID }: FilterChipsProps<K>) {
  const { colors, tokens } = useTheme();
  return (
    <ScrollView
      horizontal
      style={{ flexGrow: 0 }}
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={accessibilityLabel}
      contentContainerStyle={{ gap: tokens.spacing.xs, paddingVertical: 2 }}
      keyboardShouldPersistTaps="handled"
      testID={testID}
    >
      {options.map((o) => {
        const on = o.key === selected;
        return (
          <PressableSurface
            // Keyed by selection so a chip that loses (or gains) selection remounts and re-measures. Without it the chip kept
            // its selected width while the label re-rendered at the other weight and Android drew only the first word
            // (Bangla "ফিড প্ল্যান" showed as "ফিড" at 200% font).
            key={`${o.key}:${on ? 'on' : 'off'}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.count !== undefined ? `${o.label}, ${o.count}` : o.label}
            pressedStyle="overlay"
            onPress={() => onSelect(o.key)}
            testID={o.testID}
            hitSlop={tokens.spacing.xs}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 14,
              paddingVertical: 7,
              minHeight: 38,
              borderRadius: tokens.radius.full,
              borderWidth: 1,
              borderColor: on ? colors.primary : colors.border,
              backgroundColor: on ? colors.primary : colors.card,
            }}
          >
            <Text
              role="caption"
              // A chip never wraps. Without this Android can paint a Bangla label from a stale wrapped layout: the chip is
              // full width but the last word sits on a hidden second line ("নজর দিন" showed as "নজর").
              numberOfLines={1}
              style={{ fontSize: 12,fontWeight: on ? '700' : '600', color: on ? colors.primaryForeground : colors.foreground }}
            >
              {o.label}
            </Text>
            {o.count !== undefined ? (
              <View
                style={{
                  paddingHorizontal: 6,
                  paddingVertical: 1,
                  borderRadius: tokens.radius.full,
                  backgroundColor: on ? colors.card : colors.muted,
                }}
              >
                <Text
                  role="caption"
                  style={{ fontSize: 10, fontWeight: '700', color: on ? colors.primary : colors.mutedForeground }}
                >
                  {o.count}
                </Text>
              </View>
            ) : null}
          </PressableSurface>
        );
      })}
    </ScrollView>
  );
}
