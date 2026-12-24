/**
 * Shared pieces of the money lists (Sales, Finance): a day-grouped bordered row list, a titled bordered section and a
 * labelled share bar. Moved out of SalesScreen so both screens look the same. ADR-007: 1px border, no shadow.
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { todayIso } from '../../cattle/cattle-detail-model.ts';
import { useFormat } from '../../i18n/useFormat.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { addDays, parseDay } from '../../purchasing/purchasing-model.ts';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { Text } from '../primitives/Text.tsx';

/** Rows of one day are drawn as one bordered group: the first and last row round the corners. */
export function GroupRow({ children, label, first, last, onPress, testID }: { children: ReactNode; label: string; first: boolean; last: boolean; onPress: () => void; testID: string }) {
  const { colors, tokens } = useTheme();
  const top = first ? tokens.radius.md : 0;
  const bottom = last ? tokens.radius.md : 0;
  return (
    <View style={{ paddingHorizontal: tokens.spacing.md }}>
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={label}
        pressedStyle="overlay"
        onPress={onPress}
        testID={testID}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.spacing.sm,
          minHeight: 64,
          paddingHorizontal: tokens.spacing.sm,
          paddingVertical: tokens.spacing.sm,
          borderWidth: 1,
          borderTopWidth: first ? 1 : 0,
          borderColor: colors.border,
          borderTopLeftRadius: top,
          borderTopRightRadius: top,
          borderBottomLeftRadius: bottom,
          borderBottomRightRadius: bottom,
          backgroundColor: colors.card,
        }}
      >
        {children}
      </PressableSurface>
    </View>
  );
}

export function DayHeader({ day }: { day: string }) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const format = useFormat();
  const today = todayIso();
  const date = parseDay(day);
  const text = day === today ? t('tasks.create.dueToday') : day === addDays(today, -1) ? t('purchasing.date.yesterday') : date ? format.dateSafe(date) : day;
  return (
    <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, paddingBottom: tokens.spacing.xs }}>
      <Text role="caption" color="mutedForeground" style={{ fontWeight: '700' }} accessibilityRole="header">
        {text}
      </Text>
    </View>
  );
}

export function Section({ title, children, testID }: { title: string; children: ReactNode; testID: string }) {
  const { colors, tokens } = useTheme();
  return (
    <View style={{ gap: tokens.spacing.xs, padding: tokens.spacing.sm, borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }} testID={testID}>
      <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** One horizontal bar: caption left, figure right, a filled track under them (width = share of the biggest). */
export function BarLine({ label, value, fraction, testID }: { label: string; value: string; fraction: number; testID?: string }) {
  const { colors, tokens } = useTheme();
  return (
    <View accessible accessibilityLabel={`${label}, ${value}`} style={{ gap: 2 }} testID={testID}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text role="caption" color="mutedForeground" style={{ flexGrow: 1, flexShrink: 1 }}>
          {label}
        </Text>
        <Text role="caption" color="foreground" style={{ fontWeight: '600', flexShrink: 0 }}>
          {value}
        </Text>
      </View>
      <View style={{ height: 6, borderRadius: tokens.radius.full, backgroundColor: colors.muted, overflow: 'hidden' }}>
        <View style={{ height: 6, width: `${Math.round(fraction * 100)}%`, borderRadius: tokens.radius.full, backgroundColor: colors.primary }} />
      </View>
    </View>
  );
}
