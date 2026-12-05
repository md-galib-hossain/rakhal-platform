import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { withNuqsTestingAdapter } from "nuqs/adapters/testing";
import en from "@/i18n/messages/en.json";
import type { HealthCaseListItem } from "../types";
import { TreatmentsTab } from "./treatments-tab";

const h = vi.hoisted(() => ({ cases: [] as unknown[] }));

vi.mock("../hooks/use-health", () => ({
  useHealthDashboard: () => ({ data: { sickBayCount: 3, safetyWithdrawalCount: 2 } }),
  useOpenCasesAll: () => ({
    data: { items: h.cases, truncated: false },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("./sick-bay-table", () => ({
  SickBayTable: ({ items }: { items: unknown[] }) => <div data-testid="sick-bay-table" data-count={items.length} />,
}));
vi.mock("./safety-withdrawal-tab", () => ({ SafetyWithdrawalSection: () => <div data-testid="withdrawals" /> }));
vi.mock("./treatment-history-table", () => ({ TreatmentHistorySection: () => <div data-testid="treatment-history" /> }));
vi.mock("@rakhal/ui/shared/pagination", () => ({
  Pagination: ({ page, onPageChange }: { page: number; onPageChange: (page: number) => void }) => (
    <button type="button" onClick={() => onPageChange(2)}>
      next-page {page}
    </button>
  ),
}));

function makeCase(status: HealthCaseListItem["status"]): HealthCaseListItem {
  return {
    id: `case-${status}-${Math.random()}`,
    caseCode: `HC-${status}`,
    note: null,
    condition: null,
    careType: "CURATIVE",
    priority: "LOW",
    status,
    shedId: null,
    shedName: null,
    startDate: new Date().toISOString(),
    expectedRecoveryDate: null,
    currentStep: 0,
    totalSteps: 0,
    progressPercentage: 0,
    symptoms: [],
    isSafetyWithholdingActive: false,
    cattle: { id: "cow", name: "Lali", tagNumber: "T-1", image: null },
    healthPlan: null,
    tasks: [],
  };
}

function renderTab(search = "") {
  const Adapter = withNuqsTestingAdapter({ searchParams: search });
  render(
    <Adapter>
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Dhaka">
        <TreatmentsTab search="" onManageCase={vi.fn()} />
      </NextIntlClientProvider>
    </Adapter>,
  );
}

describe("TreatmentsTab — one paged list at a time (RFE-141)", () => {
  beforeEach(() => {
    h.cases = [];
  });

  it("opens on the neutral All cases overview, not on every table stacked", () => {
    renderTab();
    expect(screen.getByTestId("sick-bay-table")).toBeTruthy();
    expect(screen.queryByTestId("withdrawals")).toBeNull();
    expect(screen.queryByText("Preventive Rounds")).toBeNull();
  });

  it("has three views: cases, history, and withheld", () => {
    renderTab();
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByRole("tab", { name: /Treatment History/i })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Preventive rounds/i })).toBeNull();
  });

  it("an old ?bay=rounds link falls back to the Sick Bay list instead of a blank tab", () => {
    renderTab("?bay=rounds");
    expect(screen.getByTestId("sick-bay-table")).toBeTruthy();
  });

  it("the pill counts are the server's counts, not the size of the page on screen", () => {
    renderTab();
    expect(screen.getByRole("tab", { name: /All cases/ }).textContent).toContain("3");
    expect(screen.getByRole("tab", { name: /Milk\/meat withheld/ }).textContent).toContain("2");
  });

  it("switching to Withheld swaps the list; a closed case's withdrawal is still reachable", () => {
    renderTab();
    fireEvent.click(screen.getByRole("tab", { name: /Milk\/meat withheld/ }));
    expect(screen.getByTestId("withdrawals")).toBeTruthy();
    expect(screen.queryByTestId("sick-bay-table")).toBeNull();
  });

  it("switching to History swaps to the treatment history list", () => {
    renderTab();
    fireEvent.click(screen.getByRole("tab", { name: /Treatment History/ }));
    expect(screen.getByTestId("treatment-history")).toBeTruthy();
    expect(screen.queryByTestId("sick-bay-table")).toBeNull();
  });

  it("a ?bay=history link opens treatment history directly", () => {
    renderTab("?bay=history");
    expect(screen.getByTestId("treatment-history")).toBeTruthy();
  });

  it("a ?bay=withheld link (from the stat strip) opens that list directly", () => {
    renderTab("?bay=withheld");
    expect(screen.getByTestId("withdrawals")).toBeTruthy();
  });

  it("the stage is an explicit choice: All cases is the default, Under treatment is not applied", () => {
    renderTab();
    expect(screen.getByRole("radio", { name: "All cases" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Under treatment" }).getAttribute("aria-checked")).toBe("false");
  });

  it("choosing Under treatment narrows the overview to the three in-treatment statuses", () => {
    h.cases = [makeCase("ACTIVE"), makeCase("IMPROVING"), makeCase("STABLE"), makeCase("WORSENING")];
    renderTab();
    expect(screen.getByTestId("sick-bay-table").getAttribute("data-count")).toBe("4");
    fireEvent.click(screen.getByRole("radio", { name: "Under treatment" }));
    expect(screen.getByTestId("sick-bay-table").getAttribute("data-count")).toBe("3");
  });

  it("choosing Awaiting treatment narrows the overview to ACTIVE cases", () => {
    h.cases = [makeCase("ACTIVE"), makeCase("IMPROVING"), makeCase("STABLE")];
    renderTab();
    fireEvent.click(screen.getByRole("radio", { name: "Awaiting treatment" }));
    expect(screen.getByTestId("sick-bay-table").getAttribute("data-count")).toBe("1");
  });

  it("a legacy ?caseStatus=ACTIVE link still filters and lights up Awaiting treatment", () => {
    h.cases = [makeCase("ACTIVE"), makeCase("IMPROVING")];
    renderTab("?caseStatus=ACTIVE");
    expect(screen.getByRole("radio", { name: "Awaiting treatment" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("sick-bay-table").getAttribute("data-count")).toBe("1");
  });

  it("the Sick Bay list pages once there is more than one page", () => {
    h.cases = Array.from({ length: 25 }, () => makeCase("ACTIVE"));
    renderTab();
    expect(screen.getByRole("button", { name: "next-page 1" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "next-page 1" }));
    expect(screen.getByRole("button", { name: "next-page 2" })).toBeTruthy();
  });

  it("no pager for a single page", () => {
    renderTab();
    expect(screen.queryByRole("button", { name: /next-page/ })).toBeNull();
  });
});
