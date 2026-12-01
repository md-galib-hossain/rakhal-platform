import { describe, expect, it } from "vitest";
import { buildAreaChartGeometry } from "./intake-trend-chart";

const PADDING = { top: 12, right: 16, bottom: 28, left: 40 };

describe("buildAreaChartGeometry", () => {
  it("connects all logged points across null gaps into one continuous smooth spline and area path", () => {
    const geom = buildAreaChartGeometry({
      values: [10, 12, null, 14, 15, null, 11],
      width: 640,
      height: 200,
      padding: PADDING,
    });

    expect(geom.linePath).not.toBeNull();
    expect(geom.linePath).toMatch(/^M /);
    // 5 logged points -> 4 cubic Bezier segments connecting first logged day to last logged day
    expect(geom.linePath!.match(/ C /g)).toHaveLength(4);

    expect(geom.areaPath).not.toBeNull();
    expect(geom.areaPath).toMatch(/^M .* Z$/);

    // Null indices remain null in points array (so unlogged days render no dot)
    expect(geom.points[2]).toBeNull();
    expect(geom.points[5]).toBeNull();
    expect(geom.points.filter((p) => p !== null).map((p) => p.index)).toEqual([0, 1, 3, 4, 6]);
  });

  it("returns null linePath and areaPath when fewer than two points are logged", () => {
    const geom = buildAreaChartGeometry({
      values: [null, 12, null],
      width: 640,
      height: 200,
      padding: PADDING,
    });

    expect(geom.linePath).toBeNull();
    expect(geom.areaPath).toBeNull();
    expect(geom.points[0]).toBeNull();
    expect(geom.points[1]?.value).toBe(12);
    expect(geom.points[2]).toBeNull();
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

    expect(geom.linePath).toBeNull();
    expect(geom.areaPath).toBeNull();
    expect(geom.points.every((p) => p === null)).toBe(true);
    expect(Number.isFinite(geom.yMax)).toBe(true);
  });
});
