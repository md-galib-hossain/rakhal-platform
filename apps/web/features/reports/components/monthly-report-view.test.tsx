import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import bn from "@/i18n/messages/bn.json";
import en from "@/i18n/messages/en.json";
import type { ReportDetail, ReportMonth } from "../types";
import { MonthlyReportView } from "./monthly-report-view";

const state = vi.hoisted(() => ({
  months: {} as Record<string, unknown>,
  report: {} as Record<string, unknown>,
  access: {} as Record<string, unknown>,
  make: vi.fn(),
  param: null as string | null,
}));

vi.mock("nuqs", () => ({ parseAsString: {}, useQueryState: () => [state.param, vi.fn()] }));
vi.mock("../hooks/use-report-months", () => ({ useReportMonths: () => state.months }));
vi.mock("../hooks/use-report", () => ({ useReport: () => state.report }));
vi.mock("../hooks/use-reports-access", () => ({ useReportsAccessState: () => state.access }));
vi.mock("../hooks/use-make-report", () => ({
  useMakeReport: () => ({ mutate: state.make, reset: vi.fn(), isPending: false, isError: false }),
}));
vi.mock("../hooks/use-download-report", () => ({ useDownloadReport: () => ({ mutate: vi.fn(), isPending: false }) }));

const period = (month: string) => ({ start: "", end: "", startDate: `${month}-01`, endDate: `${month}-28`, timezone: "Asia/Dhaka", label: "" });

const completed = {
  id: "r1",
  status: "COMPLETED",
  hasPdf: true,
  errorCategory: null,
  payload: {
    farm: { id: "f", name: "Demo Farm", timezone: "Asia/Dhaka" },
    period: period("2025-12"),
    previousPeriod: period("2025-11"),
    generatedAt: "2026-01-01T02:00:00.000Z",
    includesFinance: true,
    exceptions: [],
    dataQuality: { coverage: { expected: 10, recorded: 8 }, notes: [] },
    sections: [
      {
        id: "finance",
        domain: "finance",
        titleKey: "reports.section.finance",
        metrics: [{ metricId: "finance.net_cash_flow", value: { state: "value", value: -500, unit: "BDT" }, source: null, comparison: null }],
      },
      {
        id: "health",
        domain: "health",
        titleKey: "reports.section.health",
        metrics: [{ metricId: "health.treatment_cost", value: { state: "missing", reason: "x" }, source: null, comparison: null }],
      },
    ],
  },
} as unknown as ReportDetail;

const months = (items: ReportMonth[]) => ({ data: { items }, error: null, isPending: false, refetch: vi.fn() });

function show(locale: "en" | "bn" = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : bn}>
      <MonthlyReportView />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  state.param = null;
  state.make.mockReset();
  state.months = months([{ month: "2025-12", report: completed }, { month: "2025-11", report: null }]);
  state.report = { data: completed, error: null, pollTimedOut: false, isFetching: false, refetch: vi.fn() };
  state.access = { ready: true, canRead: true, canCreate: true, canViewFinance: true, canUseFeature: true, planBlocked: false };
});

describe("MonthlyReportView", () => {
  it("shows the newest month, with Download, and never prints a missing figure as 0", () => {
    show();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Month" })).toHaveTextContent("December 2025");
    const health = screen.getByRole("table", { name: "Health" });
    expect(within(health).getByText("Not recorded")).toBeInTheDocument();
    expect(screen.getAllByText("-৳500").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
  });

  it("renders in Bangla", () => {
    show("bn");
    expect(screen.getByRole("heading", { level: 1, name: "মাসিক রিপোর্ট" })).toBeInTheDocument();
    expect(screen.getByText("যেদিকে নজর দরকার")).toBeInTheDocument();
  });

  it("hides money from a viewer without finance access", () => {
    state.access = { ...state.access, canViewFinance: false };
    show();
    expect(screen.queryByText("-৳500")).not.toBeInTheDocument();
  });

  it("offers to prepare a month that has no report", () => {
    state.param = "2025-11";
    show();
    fireEvent.click(screen.getByRole("button", { name: "Prepare November 2025 report" }));
    expect(state.make).toHaveBeenCalledWith({ month: "2025-11" });
    expect(screen.queryByRole("button", { name: "Download PDF" })).not.toBeInTheDocument();
  });

  it("says so when the user may not prepare one", () => {
    state.param = "2025-11";
    state.access = { ...state.access, canCreate: false };
    show();
    expect(screen.getByText(en.reportsMonthly.missing.noPermission)).toBeInTheDocument();
  });

  it("points to the plans when the plan blocks preparing", () => {
    state.param = "2025-11";
    state.access = { ...state.access, planBlocked: true };
    show();
    expect(screen.getByRole("link", { name: "View plans" })).toBeInTheDocument();
  });

  it("retries a failed month", () => {
    state.months = months([{ month: "2025-12", report: { ...completed, status: "FAILED" } }]);
    state.report = { ...state.report, data: { ...completed, status: "FAILED", payload: null } };
    show();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(state.make).toHaveBeenCalledWith({ month: "2025-12" });
  });

  it("shows progress while the report is queued", () => {
    state.report = { ...state.report, data: { ...completed, status: "QUEUED", payload: null } };
    show();
    expect(screen.getByRole("status")).toHaveTextContent("Preparing the December 2025 report");
  });

  it("shows one load error with one retry", () => {
    state.report = { ...state.report, data: undefined, error: new Error("boom") };
    show();
    expect(screen.getAllByRole("button", { name: /retry|try again/i })).toHaveLength(1);
  });

  it("explains when no month has finished", () => {
    state.months = months([]);
    show();
    expect(screen.getByText("No finished month yet")).toBeInTheDocument();
  });

  it("shows no access without reports.read", () => {
    state.access = { ...state.access, canRead: false };
    show();
    expect(screen.getByText("No access to reports")).toBeInTheDocument();
  });

  it("rebuilds a finished report with Update report", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Update report" }));
    expect(state.make).toHaveBeenCalledWith({ month: "2025-12", refresh: true });
  });

  it("labels the update action in Bangla", () => {
    show("bn");
    expect(screen.getByRole("button", { name: "রিপোর্ট হালনাগাদ করুন" })).toBeInTheDocument();
  });

  it.each([
    ["without reports.create", { canCreate: false }],
    ["without the plan feature", { canUseFeature: false, planBlocked: true }],
  ])("offers no update %s", (_name, override) => {
    state.access = { ...state.access, ...override };
    show();
    expect(screen.queryByRole("button", { name: "Update report" })).not.toBeInTheDocument();
  });

  it("never asks a user without reports.create to upgrade", () => {
    state.param = "2025-11";
    state.access = { ...state.access, canCreate: false, canUseFeature: false, planBlocked: true };
    show();
    expect(screen.getByText(en.reportsMonthly.missing.noPermission)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View plans" })).not.toBeInTheDocument();
  });

  it("keeps a loaded report on screen when a background refetch fails", () => {
    state.months = { ...(state.months as object), error: new Error("months") };
    state.report = { ...state.report, error: new Error("detail") };
    show();
    expect(screen.getByRole("table", { name: "Health" })).toBeInTheDocument();
    expect(screen.queryByText("Could not load the report")).not.toBeInTheDocument();
  });
});
