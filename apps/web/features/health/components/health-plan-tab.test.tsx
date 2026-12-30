import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "@/i18n/messages/en.json";
import type { HealthPlanListItem, HealthPlanStats } from "../types";
import { HealthPlanTab } from "./health-plan-tab";

// Radix select measures with ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const h = vi.hoisted(() => ({
  filtersSeen: [] as Array<Record<string, unknown>>,
  page: { items: [] as unknown[], totalPages: 1, goToPage: vi.fn(), isLoading: false, isError: false },
}));

vi.mock("../hooks/use-health", () => ({
  useHealthPlansPagedList: (filters: Record<string, unknown>) => {
    h.filtersSeen.push(filters);
    return { items: h.page.items, page: 1, totalPages: h.page.totalPages, pageSize: 10, setPageSize: vi.fn(), goToPage: h.page.goToPage, isLoading: h.page.isLoading, isError: h.page.isError, isFetching: false, refetch: vi.fn() };
  },
}));
vi.mock("./health-plan-card", () => ({ HealthPlanCard: ({ plan }: { plan: { name: string } }) => <div data-testid="card">{plan.name}</div> }));
vi.mock("./create-health-plan-dialog", () => ({ CreateHealthPlanDialog: () => null }));
vi.mock("./apply-health-plan-dialog", () => ({ ApplyHealthPlanDialog: () => null }));
vi.mock("@rakhal/ui/shared/pagination", () => ({
  Pagination: ({ onPageChange }: { onPageChange: (page: number) => void }) => (
    <button type="button" onClick={() => onPageChange(2)}>
      next-page
    </button>
  ),
}));

const stats = (over: Partial<HealthPlanStats> = {}): HealthPlanStats => ({
  kind: "TREATMENT",
  appliedTo: 1,
  inProgress: 1,
  recovered: null,
  mortality: null,
  recoveryRate: null,
  completed: null,
  due: null,
  coverageRate: null,
  stepsDue: 0,
  stepsOverdue: 0,
  nextDueDate: null,
  ...over,
});
const plan = (name: string, over: Partial<HealthPlanStats> = {}) => ({ id: name, name, stats: stats(over) }) as unknown as HealthPlanListItem;

function renderTab() {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Dhaka">
      <HealthPlanTab />
    </NextIntlClientProvider>,
  );
}
const lastFilters = () => h.filtersSeen.at(-1) ?? {};

describe("HealthPlanTab - Plans", () => {
  beforeEach(() => {
    h.filtersSeen = [];
    h.page = { items: [], totalPages: 1, goToPage: vi.fn(), isLoading: false, isError: false };
  });

  it("filters on the server by kind, and the chip removes it", async () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(await screen.findByText("Kind"));
    fireEvent.click(await screen.findByText("Prevention"));
    expect(lastFilters()).toMatchObject({ kind: "PREVENTION" });
    fireEvent.click(screen.getByLabelText("Remove Prevention"));
    expect(lastFilters().kind).toBeUndefined();
  });

  it("search goes to the server", async () => {
    renderTab();
    fireEvent.change(screen.getByPlaceholderText("Find a plan by name"), { target: { value: "  mast " } });
    await waitFor(() => expect(lastFilters()).toMatchObject({ search: "mast" }));
  });

  it("keeps the server's order", () => {
    h.page.items = [plan("Quiet"), plan("Late", { stepsOverdue: 1 })];
    renderTab();
    expect(screen.getAllByTestId("card").map((c) => c.textContent)).toEqual(["Quiet", "Late"]);
  });

  it("a filter with no match offers to clear it", async () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(await screen.findByText("Kind"));
    fireEvent.click(await screen.findByText("Treatment"));
    expect(screen.getByText("No plans match")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(lastFilters().kind).toBeUndefined();
  });

  it("an empty list says so, with New plan in the toolbar", () => {
    renderTab();
    expect(screen.getByText("No plans")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New plan" })).toBeTruthy();
  });

  it("pages only when there is more than one page", () => {
    h.page.items = [plan("A")];
    h.page.totalPages = 3;
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "next-page" }));
    expect(h.page.goToPage).toHaveBeenCalledWith(2);
  });

  it("shows an error with a retry instead of an empty list", () => {
    h.page.isError = true;
    renderTab();
    expect(screen.getByText("Could not load plans.")).toBeTruthy();
  });
});
