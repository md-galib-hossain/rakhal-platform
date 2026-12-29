import { describe, expect, it } from "vitest";
import { monthLabel } from "./month";

describe("monthLabel", () => {
  it("names the month in both locales, from a month or a date", () => {
    expect(monthLabel("2026-11", "en")).toBe("November 2026");
    expect(monthLabel("2026-01-01", "en")).toBe("January 2026");
    expect(monthLabel("2026-11", "bn")).toContain("2026");
    expect(monthLabel("2026-11", "bn")).toContain("নভেম্বর");
  });
  it("passes bad input through", () => {
    expect(monthLabel("soon", "en")).toBe("soon");
  });
});
