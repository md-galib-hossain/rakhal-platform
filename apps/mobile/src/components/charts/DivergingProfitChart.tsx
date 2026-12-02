/**
 * DivergingProfitChart: 6-month diverging Net Profit bar chart using react-native-svg.
 *
 * - Asymmetric scale [min(0, minNet), max(0, maxNet)]: all-positive uses full height upward
 *   from bottom ৳0, all-negative uses full height downward from top ৳0, mixed splits at
 *   proportional zeroY.
 * - Positive bars (net > 0) grow upward from zeroY in colors.primary with rounded top corners.
 * - Negative bars (net < 0) grow downward from zeroY in colors.destructive with rounded bottom corners.
 * - True break-even (net === 0 && (income > 0 || cost > 0)) renders a 2dp neutral tick on zeroY.
 * - Interactive tap columns (>= 48dp height) toggle selection with column highlight + focusRing,
 *   dimming non-selected bars to 0.4 and rendering an inline bordered summary pill.
 * - Strictly zero drop shadows (ADR-007) and no literal colours (uses theme tokens).
 */
import { useCallback, useMemo, useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';
import { useFormat } from '../../i18n/useFormat.ts';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius } from '../../theme/tokens.ts';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { Text } from '../primitives/Text.tsx';

export interface DivergingProfitPoint {
  month: string;
  label: string;
  income: number;
  cost: number;
}

export interface DivergingProfitChartProps {
  data: readonly DivergingProfitPoint[];
  incomeLabel: string;
  costLabel: string;
  netLabel?: string;
  marginLabel?: string;
  emptyText: string;
  formatMoney: (amount: number) => string;
  height?: number;
  testID?: string;
}

const DEFAULT_WIDTH = 300;
const Y_AXIS_WIDTH = 48;
const PAD_TOP = 10;
const PAD_BOTTOM = 8;
const PAD_RIGHT = 8;
const MIN_BAR_HEIGHT = 2;
const BAR_RADIUS = 4;

function roundedTopRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rad = Math.min(r, h / 2, w / 2);
  if (rad <= 0) {
    return `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
  }
  return [
    `M ${x} ${y + h}`,
    `L ${x} ${y + rad}`,
    `Q ${x} ${y} ${x + rad} ${y}`,
    `L ${x + w - rad} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + rad}`,
    `L ${x + w} ${y + h}`,
    'Z',
  ].join(' ');
}

function roundedBottomRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rad = Math.min(r, h / 2, w / 2);
  if (rad <= 0) {
    return `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
  }
  return [
    `M ${x} ${y}`,
    `L ${x + w} ${y}`,
    `L ${x + w} ${y + h - rad}`,
    `Q ${x + w} ${y + h} ${x + w - rad} ${y + h}`,
    `L ${x + rad} ${y + h}`,
    `Q ${x} ${y + h} ${x} ${y + h - rad}`,
    'Z',
  ].join(' ');
}

function formatSignedNet(net: number, formatMoney: (amount: number) => string): string {
  if (net > 0) return `+${formatMoney(net)}`;
  if (net < 0) return `-${formatMoney(Math.abs(net))}`;
  return formatMoney(0);
}

export function DivergingProfitChart({
  data,
  incomeLabel,
  costLabel,
  netLabel = 'Net',
  marginLabel = 'Margin',
  emptyText,
  formatMoney,
  height = 160,
  testID,
}: DivergingProfitChartProps) {
  const { colors } = useTheme();
  const format = useFormat();

  const [containerWidth, setContainerWidth] = useState(DEFAULT_WIDTH);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (w > 0) setContainerWidth(w);
  }, []);

  const hasNonZeroData = useMemo(
    () => data.some((d) => d.income !== 0 || d.cost !== 0),
    [data],
  );

  const formatCompactTick = useCallback(
    (value: number): string => {
      if (value === 0) return format.moneySafe(0);
      const sign = value < 0 ? '-' : '';
      const abs = Math.abs(value);
      if (abs >= 1000) {
        const k = abs / 1000;
        const rounded = Number.isInteger(k) ? k : Number(k.toFixed(1));
        return `${sign}৳${format.numberSafe(rounded)}k`;
      }
      return `${sign}${format.moneySafe(Math.round(abs))}`;
    },
    [format],
  );

  const plotWidth = Math.max(120, containerWidth - Y_AXIS_WIDTH);
  const innerHeight = Math.max(60, height - PAD_TOP - PAD_BOTTOM);

  const { minNet, maxNet, zeroY, colWidth, bars } = useMemo(() => {
    const nets = data.map((d) => d.income - d.cost);
    const minVal = Math.min(0, ...nets);
    const maxVal = Math.max(0, ...nets);
    const totalRange = maxVal - minVal;

    const computedZeroY =
      totalRange === 0
        ? PAD_TOP + innerHeight / 2
        : PAD_TOP + (maxVal / totalRange) * innerHeight;

    const innerWidth = Math.max(40, plotWidth - PAD_RIGHT * 2);
    const count = Math.max(1, data.length);
    const cw = innerWidth / count;
    const bw = Math.min(36, Math.max(12, cw * 0.56));

    const computedBars = data.map((d, index) => {
      const net = d.income - d.cost;
      const colX = PAD_RIGHT + index * cw;
      const barX = colX + (cw - bw) / 2;

      if (net > 0) {
        const rawH = totalRange > 0 ? (net / totalRange) * innerHeight : 0;
        const barH = Math.min(computedZeroY - PAD_TOP, Math.max(MIN_BAR_HEIGHT, rawH));
        return {
          net,
          income: d.income,
          cost: d.cost,
          colX,
          barX,
          barY: computedZeroY - barH,
          barW: bw,
          barH,
          kind: 'positive' as const,
        };
      }

      if (net < 0) {
        const rawH = totalRange > 0 ? (Math.abs(net) / totalRange) * innerHeight : 0;
        const barH = Math.min(
          PAD_TOP + innerHeight - computedZeroY,
          Math.max(MIN_BAR_HEIGHT, rawH),
        );
        return {
          net,
          income: d.income,
          cost: d.cost,
          colX,
          barX,
          barY: computedZeroY,
          barW: bw,
          barH,
          kind: 'negative' as const,
        };
      }

      return {
        net: 0,
        income: d.income,
        cost: d.cost,
        colX,
        barX,
        barY: computedZeroY - 1,
        barW: bw,
        barH: 2,
        kind: d.income > 0 || d.cost > 0 ? ('breakeven' as const) : ('empty' as const),
      };
    });

    return {
      minNet: minVal,
      maxNet: maxVal,
      zeroY: computedZeroY,
      colWidth: cw,
      bars: computedBars,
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

  const showTopLabel = maxNet > 0;
  const showBottomLabel = minNet < 0;
  const showZeroLabel =
    (!showTopLabel || zeroY - PAD_TOP > 16) &&
    (!showBottomLabel || PAD_TOP + innerHeight - zeroY > 16);

  return (
    <View testID={testID} onLayout={handleLayout} style={{ gap: 10 }}>
      {/* Optional Selected Month Summary Pill */}
      {selectedPoint !== null && (() => {
        const net = selectedPoint.income - selectedPoint.cost;
        const netText = formatSignedNet(net, formatMoney);
        let marginText = '—';
        if (selectedPoint.income > 0) {
          const pct = Math.round((net / selectedPoint.income) * 100);
          marginText = `${pct < 0 ? '-' : ''}${format.numberSafe(Math.abs(pct))}%`;
        }
        return (
          <View
            testID={testID ? `${testID}-selected-pill` : undefined}
            style={{
              backgroundColor: colors.muted,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: radius.md,
              paddingHorizontal: 10,
              paddingVertical: 6,
              gap: 2,
            }}
          >
            <Text role="caption" weight="semibold" color="foreground">
              {`${selectedPoint.label} · ${netLabel} ${netText} · ${marginLabel} ${marginText}`}
            </Text>
            <Text role="caption" color="mutedForeground">
              {`${incomeLabel} ${formatMoney(selectedPoint.income)} · ${costLabel} ${formatMoney(selectedPoint.cost)}`}
            </Text>
          </View>
        );
      })()}

      {/* Chart Area: Y-Axis + SVG + Interactive Touch Columns */}
      <View style={{ flexDirection: 'row', alignItems: 'stretch', height }}>
        {/* Y-Axis Labels */}
        <View
          style={{
            width: Y_AXIS_WIDTH,
            height,
            position: 'relative',
            paddingRight: 6,
          }}
        >
          {showTopLabel && (
            <Text
              role="caption"
              color="mutedForeground"
              style={{
                position: 'absolute',
                top: PAD_TOP - 6,
                right: 6,
                textAlign: 'right',
                fontSize: 11,
              }}
              numberOfLines={1}
            >
              {formatCompactTick(maxNet)}
            </Text>
          )}
          {showZeroLabel && (
            <Text
              role="caption"
              color="mutedForeground"
              style={{
                position: 'absolute',
                top: Math.max(0, Math.min(height - 14, zeroY - 7)),
                right: 6,
                textAlign: 'right',
                fontSize: 11,
              }}
              numberOfLines={1}
            >
              {format.moneySafe(0)}
            </Text>
          )}
          {showBottomLabel && (
            <Text
              role="caption"
              color="mutedForeground"
              style={{
                position: 'absolute',
                top: PAD_TOP + innerHeight - 8,
                right: 6,
                textAlign: 'right',
                fontSize: 11,
              }}
              numberOfLines={1}
            >
              {formatCompactTick(minNet)}
            </Text>
          )}
        </View>

        {/* SVG Plot + Touch Overlay */}
        <View style={{ flex: 1, height, position: 'relative' }}>
          <Svg width={plotWidth} height={height}>
            {/* Selected column highlight */}
            {activeIndex !== null && bars[activeIndex] && (
              <Rect
                x={bars[activeIndex].colX + 2}
                y={PAD_TOP}
                width={Math.max(4, colWidth - 4)}
                height={innerHeight}
                rx={radius.sm}
                fill={colors.muted}
                stroke={colors.focusRing}
                strokeWidth={1.5}
              />
            )}

            {/* ৳0 break-even dashed line */}
            <Line
              x1={PAD_RIGHT}
              y1={zeroY}
              x2={plotWidth - PAD_RIGHT}
              y2={zeroY}
              stroke={colors.mutedForeground}
              strokeWidth={1}
              strokeDasharray="4 4"
            />

            {/* Bars */}
            {bars.map((bar, index) => {
              const barOpacity = activeIndex !== null && activeIndex !== index ? 0.4 : 1;
              if (bar.kind === 'positive') {
                return (
                  <Path
                    key={`bar-${index}`}
                    d={roundedTopRectPath(bar.barX, bar.barY, bar.barW, bar.barH, BAR_RADIUS)}
                    fill={colors.primary}
                    fillOpacity={barOpacity}
                  />
                );
              }
              if (bar.kind === 'negative') {
                return (
                  <Path
                    key={`bar-${index}`}
                    d={roundedBottomRectPath(bar.barX, bar.barY, bar.barW, bar.barH, BAR_RADIUS)}
                    fill={colors.destructive}
                    fillOpacity={barOpacity}
                  />
                );
              }
              if (bar.kind === 'breakeven') {
                return (
                  <Rect
                    key={`bar-${index}`}
                    x={bar.barX}
                    y={bar.barY}
                    width={bar.barW}
                    height={bar.barH}
                    rx={1}
                    fill={colors.mutedForeground}
                    fillOpacity={barOpacity}
                  />
                );
              }
              return null;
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
              paddingHorizontal: PAD_RIGHT,
            }}
          >
            {data.map((point, index) => {
              const isSelected = activeIndex === index;
              const pointNet = point.income - point.cost;
              const pointNetText = formatSignedNet(pointNet, formatMoney);
              return (
                <PressableSurface
                  key={`col-${point.month}-${index}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${point.label}: ${netLabel} ${pointNetText}, ${incomeLabel} ${formatMoney(point.income)}, ${costLabel} ${formatMoney(point.cost)}`}
                  pressedStyle="overlay"
                  testID={testID ? `${testID}-bar-${index}` : undefined}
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
          paddingHorizontal: PAD_RIGHT,
        }}
      >
        {data.map((point, index) => {
          const isSelected = activeIndex === index;
          return (
            <View key={`x-label-${point.month}-${index}`} style={{ flex: 1, alignItems: 'center' }}>
              <Text
                role="caption"
                color={isSelected ? 'foreground' : 'mutedForeground'}
                weight={isSelected ? 'semibold' : 'regular'}
                style={{ fontSize: 11, textAlign: 'center' }}
                numberOfLines={1}
              >
                {point.label}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
