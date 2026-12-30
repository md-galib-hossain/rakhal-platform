import { describe, expect, it } from "vitest";
import { isTerminalStatus, isValueMetric, isPendingStatus } from "../types";
import { fallbackReportFilename, parseContentDispositionFilename } from "./filename";
import { humanizeMetricId, metricLabelKey, resolveBackendKey, resolveMetricLabel, sourceLabelKey } from "./labels";
import type { ReportTranslator } from "./labels";

describe("parseContentDispositionFilename", () => {
  const fb = "fallback.pdf";
  it("reads a quoted filename", () => {
    expect(parseContentDispositionFilename('attachment; filename="Rakhal-Report-2026-10.pdf"', fb)).toBe("Rakhal-Report-2026-10.pdf");
  });
  it("reads an unquoted filename", () => {
    expect(parseContentDispositionFilename("attachment; filename=report.pdf", fb)).toBe("report.pdf");
  });
  it("prefers RFC 5987 filename* and decodes it", () => {
    expect(
      parseContentDispositionFilename("attachment; filename=\"x.pdf\"; filename*=UTF-8''%E0%A6%B0%E0%A6%BF%E0%A6%AA%E0%A7%8B%E0%A6%B0%E0%A7%8D%E0%A6%9F.pdf", fb),
    ).toBe("রিপোর্ট.pdf");
  });
  it("falls back when missing, empty or malformed", () => {
    expect(parseContentDispositionFilename(null, fb)).toBe(fb);
    expect(parseContentDispositionFilename("attachment", fb)).toBe(fb);
    expect(parseContentDispositionFilename('attachment; filename=""', fb)).toBe(fb);
    expect(parseContentDispositionFilename("attachment; filename*=UTF-8''%E0%A6", fb)).toBe(fb);
  });
  it("never lets a header name a path", () => {
    expect(parseContentDispositionFilename('attachment; filename="../../etc/passwd"', fb)).toBe("_.._etc_passwd");
    expect(parseContentDispositionFilename('attachment; filename="a\\b.pdf"', fb)).not.toMatch(/[\\/]/);
  });
  it("builds a safe fallback name from the id", () => {
    expect(fallbackReportFilename("abc-123")).toBe("report-abc-123.pdf");
    expect(fallbackReportFilename("a/../b")).toBe("report-a..b.pdf");
  });
});

describe("status helpers", () => {
  it("terminal vs pending", () => {
    expect(isTerminalStatus("COMPLETED")).toBe(true);
    expect(isTerminalStatus("FAILED")).toBe(true);
    expect(isTerminalStatus("QUEUED")).toBe(false);
    expect(isPendingStatus("PROCESSING")).toBe(true);
    expect(isPendingStatus("COMPLETED")).toBe(false);
  });
  it("metric type guard narrows only the value state", () => {
    expect(isValueMetric({ state: "value", value: 0, unit: "L" })).toBe(true);
    expect(isValueMetric({ state: "missing", reason: "x" })).toBe(false);
    expect(isValueMetric({ state: "not_applicable" })).toBe(false);
  });
});

describe("label helpers", () => {
  const t = Object.assign((k: string) => `T(${k})`, { has: (k: string) => k === "reports.metrics.milk.total_yield.label" || k === "reports.dq.scope_empty" }) as ReportTranslator;
  it("builds keys for known ids only", () => {
    expect(metricLabelKey("milk.total_yield")).toBe("reports.metrics.milk.total_yield.label");
    expect(metricLabelKey("finance.expenses_by_category.SALARY")).toBe("reports.metrics.finance.expenses_by_category.SALARY.label");
    expect(metricLabelKey("finance.expenses_by_category.NOPE")).toBeNull();
    expect(metricLabelKey("milk.brand_new")).toBeNull();
  });
  it("falls back to a humanized label for unknown ids and missing translations", () => {
    expect(resolveMetricLabel("milk.total_yield", t)).toBe("T(reports.metrics.milk.total_yield.label)");
    expect(resolveMetricLabel("milk.brand_new_thing", t)).toBe("Brand new thing");
    expect(resolveMetricLabel("health.cases_opened", t)).toBe("Cases opened");
    expect(humanizeMetricId("")).toBe("");
  });
  it("resolves backend keys, humanizes unknown keys, passes free text through", () => {
    expect(resolveBackendKey("reports.dq.scope_empty", t)).toBe("T(reports.dq.scope_empty)");
    expect(resolveBackendKey("reports.dq.brand_new_unknown_key", t)).toBe("Brand new unknown key");
    expect(resolveBackendKey("no per-cow feeding rows in period", t)).toBe("no per-cow feeding rows in period");
    expect(resolveBackendKey(null, t)).toBe("");
  });
  it("source keys: known only; offeredMinusRefusal exists", () => {
    expect(sourceLabelKey("offeredMinusRefusal")).toBe("reports.sources.offeredMinusRefusal");
    expect(sourceLabelKey("mystery")).toBeNull();
    expect(sourceLabelKey(null)).toBeNull();
  });
});
