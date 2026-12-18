/**
 * Tasks KPI row (WP12, T2): three tiles in the Animal page's `CattleHighlightsBar` anatomy (tinted icon tile, label,
 * big figure; 1px border, no shadow). Overdue and Due today are buttons (Overdue opens that tab, Due today toggles the
 * today range); the late-completion rate is read only. Figures count up from 0 when they first load and between old and
 * new values after (LESSONS "Values move"). Figures show "–" until the first page has loaded and are
 * farm-wide (`meta.highlights`). At font scale >= 1.3 the tiles stack as full-width rows so labels never break.
 */
import type { ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { CalendarClockIcon } from '../cattle/CattleIcons.tsx';
import type { TaskHighlights } from './tasks-model.ts';

export interface TasksKpiRowProps {
  highlights: TaskHighlights | null;
  overdueSelected: boolean;
  dueTodaySelected: boolean;
  onOverdue: () => void;
  onDueToday: () => void;
}

interface TileProps {
  testID: string;
  label: string;
  /** null until the first page has loaded: shows "–". */
  value: number | null;
  /** Builds the whole shown string from the (stepping) number, e.g. `13%`, in the user's digits. */
  formatValue: (n: number) => string;
  tint: 'destructiveTint' | 'warningTint' | 'infoTint';
  valueColor: 'destructiveText' | 'foreground';
  icon: ReactNode;
  selected?: boolean;
  onPress?: () => void;
  stacked: boolean;
  accessibilityLabel: string;
}

function Tile({
  testID,
  label,
  value,
  formatValue,
  tint,
  valueColor,
  icon,
  selected = false,
  onPress,
  stacked,
  accessibilityLabel,
}: TileProps) {
  const { colors, tokens } = useTheme();
  const body = (
    <>
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: tokens.radius.sm,
          backgroundColor: colors[tint],
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {icon}
      </View>
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: stacked ? 'row' : 'column',
          alignItems: stacked ? 'center' : 'flex-start',
        }}
      >
        <Text
          role="caption"
          color="mutedForeground"
          numberOfLines={stacked ? 2 : 1}
          style={{ fontWeight: '600', flexShrink: 1, flex: stacked ? 1 : undefined }}
        >
          {label}
        </Text>
        {value === null ? (
          <Text role="title" color={valueColor} style={{ fontWeight: '800', fontSize: 22, lineHeight: 28 }} testID={`${testID}-value`}>
            –
          </Text>
        ) : (
          <AnimatedNumber
            role="title"
            color={valueColor}
            style={{ fontWeight: '800', fontSize: 22, lineHeight: 28 }}
            testID={`${testID}-value`}
            value={value}
            digits={0}
            format={formatValue}
            fromZero
          />
        )}
      </View>
    </>
  );
  const style = {
    flex: stacked ? undefined : 1,
    minWidth: 0,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: tokens.spacing.sm,
    minHeight: 64,
    padding: tokens.spacing.sm,
    borderRadius: tokens.radius.md,
    borderWidth: 1,
    borderColor: selected ? colors.primaryEdge : colors.border,
    backgroundColor: selected ? colors.successTint : colors.card,
  };
  if (!onPress) {
    return (
      <View testID={testID} accessible accessibilityLabel={accessibilityLabel} style={style}>
        {body}
      </View>
    );
  }
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel}
      pressedStyle="overlay"
      onPress={onPress}
      testID={testID}
      style={style}
    >
      {body}
    </PressableSurface>
  );
}

export function TasksKpiRow({ highlights, overdueSelected, dueTodaySelected, onOverdue, onDueToday }: TasksKpiRowProps) {
  const { tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.3;

  const overdue = highlights ? highlights.overdue : null;
  const dueToday = highlights ? highlights.dueToday : null;
  const late = highlights ? Math.round(highlights.lateCompletionRatePct) : null;
  const num = (n: number) => format.numberSafe(n);
  const pct = (n: number) => `${format.numberSafe(n)}%`;
  const said = (v: number | null, f: (n: number) => string) => (v === null ? '–' : f(v));

  return (
    <View style={{ flexDirection: stacked ? 'column' : 'row', gap: tokens.spacing.xs + 2 }} testID="tasks-kpis">
      <Tile
        testID="tasks-kpi-overdue"
        label={t('tasks.kpi.overdue')}
        value={overdue}
        formatValue={num}
        tint="destructiveTint"
        valueColor="destructiveText"
        icon={<Glyph name="exclamation" size={16} color="destructiveText" />}
        selected={overdueSelected}
        onPress={onOverdue}
        stacked={stacked}
        accessibilityLabel={`${t('tasks.kpi.overdue')}, ${said(overdue, num)}`}
      />
      <Tile
        testID="tasks-due-today"
        label={t('tasks.highlight.dueToday')}
        value={dueToday}
        formatValue={num}
        tint="warningTint"
        valueColor="foreground"
        icon={<CalendarClockIcon size={16} />}
        selected={dueTodaySelected}
        onPress={onDueToday}
        stacked={stacked}
        accessibilityLabel={`${t('tasks.highlight.dueToday')}, ${said(dueToday, num)}`}
      />
      <Tile
        testID="tasks-late-rate"
        label={t('tasks.highlight.lateRate')}
        value={late}
        formatValue={pct}
        tint="infoTint"
        valueColor="foreground"
        icon={
          <Text role="label" color="infoText" style={{ fontWeight: '800' }}>
            %
          </Text>
        }
        stacked={stacked}
        accessibilityLabel={`${t('tasks.highlight.lateRate')}, ${said(late, pct)}`}
      />
    </View>
  );
}
