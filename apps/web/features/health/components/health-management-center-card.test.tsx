import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { withNuqsTestingAdapter } from "nuqs/adapters/testing";
import en from "@/i18n/messages/en.json";
import { HealthManagementCenterCard, parseHealthTab } from "./health-management-center-card";

vi.mock("./treatments-tab", () => ({ TreatmentsTab: () => <div data-testid="tab-treatments" /> }));
vi.mock("./medicine-work-tab", () => ({
  MedicineWorkTab: ({ status, lateOnly }: { status: string | null; lateOnly: boolean }) => <div data-testid="tab-protocols">status={status ?? "none"};late={String(lateOnly)}</div>,
}));
vi.mock("./health-plan-tab", () => ({ HealthPlanTab: () => <div data-testid="tab-plans" /> }));
vi.mock("./herd-health-sheet", () => ({ HerdHealthSheet: ({ open }: { open: boolean }) => (open ? <div data-testid="herd-sheet" /> : null) }));
vi.mock("../hooks/use-health", () => ({ useHealthSummary: () => ({ data: { sick: { animals: 4 }, work: { late: 2, today: 1, later: 9 }, herd: { animals: 20, healthy: 16, healthyPct: 80 }, due: { animals: 3 }, withholding: { animals: 2 } } }) }));

function renderCard(search = "") {
  const Adapter = withNuqsTestingAdapter({ searchParams: search });
  render(
    <Adapter>
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Dhaka">
        <HealthManagementCenterCard onManageCase={vi.fn()} onReportSickness={vi.fn()} onRecordTreatment={vi.fn()} />
      </NextIntlClientProvider>
    </Adapter>,
  );
}

describe("HealthManagementCenterCard - three tabs", () => {
  it("has Sick animals, Medicine work and Plans, with the sick and late+today badges", () => {
    renderCard();
    expect(screen.getByRole("tab", { name: /Sick animals/ }).textContent).toBe("Sick animals4");
    expect(screen.getByRole("tab", { name: /Medicine work/ }).textContent).toBe("Medicine work3");
    expect(screen.getByRole("tab", { name: "Plans" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /80%.*16 of 20.*Healthy/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /4.*Sick now/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /3.*Vaccine/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /2.*Do not sell/ })).toBeTruthy();
  });

  it("opens on Sick animals", () => {
    renderCard();
    expect(screen.getByTestId("tab-treatments")).toBeTruthy();
    expect(screen.queryByTestId("herd-sheet")).toBeNull();
  });

  it.each([
    ["?healthTab=treatments", "tab-treatments"],
    ["?healthTab=sickBay", "tab-treatments"],
    ["?healthTab=protocols&date=2026-10-02", "tab-protocols"],
    ["?healthTab=schedule", "tab-protocols"],
    ["?status=needs", "tab-protocols"],
    ["?round=app:r1", "tab-protocols"],
    ["?healthTab=plans", "tab-plans"],
  ])("old or deep link %s lands on %s", (search, tab) => {
    renderCard(search);
    expect(screen.getByTestId(tab)).toBeTruthy();
  });

  it("an old ?healthTab=insights link opens Herd health", () => {
    renderCard("?healthTab=insights");
    expect(screen.getByTestId("herd-sheet")).toBeTruthy();
  });

  it("an old overdue reminder asks Medicine work for the late group only", () => {
    renderCard("?healthTab=protocols&bucket=overdue");
    expect(screen.getByTestId("tab-protocols").textContent).toContain("late=true");
  });
});

describe("parseHealthTab", () => {
  it("maps retired values and rejects unknown ones", () => {
    expect(parseHealthTab("schedule")).toBe("protocols");
    expect(parseHealthTab("insights")).toBe("treatments");
    expect(parseHealthTab("plans")).toBe("plans");
    expect(parseHealthTab("nonsense")).toBeNull();
    expect(parseHealthTab(null)).toBeNull();
  });
});
