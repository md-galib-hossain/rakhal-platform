export interface ChartPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ChartPoint {
  index: number;
  value: number;
  x: number;
  y: number;
}

export interface ChartSegment {
  points: ChartPoint[];
  linePath: string | null;
  areaPath: string | null;
}

export interface AreaChartGeometry {
  width: number;
  height: number;
  yBase: number;
  yMax: number;
  yTicks: number[];
  targetY: number | null;
  points: (ChartPoint | null)[];
  segments: ChartSegment[];
}

function niceCeil(rawMax: number): number {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return 10;
  const padded = rawMax * 1.12;
  const magnitude = Math.pow(10, Math.floor(Math.log10(padded)));
  const residual = padded / magnitude;
  let step: number;
  if (residual <= 1.5) step = 1.5;
  else if (residual <= 2) step = 2;
  else if (residual <= 3) step = 3;
  else if (residual <= 5) step = 5;
  else if (residual <= 8) step = 8;
  else step = 10;
  return Math.max(1, Math.ceil((step * magnitude) * 10) / 10);
}

function roundCoord(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/**
 * Builds a monotone cubic Hermite spline (Fritsch-Carlson) so the curve passes
 * smoothly through every logged point without overshooting or dipping below `yBase`.
 */
function buildSmoothSegmentPaths(
  pts: ChartPoint[],
  yTop: number,
  yBase: number,
): { linePath: string | null; areaPath: string | null } {
  if (pts.length < 2) {
    return { linePath: null, areaPath: null };
  }

  const n = pts.length;
  const dx: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const d = pts[i + 1].x - pts[i].x;
    dx.push(d);
    slopes.push(d > 0 ? (pts[i + 1].y - pts[i].y) / d : 0);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    const s0 = slopes[i - 1];
    const s1 = slopes[i];
    if (s0 * s1 <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (2 * s0 * s1) / (s0 + s1);
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    const s = slopes[i];
    if (s === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / s;
      const b = tangents[i + 1] / s;
      const sumSq = a * a + b * b;
      if (sumSq > 9) {
        const scale = 3 / Math.sqrt(sumSq);
        tangents[i] = scale * a * s;
        tangents[i + 1] = scale * b * s;
      }
    }
  }

  const commands: string[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const d = dx[i];
    const cp1x = p0.x + d / 3;
    const cp1y = clamp(p0.y + (tangents[i] * d) / 3, yTop, yBase);
    const cp2x = p1.x - d / 3;
    const cp2y = clamp(p1.y - (tangents[i + 1] * d) / 3, yTop, yBase);
    commands.push(
      `C ${roundCoord(cp1x)},${roundCoord(cp1y)} ${roundCoord(cp2x)},${roundCoord(cp2y)} ${roundCoord(p1.x)},${roundCoord(p1.y)}`,
    );
  }

  const start = `${roundCoord(pts[0].x)},${roundCoord(pts[0].y)}`;
  const curve = commands.join(" ");
  const linePath = `M ${start} ${curve}`;
  const areaPath = `M ${roundCoord(pts[0].x)},${roundCoord(yBase)} L ${start} ${curve} L ${roundCoord(pts[n - 1].x)},${roundCoord(yBase)} Z`;
  return { linePath, areaPath };
}

/**
 * Computes responsive SVG coordinates, ticks, and gap-safe smooth area/line segments
 * for a 7-day intake or milk series. Null entries break segments cleanly without
 * interpolating through or dropping to `0`.
 */
export function buildAreaChartGeometry({
  values,
  width,
  height,
  padding,
  targetValue = null,
}: {
  values: readonly (number | null)[];
  width: number;
  height: number;
  padding: ChartPadding;
  targetValue?: number | null;
}): AreaChartGeometry {
  const plotWidth = Math.max(1, width - padding.left - padding.right);
  const plotHeight = Math.max(1, height - padding.top - padding.bottom);
  const yBase = padding.top + plotHeight;

  let rawMax = targetValue != null && Number.isFinite(targetValue) ? targetValue : 0;
  for (const v of values) {
    if (v != null && Number.isFinite(v) && v > rawMax) {
      rawMax = v;
    }
  }

  const yMax = niceCeil(rawMax);
  const yTicks = [0, Math.round((yMax / 2) * 10) / 10, yMax];

  const toY = (v: number) =>
    padding.top + plotHeight - (clamp(v, 0, yMax) / yMax) * plotHeight;

  const n = values.length;
  const toX = (i: number) =>
    n <= 1 ? padding.left + plotWidth / 2 : padding.left + (i / (n - 1)) * plotWidth;

  const points: (ChartPoint | null)[] = values.map((v, index) => {
    if (v == null || !Number.isFinite(v)) return null;
    return {
      index,
      value: v,
      x: toX(index),
      y: toY(v),
    };
  });

  const segments: ChartSegment[] = [];
  let current: ChartPoint[] = [];
  for (const pt of points) {
    if (pt == null) {
      if (current.length > 0) {
        const { linePath, areaPath } = buildSmoothSegmentPaths(current, padding.top, yBase);
        segments.push({ points: current, linePath, areaPath });
        current = [];
      }
    } else {
      current.push(pt);
    }
  }
  if (current.length > 0) {
    const { linePath, areaPath } = buildSmoothSegmentPaths(current, padding.top, yBase);
    segments.push({ points: current, linePath, areaPath });
  }

  const targetY =
    targetValue != null && Number.isFinite(targetValue) ? toY(targetValue) : null;

  return {
    width,
    height,
    yBase,
    yMax,
    yTicks,
    targetY,
    points,
    segments,
  };
}
