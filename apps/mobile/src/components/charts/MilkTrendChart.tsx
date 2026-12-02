/**
 * MilkTrendChart: 7-day Area + Line chart for cattle milk production using react-native-svg.
 *
 * - Soft gradient area fill + crisp stroke (colors.info by default), circular data point dots.
 * - Optional dashed horizontal 7-day average reference line when avgYield > 0.
 * - Subtle dashed horizontal gridlines + compact Y-axis litre labels and X-axis day labels
 *   respecting locale digit settings (en / bn).
 * - Interactive tap-on-day selection (>= 48dp touch targets) with vertical guide and inline
 *   summary pill.
 * - Strictly zero drop shadows (ADR-007) and no literal colours (uses theme tokens).
 */
import { useCallback, useId, useMemo, useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { parseLocalDayMs, type MilkDayPoint } from '../../cattle/cattle-detail-model.ts';
import { useFormat } from '../../i18n/useFormat.ts';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius } from '../../theme/tokens.ts';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { Text } from '../primitives/Text.tsx';

export interface MilkTrendChartProps {
  days: readonly MilkDayPoint[];
  avgYield: number | null;
  avgLabel: string;
  unitLabel: string;
  emptyText: string;
  color?: string;
  height?: number;
  testID?: string;
}

const DEFAULT_WIDTH = 300;
const Y_AXIS_WIDTH = 40;
const PAD_TOP = 10;
const PAD_BOTTOM = 8;
const PAD_RIGHT = 8;
const TICK_COUNT = 2;

function computeNiceLitreMax(rawMax: number): number {
  if (rawMax <= 0) return 10;
  if (rawMax <= 2) return 2;
  if (rawMax <= 5) return 5;
  if (rawMax <= 10) return 10;
  const step = rawMax <= 25 ? 5 : 10;
  return Math.ceil(rawMax / step) * step;
}

function buildSmoothLinePath(points: readonly { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = (p0.x + p1.x) / 2;
    d += ` C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function buildAreaPath(points: readonly { x: number; y: number }[], baselineY: number): string {
  if (points.length === 0) return '';
  const line = buildSmoothLinePath(points);
  const last = points[points.length - 1];
  const first = points[0];
  return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
}

export function MilkTrendChart({
  days,
  avgYield,
  avgLabel,
  unitLabel,
  emptyText,
  color,
  height = 140,
  testID,
}: MilkTrendChartProps) {
  const { colors } = useTheme();
  const format = useFormat();
  const gradientId = useId().replace(/:/g, '_');
  const resolvedColor = color ?? colors.info;

  const [containerWidth, setContainerWidth] = useState(DEFAULT_WIDTH);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (w > 0) setContainerWidth(w);
  }, []);

  const hasNonZeroData = useMemo(() => days.some((d) => d.totalL > 0), [days]);

  const plotWidth = Math.max(120, containerWidth - Y_AXIS_WIDTH);
  const innerHeight = Math.max(60, height - PAD_TOP - PAD_BOTTOM);
  const baselineY = PAD_TOP + innerHeight;

  const { niceMax, ticks, points, avgY } = useMemo(() => {
    const maxDay = days.reduce((acc, d) => Math.max(acc, d.totalL), 0);
    const rawMax = Math.max(maxDay, avgYield ?? 0);
    const maxVal = computeNiceLitreMax(rawMax);
    const tickValues = Array.from({ length: TICK_COUNT + 1 }, (_, i) => (maxVal * i) / TICK_COUNT);

    const innerWidth = Math.max(40, plotWidth - PAD_RIGHT * 2);
    const stepX = days.length > 1 ? innerWidth / (days.length - 1) : 0;

    const toPoint = (index: number, value: number) => {
      const x = days.length === 1 ? PAD_RIGHT + innerWidth / 2 : PAD_RIGHT + index * stepX;
      const clamped = Math.max(0, Math.min(maxVal, value));
      const y = PAD_TOP + innerHeight - (clamped / maxVal) * innerHeight;
      return { x, y };
    };

    const resolvedAvgY =
      avgYield != null && avgYield > 0
        ? PAD_TOP + innerHeight - (Math.min(maxVal, avgYield) / maxVal) * innerHeight
        : null;

    return {
      niceMax: maxVal,
      ticks: tickValues,
      points: days.map((d, i) => toPoint(i, d.totalL)),
      avgY: resolvedAvgY,
    };
  }, [days, avgYield, plotWidth, innerHeight]);

  const formatYTick = useCallback(
    (val: number): string => {
      const formatted = format.numberSafe(val, { fractionDigits: Number.isInteger(val) ? 0 : 1 });
      return val === 0 ? formatted : `${formatted} ${unitLabel}`;
    },
    [format, unitLabel],
  );

  const formatDayNumber = useCallback(
    (isoDate: string): string => {
      const dayNum = Number(isoDate.slice(8, 10));
      if (!Number.isFinite(dayNum) || dayNum <= 0) return isoDate.slice(8, 10);
      return format.numberSafe(dayNum);
    },
    [format],
  );

  const activeIndex = selectedIndex !== null && selectedIndex < days.length ? selectedIndex : null;
  const selectedPoint = activeIndex !== null ? days[activeIndex] : null;

  if (!hasNonZeroData) {
    return (
      <View testID={testID}>
        <View
          testID={testID ? `${testID}-empty` : undefined}
          style={{
            height: 112,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.muted,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 16,
          }}
        >
          <Text role="body" color="mutedForeground" style={{ textAlign: 'center' }}>
            {emptyText}
          </Text>
        </View>
      </View>
    );
  }

  const linePath = buildSmoothLinePath(points);
  const areaPath = buildAreaPath(points, baselineY);
  const showMetaRow = (avgY !== null && avgYield != null) || selectedPoint !== null;

  return (
    <View testID={testID} onLayout={handleLayout} style={{ gap: 8 }}>
      {showMetaRow ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            minHeight: 26,
          }}
        >
          {avgY !== null && avgYield != null ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View
                style={{
                  width: 14,
                  height: 0,
                  borderTopWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: colors.primary,
                }}
              />
              <Text role="caption" weight="semibold" color="mutedForeground">
                {`${avgLabel} (${format.numberSafe(avgYield, { fractionDigits: 1 })} ${unitLabel})`}
              </Text>
            </View>
          ) : (
            <View />
          )}

          {selectedPoint !== null ? (
            <View
              testID={testID ? `${testID}-selected-pill` : undefined}
              style={{
                backgroundColor: colors.muted,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: radius.md,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <Text role="caption" weight="semibold" color="foreground">
                {`${format.dateSafe(parseLocalDayMs(selectedPoint.date), 'short')} · ${format.numberSafe(selectedPoint.totalL, { fractionDigits: 1 })} ${unitLabel}`}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Chart Area: Y-Axis + SVG + Interactive Touch Columns */}
      <View style={{ flexDirection: 'row', alignItems: 'stretch', height }}>
        {/* Y-Axis Labels */}
        <View
          style={{
            width: Y_AXIS_WIDTH,
            height,
            justifyContent: 'space-between',
            paddingTop: PAD_TOP - 6,
            paddingBottom: PAD_BOTTOM - 6,
            paddingRight: 6,
          }}
        >
          {[...ticks].reverse().map((tickVal, idx) => (
            <Text
              key={`y-tick-${idx}`}
              role="caption"
              color="mutedForeground"
              style={{ textAlign: 'right', fontSize: 11 }}
              numberOfLines={1}
            >
              {formatYTick(tickVal)}
            </Text>
          ))}
        </View>

        {/* SVG Plot + Touch Overlay */}
        <View style={{ flex: 1, height, position: 'relative' }}>
          <Svg width={plotWidth} height={height}>
            <Defs>
              <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={resolvedColor} stopOpacity={0.28} />
                <Stop offset="100%" stopColor={resolvedColor} stopOpacity={0.02} />
              </LinearGradient>
            </Defs>

            {/* Horizontal dashed gridlines */}
            {ticks.map((tickVal, idx) => {
              const y = PAD_TOP + innerHeight - (tickVal / niceMax) * innerHeight;
              return (
                <Line
                  key={`grid-${idx}`}
                  x1={PAD_RIGHT}
                  y1={y}
                  x2={plotWidth - PAD_RIGHT}
                  y2={y}
                  stroke={colors.border}
                  strokeWidth={1}
                  strokeDasharray="4,4"
                />
              );
            })}

            {/* 7-day average dashed reference line */}
            {avgY !== null ? (
              <Line
                x1={PAD_RIGHT}
                y1={avgY}
                x2={plotWidth - PAD_RIGHT}
                y2={avgY}
                stroke={colors.primary}
                strokeWidth={1.5}
                strokeDasharray="4,4"
              />
            ) : null}

            {/* Vertical guide line for selected day */}
            {activeIndex !== null && points[activeIndex] ? (
              <Line
                x1={points[activeIndex].x}
                y1={PAD_TOP}
                x2={points[activeIndex].x}
                y2={baselineY}
                stroke={colors.mutedForeground}
                strokeWidth={1}
                strokeDasharray="3,3"
              />
            ) : null}

            {/* Area & line */}
            {areaPath !== '' ? <Path d={areaPath} fill={`url(#${gradientId})`} /> : null}
            {linePath !== '' ? (
              <Path
                d={linePath}
                fill="none"
                stroke={resolvedColor}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}

            {/* Data point dots */}
            {points.map((pt, i) => {
              const isSelected = activeIndex === i;
              return (
                <Circle
                  key={`milk-dot-${i}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 5 : 3.5}
                  fill={isSelected ? resolvedColor : colors.card}
                  stroke={isSelected ? colors.card : resolvedColor}
                  strokeWidth={2}
                />
              );
            })}
          </Svg>

          {/* Interactive Touch Columns (>= 48dp height) */}
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              flexDirection: 'row',
            }}
          >
            {days.map((point, index) => {
              const isSelected = activeIndex === index;
              const dateLabel = format.dateSafe(parseLocalDayMs(point.date), 'short');
              const yieldLabel = `${format.numberSafe(point.totalL, { fractionDigits: 1 })} ${unitLabel}`;
              return (
                <PressableSurface
                  key={`col-${point.date}-${index}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${dateLabel}: ${yieldLabel}`}
                  pressedStyle="overlay"
                  testID={testID ? `${testID}-point-${index}` : undefined}
                  onPress={() => setSelectedIndex((prev) => (prev === index ? null : index))}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    height: '100%',
                  }}
                />
              );
            })}
          </View>
        </View>
      </View>

      {/* X-Axis Day Labels */}
      <View
        style={{
          marginLeft: Y_AXIS_WIDTH,
          flexDirection: 'row',
          justifyContent: days.length === 1 ? 'center' : 'space-between',
          paddingHorizontal: PAD_RIGHT,
        }}
      >
        {days.map((point, index) => {
          const isSelected = activeIndex === index;
          return (
            <Text
              key={`x-label-${point.date}-${index}`}
              role="caption"
              color={isSelected ? 'foreground' : 'mutedForeground'}
              weight={isSelected ? 'semibold' : 'regular'}
              style={{ fontSize: 11, textAlign: 'center' }}
              numberOfLines={1}
            >
              {formatDayNumber(point.date)}
            </Text>
          );
        })}
      </View>
    </View>
  );
}
