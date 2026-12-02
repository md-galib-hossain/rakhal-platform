/**
 * AreaLineChart: reusable multi-series Area + Line chart using react-native-svg.
 *
 * - Green filled area + stroke for Income, red stroke + dots for Cost.
 * - Dashed horizontal gridlines and compact Y-axis money labels.
 * - Interactive tap-on-column selection (>= 48dp touch targets) with vertical guide
 *   and inline summary pill.
 * - Strictly zero drop shadows (ADR-007) and no literal colours (uses theme tokens).
 */
import { useCallback, useId, useMemo, useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { useFormat } from '../../i18n/useFormat.ts';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius } from '../../theme/tokens.ts';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { Text } from '../primitives/Text.tsx';

export interface AreaLineChartPoint {
  label: string;
  income: number;
  cost: number;
}

export interface AreaLineChartProps {
  data: readonly AreaLineChartPoint[];
  incomeLabel: string;
  costLabel: string;
  netLabel?: string;
  emptyText: string;
  formatMoney: (amount: number) => string;
  incomeColor?: string;
  costColor?: string;
  height?: number;
  testID?: string;
}

const DEFAULT_WIDTH = 300;
const Y_AXIS_WIDTH = 48;
const PAD_TOP = 10;
const PAD_BOTTOM = 8;
const PAD_RIGHT = 8;
const TICK_COUNT = 3;

function computeNiceMax(rawMax: number): number {
  if (rawMax <= 0) return 1000;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  let niceNormalized = 10;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 5) niceNormalized = 5;
  return niceNormalized * magnitude;
}

/**
 * Builds a smooth cubic bezier SVG path that stays monotonic in Y at extrema
 * (clamped control points) so values near zero never dip below the baseline.
 */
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

export function AreaLineChart({
  data,
  incomeLabel,
  costLabel,
  netLabel = 'Net',
  emptyText,
  formatMoney,
  incomeColor,
  costColor,
  height = 160,
  testID,
}: AreaLineChartProps) {
  const { colors } = useTheme();
  const format = useFormat();
  const gradientId = useId().replace(/:/g, '_');

  const resolvedIncomeColor = incomeColor ?? colors.primary;
  const resolvedCostColor = costColor ?? colors.destructive;

  const [containerWidth, setContainerWidth] = useState(DEFAULT_WIDTH);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (w > 0) setContainerWidth(w);
  }, []);

  const hasNonZeroData = useMemo(
    () => data.some((d) => d.income > 0 || d.cost > 0),
    [data],
  );

  const formatCompactTick = useCallback(
    (value: number): string => {
      if (value === 0) return format.moneySafe(0);
      if (value >= 1000) {
        const k = value / 1000;
        const rounded = Number.isInteger(k) ? k : Number(k.toFixed(1));
        return `৳${format.numberSafe(rounded)}k`;
      }
      return format.moneySafe(Math.round(value));
    },
    [format],
  );

  const plotWidth = Math.max(120, containerWidth - Y_AXIS_WIDTH);
  const innerHeight = Math.max(60, height - PAD_TOP - PAD_BOTTOM);
  const baselineY = PAD_TOP + innerHeight;

  const { niceMax, ticks, incomePoints, costPoints } = useMemo(() => {
    const rawMax = data.reduce((acc, d) => Math.max(acc, d.income, d.cost), 0);
    const maxVal = computeNiceMax(rawMax);
    const tickValues = Array.from({ length: TICK_COUNT + 1 }, (_, i) => (maxVal * i) / TICK_COUNT);

    const innerWidth = Math.max(40, plotWidth - PAD_RIGHT * 2);
    const stepX = data.length > 1 ? innerWidth / (data.length - 1) : 0;

    const toPoint = (index: number, value: number) => {
      const x = data.length === 1 ? PAD_RIGHT + innerWidth / 2 : PAD_RIGHT + index * stepX;
      const clamped = Math.max(0, Math.min(maxVal, value));
      const y = PAD_TOP + innerHeight - (clamped / maxVal) * innerHeight;
      return { x, y };
    };

    return {
      niceMax: maxVal,
      ticks: tickValues,
      incomePoints: data.map((d, i) => toPoint(i, d.income)),
      costPoints: data.map((d, i) => toPoint(i, d.cost)),
    };
  }, [data, plotWidth, innerHeight]);

  const activeIndex = selectedIndex !== null && selectedIndex < data.length ? selectedIndex : null;
  const selectedPoint = activeIndex !== null ? data[activeIndex] : null;

  if (!hasNonZeroData) {
    return (
      <View
        testID={testID ? `${testID}-empty` : undefined}
        style={{
          height: 120,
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
    );
  }

  const incomeLinePath = buildSmoothLinePath(incomePoints);
  const incomeAreaPath = buildAreaPath(incomePoints, baselineY);
  const costLinePath = buildSmoothLinePath(costPoints);

  return (
    <View testID={testID} onLayout={handleLayout} style={{ gap: 10 }}>
      {/* Legend + Optional Selected Summary Pill */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View
              style={{
                width: 10,
                height: 10,
                borderRadius: radius.full,
                backgroundColor: resolvedIncomeColor,
              }}
            />
            <Text role="caption" weight="semibold" color="mutedForeground">
              {incomeLabel}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View
              style={{
                width: 10,
                height: 10,
                borderRadius: radius.full,
                backgroundColor: resolvedCostColor,
              }}
            />
            <Text role="caption" weight="semibold" color="mutedForeground">
              {costLabel}
            </Text>
          </View>
        </View>

        {selectedPoint !== null && (() => {
          const net = selectedPoint.income - selectedPoint.cost;
          const netSign = net >= 0 ? '+' : '-';
          const netText = `${netSign}${formatMoney(Math.abs(net))}`;
          return (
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
                {`${selectedPoint.label}: ${incomeLabel} ${formatMoney(selectedPoint.income)} · ${costLabel} ${formatMoney(selectedPoint.cost)} · ${netLabel}: ${netText}`}
              </Text>
            </View>
          );
        })()}
      </View>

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
              {formatCompactTick(tickVal)}
            </Text>
          ))}
        </View>

        {/* SVG Plot + Touch Overlay */}
        <View style={{ flex: 1, height, position: 'relative' }}>
          <Svg width={plotWidth} height={height}>
            <Defs>
              <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={resolvedIncomeColor} stopOpacity={0.28} />
                <Stop offset="100%" stopColor={resolvedIncomeColor} stopOpacity={0.02} />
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

            {/* Vertical guide line for selected point */}
            {activeIndex !== null && incomePoints[activeIndex] && (
              <Line
                x1={incomePoints[activeIndex].x}
                y1={PAD_TOP}
                x2={incomePoints[activeIndex].x}
                y2={baselineY}
                stroke={colors.mutedForeground}
                strokeWidth={1}
                strokeDasharray="3,3"
              />
            )}

            {/* Income area & line */}
            {incomeAreaPath !== '' && <Path d={incomeAreaPath} fill={`url(#${gradientId})`} />}
            {incomeLinePath !== '' && (
              <Path
                d={incomeLinePath}
                fill="none"
                stroke={resolvedIncomeColor}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Cost line */}
            {costLinePath !== '' && (
              <Path
                d={costLinePath}
                fill="none"
                stroke={resolvedCostColor}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Data dots */}
            {incomePoints.map((pt, i) => {
              const isSelected = activeIndex === i;
              return (
                <Circle
                  key={`inc-dot-${i}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 5 : 3}
                  fill={isSelected ? resolvedIncomeColor : colors.card}
                  stroke={isSelected ? colors.card : resolvedIncomeColor}
                  strokeWidth={2}
                />
              );
            })}

            {costPoints.map((pt, i) => {
              const isSelected = activeIndex === i;
              return (
                <Circle
                  key={`cost-dot-${i}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 5 : 3}
                  fill={isSelected ? resolvedCostColor : colors.card}
                  stroke={isSelected ? colors.card : resolvedCostColor}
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
            {data.map((point, index) => {
              const isSelected = activeIndex === index;
              const pointNet = point.income - point.cost;
              const pointNetText = `${pointNet >= 0 ? '+' : '-'}${formatMoney(Math.abs(pointNet))}`;
              return (
                <PressableSurface
                  key={`col-${point.label}-${index}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${point.label}: ${incomeLabel} ${formatMoney(point.income)}, ${costLabel} ${formatMoney(point.cost)}, ${netLabel} ${pointNetText}`}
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

      {/* X-Axis Month Labels */}
      <View
        style={{
          marginLeft: Y_AXIS_WIDTH,
          flexDirection: 'row',
          justifyContent: data.length === 1 ? 'center' : 'space-between',
          paddingHorizontal: PAD_RIGHT,
        }}
      >
        {data.map((point, index) => {
          const isSelected = activeIndex === index;
          return (
            <Text
              key={`x-label-${point.label}-${index}`}
              role="caption"
              color={isSelected ? 'foreground' : 'mutedForeground'}
              weight={isSelected ? 'semibold' : 'regular'}
              style={{ fontSize: 11, textAlign: 'center' }}
              numberOfLines={1}
            >
              {point.label}
            </Text>
          );
        })}
      </View>
    </View>
  );
}
