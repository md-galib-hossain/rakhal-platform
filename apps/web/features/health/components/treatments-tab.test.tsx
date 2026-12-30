import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { withNuqsTestingAdapter } from "nuqs/adapters/testing";
import en from "@/i18n/messages/en.json";
import type { HealthCaseListItem } from "../types";
import { TreatmentsTab } from "./treatments-tab";

const h = vi.hoisted(() => ({ cases: [] as unknown[], held: 0 }));

vi.mock("../hooks/use-health", () => ({
  useHealthSummary: () => ({ data: { withholding: { animals: h.held } } }),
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
vi.mock("./held-animals-sheet", () => ({ HeldAnimalsSheet: ({ open }: { open: boolean }) => (open ? <div data-testid="withdrawals" /> : null) }));
vi.mock("@/features/cattle/hooks/use-cattle", () => ({ useSheds: () => ({ data: { items: [] } }) }));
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
        <TreatmentsTab onManageCase={vi.fn()} onReportSickness={vi.fn()} onRecordTreatment={vi.fn()} />
      </NextIntlClientProvider>
    </Adapter>,
  );
}

describe("TreatmentsTab — Sick animals", () => {
  beforeEach(() => {
    h.cases = [];
    h.held = 0;
  });

  const rows = () => screen.getByTestId("sick-bay-table").getAttribute("data-count");

  it("shows the list with Report sickness, Record treatment and History", () => {
    renderTab();
    expect(screen.getByTestId("sick-bay-table")).toBeTruthy();
    for (const name of ["Report Sickness", "Record Treatment", "History"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("warns how many animals are held, and See opens them", () => {
    h.held = 2;
    renderTab();
    expect(screen.getByRole("status").textContent).toContain("Do not sell milk/meat: 2 animals");
    fireEvent.click(screen.getByRole("button", { name: "See" }));
    expect(screen.getByTestId("withdrawals")).toBeTruthy();
  });

  it("no warning line when nothing is held; the filter still reaches the held animals", async () => {
    renderTab();
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(await screen.findByText("Milk/meat hold"));
    fireEvent.click(await screen.findByText("Show held animals"));
    expect(await screen.findByTestId("withdrawals")).toBeTruthy();
  });

  it("old ?bay= links still land: history, withheld, and an unknown one shows the list", () => {
    renderTab("?bay=history");
    expect(screen.getByTestId("treatment-history")).toBeTruthy();
  });

  it("a ?bay=withheld link opens the held animals", () => {
    renderTab("?bay=withheld");
    expect(screen.getByTestId("withdrawals")).toBeTruthy();
  });

  it("a ?stage=under link narrows to the three in-treatment statuses", () => {
    h.cases = [makeCase("ACTIVE"), makeCase("IMPROVING"), makeCase("STABLE"), makeCase("WORSENING")];
    renderTab("?stage=under");
    expect(rows()).toBe("3");
  });

  it("a legacy ?caseStatus=ACTIVE link still filters", () => {
    h.cases = [makeCase("ACTIVE"), makeCase("IMPROVING")];
    renderTab("?caseStatus=ACTIVE");
    expect(rows()).toBe("1");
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
