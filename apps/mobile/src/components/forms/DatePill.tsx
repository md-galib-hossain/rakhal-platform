/**
 * DatePill: the compact date trigger the Milk screen uses (calendar tile + the formatted day). Tapping opens the
 * caller's date picker sheet. Same border, fill and radius as `SearchField` so the two sit side by side.
 */
import { CalendarIcon } from '../../cattle/CattleIcons.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { Text } from '../primitives/Text.tsx';

export interface DatePillProps {
  /** The day, already formatted for the locale. */
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}

export function DatePill({ label, accessibilityLabel, onPress, disabled = false, testID }: DatePillProps) {
  const { colors, tokens } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      pressedStyle="overlay"
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.spacing.xs,
        height: tokens.touchTarget.min,
        paddingHorizontal: tokens.spacing.sm,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      <CalendarIcon size={18} color={colors.primary} />
      <Text role="caption" weight="semibold" color="foreground" numberOfLines={1} style={{ fontSize: 13 }}>
        {label}
      </Text>
    </PressableSurface>
  );
}
