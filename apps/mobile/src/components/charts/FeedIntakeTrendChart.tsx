/**
 * FeedIntakeTrendChart: 7-day Net Feed Offered trend chart using react-native-svg.
 *
 * - Metric toggle: DM (kg) (`actualDmKg` + dashed `expectedDmKg` target line) vs As-Fed (kg) (`netAsFedKg`).
 * - Optional `+ Milk (L)` comparison toggle (when `hasMilkData` is true) rendering a stacked
 *   dual-band with an independent Milk (L) Y-scale and synchronized selection pill so L vs kg
 *   never distort either series.
 * - Null-safe gaps for `isLogged === false` days: no bar/dot drawn; tap pill shows `Not logged · —`.
 * - Strictly zero drop shadows (ADR-007), >= 48dp touch targets, >= 3:1 contrast tokens.
 */
import { useCallback, useMemo, useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import {
  parseLocalDayMs,
  type FeedIntakeTrendData,
  type MilkDayPoint,
} from '../../cattle/cattle-detail-model.ts';
import { useFormat } from '../../i18n/useFormat.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius } from '../../theme/tokens.ts';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { Text } from '../primitives/Text.tsx';

export type FeedTrendMetric = 'dm' | 'asFed';

export interface FeedIntakeTrendChartProps {
  trend: FeedIntakeTrendData | null | undefined;
  milkDays?: readonly MilkDayPoint[];
  hasMilkData?: boolean;
  height?: number;
  testID?: string;
}

const DEFAULT_WIDTH = 300;
const Y_AXIS_WIDTH = 44;
const PAD_TOP = 10;
const PAD_BOTTOM = 8;
const PAD_RIGHT = 8;
const TICK_COUNT = 2;
const MILK_BAND_HEIGHT = 56;
const MILK_PAD_TOP = 6;
const MILK_PAD_BOTTOM = 6;

function computeNiceMax(rawMax: number): number {
  if (rawMax <= 0) return 10;
  if (rawMax <= 2) return 2;
  if (rawMax <= 5) return 5;
  if (rawMax <= 10) return 10;
  const step = rawMax <= 25 ? 5 : 10;
  return Math.ceil(rawMax / step) * step;
}

function buildMilkLinePath(points: readonly { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = (p0.x + p1.x) / 2;
    d += ` C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export function FeedIntakeTrendChart({
  trend,
  milkDays,
  hasMilkData = false,
  height = 140,
  testID = 'feed-intake-trend-chart',
}: FeedIntakeTrendChartProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const format = useFormat();

  const [metric, setMetric] = useState<FeedTrendMetric>('dm');
  const [showMilk, setShowMilk] = useState(false);
  const [containerWidth, setContainerWidth] = useState(DEFAULT_WIDTH);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const w = event.nativeEvent.layout.width;
    if (w > 0) setContainerWidth(w);
  }, []);

  const points = trend?.points ?? [];
  const hasLoggedData = useMemo(
    () => points.some((p) => p.isLogged && (p.actualDmKg !== null || p.netAsFedKg !== null)),
    [points],
  );
  const canCompareMilk = hasMilkData && Boolean(milkDays && milkDays.length > 0);
  const milkCompareActive = showMilk && canCompareMilk;

  const milkByDate = useMemo(() => {
    const map = new Map<string, number>();
    if (!milkDays) return map;
    for (const m of milkDays) {
      map.set(m.date.slice(0, 10), m.totalL);
    }
    return map;
  }, [milkDays]);

  const plotWidth = Math.max(120, containerWidth - Y_AXIS_WIDTH);
  const innerHeight = Math.max(60, height - PAD_TOP - PAD_BOTTOM);
  const baselineY = PAD_TOP + innerHeight;

  const expectedTarget = metric === 'dm' ? (trend?.expectedDmKg ?? null) : null;
  const barColor = metric === 'dm' ? colors.primary : colors.info;
  const unitKg = t('cattle.workspace.feeding.trend.unitKg');
  const unitLitre = t('cattle.unit.litre');

  const { niceMax, ticks, bars, expectedY } = useMemo(() => {
    const values = points.map((p) => {
      if (!p.isLogged) return null;
      return metric === 'dm' ? p.actualDmKg : p.netAsFedKg;
    });
    const maxVal = values.reduce<number>((acc, v) => (v !== null ? Math.max(acc, v) : acc), 0);
    const rawMax = Math.max(maxVal, expectedTarget ?? 0);
    const resolvedMax = computeNiceMax(rawMax);
    const tickValues = Array.from({ length: TICK_COUNT + 1 }, (_, i) => (resolvedMax * i) / TICK_COUNT);

    const innerWidth = Math.max(40, plotWidth - PAD_RIGHT * 2);
    const count = Math.max(1, points.length);
    const slotWidth = innerWidth / count;
    const barWidth = Math.max(10, Math.min(24, slotWidth * 0.56));

    const computedBars = points.map((p, idx) => {
      const centerX = PAD_RIGHT + slotWidth * idx + slotWidth / 2;
      const val = p.isLogged ? (metric === 'dm' ? p.actualDmKg : p.netAsFedKg) : null;
      if (val === null || !Number.isFinite(val)) {
        return { centerX, barX: centerX - barWidth / 2, barWidth, barY: baselineY, barH: 0, value: null as number | null };
      }
      const clamped = Math.max(0, Math.min(resolvedMax, val));
      const barH = Math.max(clamped > 0 ? 3 : 0, (clamped / resolvedMax) * innerHeight);
      const barY = baselineY - barH;
      return { centerX, barX: centerX - barWidth / 2, barWidth, barY, barH, value: val };
    });

    const targetY =
      expectedTarget !== null && expectedTarget > 0
        ? PAD_TOP + innerHeight - (Math.min(resolvedMax, expectedTarget) / resolvedMax) * innerHeight
        : null;

    return { niceMax: resolvedMax, ticks: tickValues, bars: computedBars, expectedY: targetY };
  }, [points, metric, expectedTarget, plotWidth, innerHeight, baselineY]);

  const milkGeometry = useMemo(() => {
    if (!milkCompareActive || points.length === 0) return null;
    const aligned = points.map((p) => milkByDate.get(p.date.slice(0, 10)) ?? 0);
    const maxMilk = aligned.reduce((acc, v) => Math.max(acc, v), 0);
    const milkMax = computeNiceMax(maxMilk);
    const milkInnerH = Math.max(24, MILK_BAND_HEIGHT - MILK_PAD_TOP - MILK_PAD_BOTTOM);
    const milkPts = aligned.map((val, idx) => {
      const x = bars[idx]?.centerX ?? PAD_RIGHT;
      const clamped = Math.max(0, Math.min(milkMax, val));
      const y = MILK_PAD_TOP + milkInnerH - (clamped / milkMax) * milkInnerH;
      return { x, y, val };
    });
    return {
      milkMax,
      path: buildMilkLinePath(milkPts),
      pts: milkPts,
    };
  }, [milkCompareActive, points, milkByDate, bars]);

  const formatYTick = useCallback(
    (val: number): string => {
      const formatted = format.numberSafe(val, { fractionDigits: Number.isInteger(val) ? 0 : 1 });
      return val === 0 ? formatted : `${formatted} ${unitKg}`;
    },
    [format, unitKg],
  );

  const formatDayNumber = useCallback(
    (isoDate: string): string => {
      const dayNum = Number(isoDate.slice(8, 10));
      if (!Number.isFinite(dayNum) || dayNum <= 0) return isoDate.slice(8, 10);
      return format.numberSafe(dayNum);
    },
    [format],
  );

  const activeIndex = selectedIndex !== null && selectedIndex < points.length ? selectedIndex : null;
  const selectedPoint = activeIndex !== null ? points[activeIndex] : null;
  const selectedMetricVal =
    selectedPoint && selectedPoint.isLogged
      ? metric === 'dm'
        ? selectedPoint.actualDmKg
        : selectedPoint.netAsFedKg
      : null;

  if (!hasLoggedData) {
    return (
      <View testID={testID}>
        <View
          testID={`${testID}-empty`}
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
            {t('cattle.workspace.feeding.trend.empty')}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View testID={testID} onLayout={handleLayout} style={{ gap: 10 }}>
      {/* Controls Row: Metric Toggle (DM vs As-Fed) + Optional + Milk (L) */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <PressableSurface
            testID={`${testID}-toggle-dm`}
            accessibilityRole="button"
            accessibilityState={{ selected: metric === 'dm' }}
            pressedStyle="overlay"
            onPress={() => setMetric('dm')}
            style={{
              minHeight: 48,
              paddingHorizontal: 12,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: metric === 'dm' ? colors.primary : colors.border,
              backgroundColor: metric === 'dm' ? colors.primary : colors.muted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              role="caption"
              weight="semibold"
              style={{ color: metric === 'dm' ? colors.primaryForeground : colors.foreground }}
            >
              {t('cattle.workspace.feeding.trend.dmTab')}
            </Text>
          </PressableSurface>

          <PressableSurface
            testID={`${testID}-toggle-as-fed`}
            accessibilityRole="button"
            accessibilityState={{ selected: metric === 'asFed' }}
            pressedStyle="overlay"
            onPress={() => setMetric('asFed')}
            style={{
              minHeight: 48,
              paddingHorizontal: 12,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: metric === 'asFed' ? colors.info : colors.border,
              backgroundColor: metric === 'asFed' ? colors.info : colors.muted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              role="caption"
              weight="semibold"
              style={{ color: metric === 'asFed' ? colors.infoForeground : colors.foreground }}
            >
              {t('cattle.workspace.feeding.trend.asFedTab')}
            </Text>
          </PressableSurface>
        </View>

        {canCompareMilk ? (
          <PressableSurface
            testID={`${testID}-toggle-milk`}
            accessibilityRole="switch"
            accessibilityState={{ checked: milkCompareActive }}
            pressedStyle="overlay"
            onPress={() => setShowMilk((v) => !v)}
            style={{
              minHeight: 48,
              paddingHorizontal: 12,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: milkCompareActive ? colors.info : colors.border,
              backgroundColor: milkCompareActive ? colors.infoTint : colors.muted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text role="caption" weight="semibold" color="foreground">
              {t('cattle.workspace.feeding.trend.milkToggle')}
            </Text>
          </PressableSurface>
        ) : null}
      </View>

      {/* Meta Row: Series / Target Legend + Synchronized Selected Pill */}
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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View
              style={{
                width: 10,
                height: 10,
                borderRadius: 2,
                backgroundColor: barColor,
              }}
            />
            <Text testID={`${testID}-series-label`} role="caption" weight="semibold" color="mutedForeground">
              {metric === 'dm'
                ? t('cattle.workspace.feeding.trend.netOfferedDm')
                : t('cattle.workspace.feeding.trend.netOfferedAsFed')}
            </Text>
          </View>

          {expectedY !== null && expectedTarget !== null ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View
                style={{
                  width: 14,
                  height: 0,
                  borderTopWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: colors.foreground,
                }}
              />
              <Text role="caption" weight="semibold" color="mutedForeground">
                {`${t('cattle.workspace.feeding.trend.targetLabel')} (${format.numberSafe(expectedTarget, { fractionDigits: 1 })} ${unitKg})`}
              </Text>
            </View>
          ) : null}
        </View>

        {selectedPoint !== null ? (
          <View
            testID={`${testID}-selected-pill`}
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
              {(() => {
                const dateText = format.dateSafe(parseLocalDayMs(selectedPoint.date), 'short');
                const feedText =
                  selectedPoint.isLogged && selectedMetricVal !== null
                    ? `${format.numberSafe(selectedMetricVal, { fractionDigits: 1 })} ${unitKg}`
                    : `${t('cattle.workspace.feeding.trend.notLogged')} (—)`;
                if (!milkCompareActive) return `${dateText} · ${feedText}`;
                const milkVal = milkByDate.get(selectedPoint.date.slice(0, 10)) ?? 0;
                return `${dateText} · ${feedText} · ${t('cattle.workspace.feeding.trend.milkBandLabel')}: ${format.numberSafe(milkVal, { fractionDigits: 1 })} ${unitLitre}`;
              })()}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Main Feed Band: Y-Axis + SVG Bars + Interactive Touch Columns */}
      <View style={{ flexDirection: 'row', alignItems: 'stretch', height }}>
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

        <View style={{ flex: 1, height, position: 'relative' }}>
          <Svg width={plotWidth} height={height}>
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

            {/* Expected DM dashed target line (DM mode only) */}
            {expectedY !== null ? (
              <Line
                testID={`${testID}-expected-line`}
                x1={PAD_RIGHT}
                y1={expectedY}
                x2={plotWidth - PAD_RIGHT}
                y2={expectedY}
                stroke={colors.foreground}
                strokeWidth={1.5}
                strokeDasharray="4,4"
              />
            ) : null}

            {/* Selected vertical guide */}
            {activeIndex !== null && bars[activeIndex] ? (
              <Line
                x1={bars[activeIndex].centerX}
                y1={PAD_TOP}
                x2={bars[activeIndex].centerX}
                y2={baselineY}
                stroke={colors.mutedForeground}
                strokeWidth={1}
                strokeDasharray="3,3"
              />
            ) : null}

            {/* Bars (null-safe: unlogged days render nothing) */}
            {bars.map((b, idx) => {
              const pt = points[idx];
              if (!pt || !pt.isLogged || b.value === null || b.barH <= 0) return null;
              const isSelected = activeIndex === idx;
              return (
                <Rect
                  key={`bar-${pt.date}-${idx}`}
                  testID={`${testID}-bar-${idx}`}
                  x={b.barX}
                  y={b.barY}
                  width={b.barWidth}
                  height={b.barH}
                  rx={3}
                  fill={barColor}
                  opacity={activeIndex === null || isSelected ? 1 : 0.45}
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
              paddingHorizontal: PAD_RIGHT,
            }}
          >
            {points.map((point, index) => {
              const isSelected = activeIndex === index;
              const dateLabel = format.dateSafe(parseLocalDayMs(point.date), 'short');
              const val = point.isLogged ? (metric === 'dm' ? point.actualDmKg : point.netAsFedKg) : null;
              const valueLabel =
                point.isLogged && val !== null
                  ? `${format.numberSafe(val, { fractionDigits: 1 })} ${unitKg}`
                  : t('cattle.workspace.feeding.trend.notLogged');
              return (
                <PressableSurface
                  key={`col-${point.date}-${index}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${dateLabel}: ${valueLabel}`}
                  pressedStyle="overlay"
                  testID={`${testID}-point-${index}`}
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

      {/* Optional Stacked Milk (L) Comparison Band (independent scale) */}
      {milkCompareActive && milkGeometry ? (
        <View
          testID={`${testID}-milk-band`}
          style={{
            flexDirection: 'row',
            alignItems: 'stretch',
            height: MILK_BAND_HEIGHT,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            paddingTop: 4,
          }}
        >
          <View
            style={{
              width: Y_AXIS_WIDTH,
              justifyContent: 'space-between',
              paddingRight: 6,
            }}
          >
            <Text role="caption" color="mutedForeground" style={{ textAlign: 'right', fontSize: 10 }} numberOfLines={1}>
              {`${format.numberSafe(milkGeometry.milkMax, { fractionDigits: 0 })} ${unitLitre}`}
            </Text>
            <Text role="caption" color="mutedForeground" style={{ textAlign: 'right', fontSize: 10 }} numberOfLines={1}>
              {t('cattle.workspace.feeding.trend.milkBandLabel')}
            </Text>
          </View>

          <View style={{ flex: 1, height: MILK_BAND_HEIGHT }}>
            <Svg width={plotWidth} height={MILK_BAND_HEIGHT}>
              {activeIndex !== null && milkGeometry.pts[activeIndex] ? (
                <Line
                  x1={milkGeometry.pts[activeIndex].x}
                  y1={MILK_PAD_TOP}
                  x2={milkGeometry.pts[activeIndex].x}
                  y2={MILK_BAND_HEIGHT - MILK_PAD_BOTTOM}
                  stroke={colors.mutedForeground}
                  strokeWidth={1}
                  strokeDasharray="3,3"
                />
              ) : null}
              {milkGeometry.path !== '' ? (
                <Path
                  d={milkGeometry.path}
                  fill="none"
                  stroke={colors.info}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
              {milkGeometry.pts.map((pt, i) => {
                const isSelected = activeIndex === i;
                return (
                  <Circle
                    key={`cmp-milk-dot-${i}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 4.5 : 3}
                    fill={isSelected ? colors.info : colors.card}
                    stroke={isSelected ? colors.card : colors.info}
                    strokeWidth={1.75}
                  />
                );
              })}
            </Svg>
          </View>
        </View>
      ) : null}

      {/* X-Axis Day Labels */}
      <View
        style={{
          marginLeft: Y_AXIS_WIDTH,
          flexDirection: 'row',
          paddingHorizontal: PAD_RIGHT,
        }}
      >
        {points.map((point, index) => {
          const isSelected = activeIndex === index;
          return (
            <Text
              key={`x-label-${point.date}-${index}`}
              role="caption"
              color={isSelected ? 'foreground' : 'mutedForeground'}
              weight={isSelected ? 'semibold' : 'regular'}
              style={{ flex: 1, fontSize: 11, textAlign: 'center' }}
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
