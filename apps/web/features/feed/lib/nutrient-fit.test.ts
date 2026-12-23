import { describe, expect, it } from "vitest";
import type { FormulaTotals, Requirements } from "./formula-math";
import { bandsFromSettings, classifyDelta, DEFAULT_FIT_BANDS, nutrientFitRows } from "./nutrient-fit";

const totals = (over: Partial<FormulaTotals>): FormulaTotals =>
  ({ dmKg: 0, cpKg: 0, meMj: 0, fatKg: 0, ndfKg: 0, totalCostTk: 0, ...over }) as FormulaTotals;
const req: Requirements = { dmKg: 17.85, cpKg: 2.13, meMj: 155.65, ndfKg: 5.35, fatKg: 0.5 };

describe("classifyDelta", () => {
  it("is ok inside the band, warn up to twice it, bad beyond", () => {
    expect(classifyDelta(95, 100, 10, 10)).toEqual({ deltaPct: -5, severity: "ok" });
    expect(classifyDelta(85, 100, 10, 10).severity).toBe("warn");
    expect(classifyDelta(70, 100, 10, 10).severity).toBe("bad");
    expect(classifyDelta(115, 100, 10, 20).severity).toBe("ok");
    expect(classifyDelta(140, 100, 10, 10).severity).toBe("bad");
  });
  it("rounds to one decimal before banding (the number the user sees)", () => {
    expect(classifyDelta(89.96, 100, 10, 10)).toEqual({ deltaPct: -10, severity: "ok" });
  });
});

describe("nutrientFitRows", () => {
  it("reports short protein and over energy, with the unmeasured dash", () => {
    const rows = nutrientFitRows(
      totals({ dmKg: 17.85, cpKg: 2.13 * 0.76, meMj: 155.65 * 1.4, ndfKg: 5.35, fatKg: 0 }),
      req,
      new Set(["fat"]),
    );
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.dm).toMatchObject({ deltaPct: 0, state: "ok" });
    expect(by.cp).toMatchObject({ deltaPct: -24, state: "bad" });
    expect(by.me).toMatchObject({ deltaPct: 40, state: "bad" });
    expect(by.fat).toEqual({ id: "fat", deltaPct: null, state: "unknown" });
  });
  it("skips a nutrient with no requirement", () => {
    const rows = nutrientFitRows(totals({}), { ...req, ndfKg: 0, fatKg: 0 }, new Set());
    expect(rows.map((r) => r.id)).toEqual(["dm", "cp", "me"]);
  });
  it("uses the farm's own bands", () => {
    const bands = { ...DEFAULT_FIT_BANDS, cpBelowPct: 30 };
    const rows = nutrientFitRows(totals({ dmKg: 17.85, cpKg: 2.13 * 0.76, meMj: 155.65 }), req, new Set(), bands);
    expect(rows.find((r) => r.id === "cp")?.state).toBe("ok");
  });
});

describe("bandsFromSettings", () => {
  it("reads alert*Pct and falls back for anything missing or not a number", () => {
    const b = bandsFromSettings({ alertProteinBelowPct: 15, alertEnergyAbovePct: "x" });
    expect(b.cpBelowPct).toBe(15);
    expect(b.meAbovePct).toBe(DEFAULT_FIT_BANDS.meAbovePct);
    expect(bandsFromSettings(undefined)).toEqual(DEFAULT_FIT_BANDS);
  });
});
