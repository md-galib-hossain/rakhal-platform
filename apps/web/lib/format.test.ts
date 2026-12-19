import { describe, expect, it } from "vitest";
import { formatDate, formatMoney, formatNumber, formatQuantity } from "./format";

describe("formatMoney", () => {
  it("groups as lakhs with Latin digits and a ৳ prefix in bn", () => {
    expect(formatMoney(1250000, "bn")).toBe("৳12,50,000");
  });
  it("groups as lakhs with a ৳ prefix in en", () => {
    expect(formatMoney(119000, "en")).toBe("৳1,19,000");
  });
  it("has no decimals", () => {
    expect(formatMoney(12000.5, "en")).toBe("৳12,001");
  });
});

describe("formatNumber", () => {
  it("uses Latin digits in bn", () => {
    expect(formatNumber(84.5, "bn")).toBe("84.5");
  });
});

describe("formatDate", () => {
  it("renders Bengali month names with Latin digits in bn", () => {
    expect(formatDate("2026-07-09T00:00:00Z", "bn")).toContain("জুল");
    expect(formatDate("2026-07-09T00:00:00Z", "bn")).not.toMatch(/[০-৯]/);
  });
});

describe("formatQuantity", () => {
  it("rounds float noise and long fractions to 2 decimals", () => {
    expect(formatQuantity(347.00001000000003)).toBe("347");
    expect(formatQuantity(9.914286)).toBe("9.91");
    expect(formatQuantity(11.84)).toBe("11.84");
    expect(formatQuantity(0)).toBe("0");
  });
  it("groups as lakhs with Latin digits in both locales", () => {
    expect(formatQuantity(123456.5, "en")).toBe("1,23,456.5");
    expect(formatQuantity(123456.5, "bn")).toBe("1,23,456.5");
  });
  it("returns an empty string for a non-finite value", () => {
    expect(formatQuantity(Number.NaN)).toBe("");
  });
});
