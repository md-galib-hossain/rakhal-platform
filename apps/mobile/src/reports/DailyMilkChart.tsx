/**
 * Litres per day of one month, as thin bars. The whole chart is one large target: a tap picks the nearest day and the
 * line above says its date and figure (30 separate 48dp targets cannot fit). A day without a record is an empty slot,
 * never a zero bar. ADR-007: no shadow.
 */
import { useState } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { parseDay } from '../purchasing/purchasing-model.ts';
import { figure, type MetricValue } from './reports-model.ts';

const HEIGHT = 88;

export function DailyMilkChart({ series }: { series: readonly { day: string; value: MetricValue }[] }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);

  const litres = series.map((p) => (p.value.state === 'value' ? p.value.value : null));
  const max = Math.max(0, ...litres.map((l) => l ?? 0));
  if (max <= 0) return null;
  const best = litres.indexOf(max);
  const date = (i: number) => {
    const day = parseDay(series[i]!.day);
    return day ? format.dateSafe(day) : series[i]!.day;
  };
  const value = (i: number) => (litres[i] === null ? t('report.chart.noRecord') : figure(t, format, series[i]!.value));
  const caption =
    picked === null
      ? t('report.chart.highest', { date: date(best), value: value(best) })
      : t('report.chart.selected', { date: date(picked), value: value(picked) });
  const slot = series.length > 0 ? width / series.length : 0;
  const ticks = [0, Math.floor((series.length - 1) / 2), series.length - 1];

  return (
    <View style={{ gap: tokens.spacing.xs }}>
      <View>
        <Text role="caption" color="mutedForeground" style={{ fontWeight: '700' }}>
          {t('report.chart.title')}
        </Text>
        <Text role="caption" color="foreground" testID="report-chart-caption">
          {caption}
        </Text>
      </View>
      <PressableSurface
        testID="report-chart"
        accessibilityRole="image"
        accessibilityLabel={t('report.chart.label', {
          days: format.numberSafe(litres.filter((l) => l !== null).length),
          total: format.numberSafe(series.length),
          date: date(best),
          value: value(best),
        })}
        pressedStyle="overlay"
        onPress={(e: GestureResponderEvent) => {
          if (slot <= 0) return;
          const i = Math.floor(e.nativeEvent.locationX / slot);
          setPicked(Math.max(0, Math.min(series.length - 1, i)));
        }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ height: HEIGHT }}
      >
        <View pointerEvents="none">
          <Svg width={width} height={HEIGHT}>
            <Line x1={0} y1={HEIGHT - 0.5} x2={width} y2={HEIGHT - 0.5} stroke={colors.border} strokeWidth={1} />
            {litres.map((l, i) => {
              if (l === null || slot <= 0) return null;
              const h = l > 0 ? Math.max(2, (l / max) * (HEIGHT - 4)) : 0;
              const bar = Math.max(2, slot * 0.66);
              return (
                <Rect
                  key={series[i]!.day}
                  x={i * slot + (slot - bar) / 2}
                  y={HEIGHT - 1 - h}
                  width={bar}
                  height={h}
                  rx={2}
                  fill={picked === i ? colors.foreground : colors.primary}
                />
              );
            })}
          </Svg>
        </View>
      </PressableSurface>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {ticks.map((i) => (
          <Text key={i} role="caption" color="mutedForeground">
            {format.numberSafe(Number(series[i]!.day.slice(8, 10)))}
          </Text>
        ))}
      </View>
    </View>
  );
}
