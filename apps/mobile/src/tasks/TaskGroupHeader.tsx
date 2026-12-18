/**
 * Sticky group header of the Tasks list: a glyph, the group name and a count pill (Overdue / Today / Tomorrow /
 * Next 7 days / Later, or a day on the Done tab). The Overdue header carries the "!" glyph and the destructive text
 * colour, so the meaning is never colour alone. The label has `flex: 1` so short Bangla words are not clipped.
 * Card fill so rows scrolling under it do not show through. No shadow.
 */
import { View } from 'react-native';
import { Glyph } from '../components/internal/Glyph.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { CalendarClockIcon } from '../cattle/CattleIcons.tsx';

export interface TaskGroupHeaderProps {
  label: string;
  count: string;
  overdue?: boolean;
  testID?: string;
}

export function TaskGroupHeader({ label, count, overdue = false, testID }: TaskGroupHeaderProps) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityRole="header"
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.spacing.xs + 2,
        minHeight: 36,
        paddingHorizontal: tokens.spacing.md,
        paddingTop: tokens.spacing.sm,
        paddingBottom: tokens.spacing.xs,
        backgroundColor: colors.card,
      }}
    >
      {overdue ? (
        <Glyph name="exclamation" size={16} color="destructiveText" />
      ) : (
        <CalendarClockIcon size={15} color={colors.mutedForeground} />
      )}
      <Text role="label" weight="semibold" color={overdue ? 'destructiveText' : 'foreground'} style={{ flex: 1 }}>
        {label}
      </Text>
      <View
        style={{
          minWidth: 24,
          paddingHorizontal: 8,
          paddingVertical: 1,
          borderRadius: tokens.radius.full,
          backgroundColor: colors.muted,
          alignItems: 'center',
        }}
      >
        <Text role="caption" color="foreground" style={{ fontWeight: '700' }}>
          {count}
        </Text>
      </View>
    </View>
  );
}
