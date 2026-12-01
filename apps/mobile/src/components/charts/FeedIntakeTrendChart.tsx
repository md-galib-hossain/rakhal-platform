/**
 * FeedIntakeTrendChart: 7-day Net Feed Offered area chart using react-native-svg.
 *
 * - Smooth cubic Bezier spline + vertical LinearGradient area fill (colors.primary for both
 *   DM (kg) and As-Fed (kg) so Feed never collides with Milk's colors.info).
 * - Dashed `expectedDmKg` target line in DM (kg) mode.
 * - Null-safe gaps for `isLogged === false` days: contiguous logged segments render smooth
 *   spline + area fill; isolated single logged days render dot + subtle vertical stem;
 *   unlogged days render no line/area and a small muted hollow ring on the baseline (never 0).
 * - Optional `+ Milk (L)` comparison toggle (when `hasMilkData` is true) rendering a stacked
 *   Milk Area Chart (colors.info) with independent 0..maxMilk Y-axis and synchronized
 *   tap-to-inspect vertical cursor + summary pill.
 * - Strictly zero drop shadows (ADR-007), >= 48dp touch targets, >= 3:1 contrast tokens.
 */
import { Fragment, useCallback, useId, useMemo, useState } from 'react';
import { type LayoutChangeEvent, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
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
const FEED_COMPARE_HEIGHT = 115;
const MILK_BAND_HEIGHT = 88;
const MILK_PAD_TOP = 10;
const MILK_PAD_BOTTOM = 8;

interface PlotPoint {
  x: number;
  y: number;
}

interface FeedPlotPoint {
  index: number;
  x: number;
  y: number | null;
  value: number | null;
  isLogged: boolean;
}

function computeNiceMax(rawMax: number): number {
  if (rawMax <= 0) return 10;
  if (rawMax <= 2) return 2;
  if (rawMax <= 5) return 5;
  if (rawMax <= 10) return 10;
  const step = rawMax <= 25 ? 5 : 10;
  return Math.ceil(rawMax / step) * step;
}

function buildSmoothLinePath(points: readonly PlotPoint[]): string {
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

function buildAreaPath(points: readonly PlotPoint[], baselineY: number): string {
  if (points.length < 2) return '';
  const line = buildSmoothLinePath(points);
  const last = points[points.length - 1];
  const first = points[0];
  return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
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
  const baseGradientId = useId().replace(/:/g, '_');
  const feedGradientId = `${baseGradientId}_feed`;
  const milkGradientId = `${baseGradientId}_milk`;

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

  const feedHeight = milkCompareActive ? FEED_COMPARE_HEIGHT : height;
  const plotWidth = Math.max(120, containerWidth - Y_AXIS_WIDTH);
  const innerHeight = Math.max(60, feedHeight - PAD_TOP - PAD_BOTTOM);
  const baselineY = PAD_TOP + innerHeight;

  const expectedTarget = metric === 'dm' ? (trend?.expectedDmKg ?? null) : null;
  const feedColor = colors.primary;
  const unitKg = t('cattle.workspace.feeding.trend.unitKg');
  const unitLitre = t('cattle.unit.litre');

  const { niceMax, ticks, feedPoints, feedSegments, expectedY } = useMemo(() => {
    const values = points.map((p) => {
      if (!p.isLogged) return null;
      return metric === 'dm' ? p.actualDmKg : p.netAsFedKg;
    });
    const maxVal = values.reduce<number>((acc, v) => (v !== null ? Math.max(acc, v) : acc), 0);
    const rawMax = Math.max(maxVal, expectedTarget ?? 0);
    const resolvedMax = computeNiceMax(rawMax);
    const tickValues = Array.from({ length: TICK_COUNT + 1 }, (_, i) => (resolvedMax * i) / TICK_COUNT);

    const innerWidth = Math.max(40, plotWidth - PAD_RIGHT * 2);
    const stepX = points.length > 1 ? innerWidth / (points.length - 1) : 0;

    const computedPoints: FeedPlotPoint[] = points.map((p, idx) => {
      const x = points.length === 1 ? PAD_RIGHT + innerWidth / 2 : PAD_RIGHT + idx * stepX;
      const val = p.isLogged ? (metric === 'dm' ? p.actualDmKg : p.netAsFedKg) : null;
      if (val === null || !Number.isFinite(val)) {
        return { index: idx, x, y: null, value: null, isLogged: false };
      }
      const clamped = Math.max(0, Math.min(resolvedMax, val));
      const y = PAD_TOP + innerHeight - (clamped / resolvedMax) * innerHeight;
      return { index: idx, x, y, value: val, isLogged: true };
    });

    const segments: PlotPoint[][] = [];
    let current: PlotPoint[] = [];
    for (const pt of computedPoints) {
      if (pt.isLogged && pt.y !== null) {
        current.push({ x: pt.x, y: pt.y });
      } else if (current.length > 0) {
        segments.push(current);
        current = [];
      }
    }
    if (current.length > 0) {
      segments.push(current);
    }

    const targetY =
      expectedTarget !== null && expectedTarget > 0
        ? PAD_TOP + innerHeight - (Math.min(resolvedMax, expectedTarget) / resolvedMax) * innerHeight
        : null;

    return {
      niceMax: resolvedMax,
      ticks: tickValues,
      feedPoints: computedPoints,
      feedSegments: segments,
      expectedY: targetY,
    };
  }, [points, metric, expectedTarget, plotWidth, innerHeight]);

  const milkGeometry = useMemo(() => {
    if (!milkCompareActive || points.length === 0) return null;
    const aligned = points.map((p) => milkByDate.get(p.date.slice(0, 10)) ?? 0);
    const maxMilk = aligned.reduce((acc, v) => Math.max(acc, v), 0);
    const milkMax = computeNiceMax(maxMilk);
    const milkInnerH = Math.max(40, MILK_BAND_HEIGHT - MILK_PAD_TOP - MILK_PAD_BOTTOM);
    const milkBaselineY = MILK_PAD_TOP + milkInnerH;
    const milkPts = aligned.map((val, idx) => {
      const x = feedPoints[idx]?.x ?? PAD_RIGHT;
      const clamped = Math.max(0, Math.min(milkMax, val));
      const y = MILK_PAD_TOP + milkInnerH - (clamped / milkMax) * milkInnerH;
      return { x, y, val };
    });
    return {
      milkMax,
      milkBaselineY,
      milkTopY: MILK_PAD_TOP,
      linePath: buildSmoothLinePath(milkPts),
      areaPath: buildAreaPath(milkPts, milkBaselineY),
      pts: milkPts,
    };
  }, [milkCompareActive, points, milkByDate, feedPoints]);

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
              borderColor: metric === 'asFed' ? colors.primary : colors.border,
              backgroundColor: metric === 'asFed' ? colors.primary : colors.muted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              role="caption"
              weight="semibold"
              style={{ color: metric === 'asFed' ? colors.primaryForeground : colors.foreground }}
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
                borderRadius: 5,
                backgroundColor: feedColor,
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

          {milkCompareActive ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 5,
                  backgroundColor: colors.info,
                }}
              />
              <Text role="caption" weight="semibold" color="mutedForeground">
                {`${t('cattle.workspace.feeding.trend.milkBandLabel')} (${unitLitre})`}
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

      {/* Main Feed Area Chart: Y-Axis + SVG Area/Spline + Interactive Touch Columns */}
      <View style={{ flexDirection: 'row', alignItems: 'stretch', height: feedHeight }}>
        <View
          style={{
            width: Y_AXIS_WIDTH,
            height: feedHeight,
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

        <View style={{ flex: 1, height: feedHeight, position: 'relative' }}>
          <Svg width={plotWidth} height={feedHeight}>
            <Defs>
              <LinearGradient id={feedGradientId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={feedColor} stopOpacity={0.22} />
                <Stop offset="100%" stopColor={feedColor} stopOpacity={0} />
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

            {/* Selected vertical cursor */}
            {activeIndex !== null && feedPoints[activeIndex] ? (
              <Line
                x1={feedPoints[activeIndex].x}
                y1={PAD_TOP}
                x2={feedPoints[activeIndex].x}
                y2={baselineY}
                stroke={colors.mutedForeground}
                strokeWidth={1}
                strokeDasharray="3,3"
              />
            ) : null}

            {/* Contiguous logged area + spline segments (null-safe gaps) */}
            {feedSegments.map((segment, segIdx) => {
              if (segment.length >= 2) {
                const areaD = buildAreaPath(segment, baselineY);
                const lineD = buildSmoothLinePath(segment);
                return (
                  <Fragment key={`seg-${segIdx}`}>
                    <Path d={areaD} fill={`url(#${feedGradientId})`} />
                    <Path
                      d={lineD}
                      fill="none"
                      stroke={feedColor}
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </Fragment>
                );
              }
              if (segment.length === 1) {
                return (
                  <Line
                    key={`stem-${segIdx}`}
                    x1={segment[0].x}
                    y1={segment[0].y}
                    x2={segment[0].x}
                    y2={baselineY}
                    stroke={feedColor}
                    strokeWidth={2}
                    strokeOpacity={0.35}
                  />
                );
              }
              return null;
            })}

            {/* Data point hollow dots (logged) & muted baseline rings (unlogged) */}
            {feedPoints.map((pt) => {
              const isSelected = activeIndex === pt.index;
              if (pt.isLogged && pt.y !== null) {
                return (
                  <Circle
                    key={`feed-dot-${pt.index}`}
                    testID={`${testID}-dot-${pt.index}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 5 : 3.5}
                    fill={isSelected ? feedColor : colors.card}
                    stroke={isSelected ? colors.card : feedColor}
                    strokeWidth={2}
                  />
                );
              }
              return (
                <Circle
                  key={`feed-unlogged-${pt.index}`}
                  testID={`${testID}-unlogged-${pt.index}`}
                  cx={pt.x}
                  cy={baselineY}
                  r={isSelected ? 3.5 : 2.5}
                  fill={colors.card}
                  stroke={colors.mutedForeground}
                  strokeWidth={1.25}
                  opacity={0.65}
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

      {/* Optional Stacked Milk (L) Area Chart (independent scale, synchronized cursor) */}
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
              height: MILK_BAND_HEIGHT,
              justifyContent: 'space-between',
              paddingTop: MILK_PAD_TOP - 6,
              paddingBottom: MILK_PAD_BOTTOM - 6,
              paddingRight: 6,
            }}
          >
            <Text role="caption" color="mutedForeground" style={{ textAlign: 'right', fontSize: 11 }} numberOfLines={1}>
              {`${format.numberSafe(milkGeometry.milkMax, { fractionDigits: 0 })} ${unitLitre}`}
            </Text>
            <Text role="caption" color="mutedForeground" style={{ textAlign: 'right', fontSize: 11 }} numberOfLines={1}>
              {format.numberSafe(0)}
            </Text>
          </View>

          <View style={{ flex: 1, height: MILK_BAND_HEIGHT, position: 'relative' }}>
            <Svg width={plotWidth} height={MILK_BAND_HEIGHT}>
              <Defs>
                <LinearGradient id={milkGradientId} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor={colors.info} stopOpacity={0.22} />
                  <Stop offset="100%" stopColor={colors.info} stopOpacity={0} />
                </LinearGradient>
              </Defs>

              {/* Horizontal dashed gridlines (0 and maxMilk) */}
              {[milkGeometry.milkTopY, milkGeometry.milkBaselineY].map((y, idx) => (
                <Line
                  key={`milk-grid-${idx}`}
                  x1={PAD_RIGHT}
                  y1={y}
                  x2={plotWidth - PAD_RIGHT}
                  y2={y}
                  stroke={colors.border}
                  strokeWidth={1}
                  strokeDasharray="4,4"
                />
              ))}

              {/* Synchronized vertical cursor */}
              {activeIndex !== null && milkGeometry.pts[activeIndex] ? (
                <Line
                  x1={milkGeometry.pts[activeIndex].x}
                  y1={MILK_PAD_TOP}
                  x2={milkGeometry.pts[activeIndex].x}
                  y2={milkGeometry.milkBaselineY}
                  stroke={colors.mutedForeground}
                  strokeWidth={1}
                  strokeDasharray="3,3"
                />
              ) : null}

              {milkGeometry.areaPath !== '' ? (
                <Path d={milkGeometry.areaPath} fill={`url(#${milkGradientId})`} />
              ) : null}
              {milkGeometry.linePath !== '' ? (
                <Path
                  d={milkGeometry.linePath}
                  fill="none"
                  stroke={colors.info}
                  strokeWidth={2.5}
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
                    r={isSelected ? 5 : 3.5}
                    fill={isSelected ? colors.info : colors.card}
                    stroke={isSelected ? colors.card : colors.info}
                    strokeWidth={2}
                  />
                );
              })}
            </Svg>

            {/* Synchronized Touch Columns (>= 48dp height) */}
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
              {points.map((point, index) => {
                const isSelected = activeIndex === index;
                const dateLabel = format.dateSafe(parseLocalDayMs(point.date), 'short');
                const milkVal = milkByDate.get(point.date.slice(0, 10)) ?? 0;
                const milkLabel = `${format.numberSafe(milkVal, { fractionDigits: 1 })} ${unitLitre}`;
                return (
                  <PressableSurface
                    key={`milk-col-${point.date}-${index}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${dateLabel}: ${milkLabel}`}
                    pressedStyle="overlay"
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
      ) : null}

      {/* X-Axis Day Labels */}
      <View
        style={{
          marginLeft: Y_AXIS_WIDTH,
          flexDirection: 'row',
          justifyContent: points.length === 1 ? 'center' : 'space-between',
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
