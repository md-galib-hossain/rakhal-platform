import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "@/i18n/messages/en.json";
import bn from "@/i18n/messages/bn.json";
import type { AppliedStatus } from "../round-model";
import type { ProtocolRound } from "../types";
import { MedicineWorkTab } from "./medicine-work-tab";

const h = vi.hoisted(() => ({
  rounds: {} as Record<string, unknown[]>,
  loose: [] as unknown[],
  isError: false,
  refetch: vi.fn(),
  calls: [] as Array<[Record<string, unknown>, boolean]>,
}));

vi.mock("../hooks/use-health", () => ({
  useRoundList: (filters: { status: string; bucket?: string }, enabled = true) => {
    h.calls.push([filters, enabled]);
    const items = enabled ? (h.rounds[filters.bucket ?? "finished"] ?? []) : [];
    return { data: { pages: [{ items }] }, isLoading: false, isError: h.isError, isSuccess: enabled && !h.isError, hasNextPage: false, refetch: h.refetch };
  },
  useHealthTasks: () => ({ data: { items: h.loose, meta: { hasNextPage: false } }, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("./protocol-sheet", () => ({
  OPEN_STEP_STATUSES: ["PENDING"],
  ProtocolSheet: ({ target }: { target: { kind: string; round?: { roundKey: string } } | null }) =>
    target ? <div data-testid="sheet">{target.kind === "round" ? target.round?.roundKey : "loose"}</div> : null,
}));
vi.mock("./apply-health-plan-dialog", () => ({ ApplyHealthPlanDialog: () => null }));

const round = (key: string, name: string, over: Partial<ProtocolRound> = {}) =>
  ({
    roundKey: key,
    healthPlan: { id: "p", name, category: "VACCINATION", deletedAt: null },
    kind: "PREVENTION",
    startDate: "2026-10-02",
    animalCount: 12,
    stepsTotal: 6,
    stepsDone: 1,
    stepsOverdue: 0,
    stepsDueToday: 0,
    nextDueDate: null,
    status: "RUNNING",
    ...over,
  }) as ProtocolRound;

function renderTab(props: { status?: AppliedStatus | null; lateOnly?: boolean; openRoundKey?: string; locale?: "en" | "bn" } = {}) {
  const onRoundOpened = vi.fn();
  const onShowPlans = vi.fn();
  const locale = props.locale ?? "en";
  const view = render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : bn} timeZone="Asia/Dhaka">
      <MedicineWorkTab
        status={props.status ?? null}
        lateOnly={props.lateOnly}
        openRoundKey={props.openRoundKey}
        onRoundOpened={onRoundOpened}
        onStatusChange={vi.fn()}
        onShowPlans={onShowPlans}
      />
    </NextIntlClientProvider>,
  );
  return { ...view, onRoundOpened, onShowPlans };
}

const groups = () => screen.queryAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

describe("MedicineWorkTab", () => {
  beforeEach(() => {
    h.rounds = {
      late: [round("a", "FMD vaccine", { stepsOverdue: 2 })],
      today: [round("b", "Deworming", { stepsDueToday: 3 })],
      later: [round("c", "Booster plan", { nextDueDate: "2026-10-09" })],
      finished: [round("d", "Old vaccine", { status: "FINISHED" })],
    };
    h.loose = [];
    h.isError = false;
    h.calls = [];
    h.refetch.mockReset();
  });

  it("groups running courses into Late, Today and Later, most urgent first from the server", () => {
    renderTab();
    expect(groups()).toEqual(["Late", "Today", "Later"]);
    expect(h.calls).toContainEqual([expect.objectContaining({ bucket: "late", sort: "urgency", status: "RUNNING" }), true]);
    expect(screen.queryByText("Old vaccine")).toBeNull();
  });

  it.each([
    [{ status: "needs" as const }, ["Late", "Today"]],
    [{ status: "upcoming" as const }, ["Later"]],
    [{ status: "finished" as const }, ["Finished"]],
    [{ lateOnly: true }, ["Late"]],
  ])("the filter or an old link %o shows %o", (props, expected) => {
    renderTab(props);
    expect(groups()).toEqual(expected);
  });

  it("a row opens that course's sheet", () => {
    renderTab();
    fireEvent.click(screen.getByText("FMD vaccine").closest("button")!);
    expect(screen.getByTestId("sheet").textContent).toBe("a");
  });

  it("due steps with no course sit in the same groups", () => {
    h.rounds = {};
    h.loose = [{ id: "t", title: "Check hoof", taskType: "CHECKUP", medicineName: null, status: "PENDING", dueDateTime: "2020-01-01T06:00:00.000Z" }];
    renderTab();
    expect(groups()).toEqual(["Late"]);
    const late = screen.getByRole("region", { name: "Late" });
    expect(within(late).getByText("Not part of a course · 1 animal")).toBeTruthy();
    fireEvent.click(within(late).getByText("Check hoof").closest("button")!);
    expect(screen.getByTestId("sheet").textContent).toBe("loose");
  });

  it("a ?round= link opens that course, even outside the shown groups, and hands the param back", () => {
    const { onRoundOpened } = renderTab({ status: "needs", openRoundKey: "c" });
    expect(screen.getByTestId("sheet").textContent).toBe("c");
    expect(onRoundOpened).toHaveBeenCalled();
  });

  it("nothing to do offers Plans", () => {
    h.rounds = {};
    const { onShowPlans } = renderTab();
    expect(screen.getByText("No medicine work")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go to Plans" }));
    expect(onShowPlans).toHaveBeenCalled();
  });

  it("one error with one retry", () => {
    h.isError = true;
    renderTab();
    expect(screen.getByText("Could not load the medicine work.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /retry|try again/i }));
    expect(h.refetch).toHaveBeenCalled();
  });

  it("renders in Bangla with no missing-message keys", () => {
    const { container } = renderTab({ locale: "bn" });
    expect(container.textContent).not.toMatch(/health\./);
  });
});
