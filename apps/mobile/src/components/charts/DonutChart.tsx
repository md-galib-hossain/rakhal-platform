/**
 * DonutChart: reusable Donut / Pie chart using react-native-svg.
 *
 * - Renders <Circle> segments with strokeDasharray and strokeDashoffset, rotated -90deg
 *   so segments start at 12 o'clock.
 * - Center label shows the formatted total + caption.
 * - Side-by-side legend on normal widths, stacked on narrow widths.
 * - Strictly zero drop shadows (ADR-007) and no literal colours.
 */
import { useCallback, useMemo, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { useFormat } from '../../i18n/useFormat.ts';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius } from '../../theme/tokens.ts';
import { Text } from '../primitives/Text.tsx';

export interface DonutChartSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface DonutChartProps {
  segments: readonly DonutChartSegment[];
  total: number;
  totalLabel: string;
  emptyText: string;
  formatMoney: (amount: number) => string;
  size?: number;
  strokeWidth?: number;
  testID?: string;
}

const DEFAULT_CONTAINER_WIDTH = 320;
const NARROW_BREAKPOINT = 270;

export function DonutChart({
  segments,
  total,
  totalLabel,
  emptyText,
  formatMoney,
  size = 128,
  strokeWidth = 18,
  testID,
}: DonutChartProps) {
  const { colors } = useTheme();
  const format = useFormat();
  const [containerWidth, setContainerWidth] = useState(DEFAULT_CONTAINER_WIDTH);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (w > 0) setContainerWidth(w);
  }, []);

  const isNarrow = containerWidth < NARROW_BREAKPOINT;
  const center = size / 2;
  const ringRadius = Math.max(10, (size - strokeWidth) / 2);
  const circumference = 2 * Math.PI * ringRadius;

  const arcs = useMemo(() => {
    if (total <= 0) return [];
    let accumulated = 0;
    return segments
      .filter((seg) => seg.value > 0)
      .map((seg) => {
        const fraction = Math.min(1, seg.value / total);
        const dashLength = fraction * circumference;
        const offset = accumulated;
        accumulated += dashLength;
        return {
          key: seg.key,
          color: seg.color,
          dashArray: `${dashLength.toFixed(2)} ${circumference.toFixed(2)}`,
          dashOffset: -offset,
        };
      });
  }, [segments, total, circumference]);

  return (
    <View
      testID={testID}
      onLayout={handleLayout}
      style={{
        flexDirection: isNarrow ? 'column' : 'row',
        alignItems: 'center',
        gap: 16,
      }}
    >
      {/* Donut Ring with Center Total */}
      <View
        accessible
        accessibilityLabel={`${totalLabel}: ${formatMoney(total)}`}
        style={{
          width: size,
          height: size,
          position: 'relative',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Svg width={size} height={size}>
          <G rotation={-90} origin={`${center}, ${center}`}>
            <Circle
              cx={center}
              cy={center}
              r={ringRadius}
              stroke={colors.muted}
              strokeWidth={strokeWidth}
              fill="none"
            />
            {arcs.map((arc) => (
              <Circle
                key={arc.key}
                cx={center}
                cy={center}
                r={ringRadius}
                stroke={arc.color}
                strokeWidth={strokeWidth}
                strokeDasharray={arc.dashArray}
                strokeDashoffset={arc.dashOffset}
                strokeLinecap="butt"
                fill="none"
              />
            ))}
          </G>
        </Svg>

        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: strokeWidth + 6,
            },
          ]}
        >
          <Text
            role="body"
            weight="semibold"
            color="foreground"
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{ textAlign: 'center', fontSize: 14 }}
          >
            {formatMoney(total)}
          </Text>
          <Text role="caption" color="mutedForeground" numberOfLines={1} style={{ textAlign: 'center', fontSize: 11 }}>
            {totalLabel}
          </Text>
        </View>
      </View>

      {/* Legend */}
      <View style={{ flex: 1, width: isNarrow ? '100%' : undefined, gap: 8 }}>
        {total <= 0 ? (
          <Text
            testID={testID ? `${testID}-empty` : undefined}
            role="body"
            color="mutedForeground"
          >
            {emptyText}
          </Text>
        ) : (
          segments.map((seg) => {
            const pct = total > 0 ? Math.min(100, Math.round((seg.value / total) * 100)) : 0;
            return (
              <View
                key={seg.key}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: radius.full,
                      backgroundColor: seg.color,
                      flexShrink: 0,
                    }}
                  />
                  <Text role="caption" color="foreground" style={{ flexShrink: 1 }}>
                    {seg.label}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <Text role="caption" color="mutedForeground">
                    {`${format.numberSafe(pct)}%`}
                  </Text>
                  <Text role="caption" weight="semibold" color="foreground">
                    {formatMoney(seg.value)}
                  </Text>
                </View>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}
