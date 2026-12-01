import { describe, expect, it } from "vitest";
import { buildAreaChartGeometry } from "./intake-trend-chart";

const PADDING = { top: 12, right: 16, bottom: 28, left: 40 };

describe("buildAreaChartGeometry", () => {
  it("splits contiguous runs across null gaps without dropping to zero", () => {
    const geom = buildAreaChartGeometry({
      values: [10, 12, null, 14, 15, null, 11],
      width: 640,
      height: 200,
      padding: PADDING,
    });

    expect(geom.segments).toHaveLength(3);
    expect(geom.segments[0].points.map((p) => p.index)).toEqual([0, 1]);
    expect(geom.segments[0].linePath).toMatch(/^M /);
    expect(geom.segments[0].areaPath).toMatch(/^M .* Z$/);

    expect(geom.segments[1].points.map((p) => p.index)).toEqual([3, 4]);
    expect(geom.segments[1].linePath).toMatch(/^M /);

    // Single isolated logged day has a point but no bridging line/area path
    expect(geom.segments[2].points.map((p) => p.index)).toEqual([6]);
    expect(geom.segments[2].linePath).toBeNull();
    expect(geom.segments[2].areaPath).toBeNull();

    // Null indices remain null in points array
    expect(geom.points[2]).toBeNull();
    expect(geom.points[5]).toBeNull();
  });

  it("includes targetValue in yMax scaling and computes targetY inside plot bounds", () => {
    const geom = buildAreaChartGeometry({
      values: [8, 9, 10],
      width: 640,
      height: 200,
      padding: PADDING,
      targetValue: 18,
    });

    expect(geom.yMax).toBeGreaterThanOrEqual(18);
    expect(geom.targetY).not.toBeNull();
    expect(geom.targetY!).toBeGreaterThanOrEqual(PADDING.top);
    expect(geom.targetY!).toBeLessThanOrEqual(geom.yBase);
  });

  it("handles all-null values gracefully without NaN", () => {
    const geom = buildAreaChartGeometry({
      values: [null, null, null],
      width: 640,
      height: 200,
      padding: PADDING,
    });

    expect(geom.segments).toHaveLength(0);
    expect(geom.points.every((p) => p === null)).toBe(true);
    expect(Number.isFinite(geom.yMax)).toBe(true);
  });
});
