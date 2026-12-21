import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { LabelsProvider } from "@rakhal/ui/lib/labels";
import { buildSharedLabels } from "@/test/shared-ui-providers";
import en from "@/i18n/messages/en.json";
import bn from "@/i18n/messages/bn.json";
import type { FarmEventItem } from "../hooks/use-farm-events";
import { EventsHubView } from "./events-hub-view";

// jsdom has no ResizeObserver; Radix Select measures its content with one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
// Radix Select scrolls the highlighted option into view; jsdom has no layout.
Element.prototype.scrollIntoView = vi.fn();
// jsdom lacks pointer-capture APIs that Radix Select touches on pointerdown.
Element.prototype.hasPointerCapture = vi.fn(() => false);
Element.prototype.releasePointerCapture = vi.fn();
Element.prototype.setPointerCapture = vi.fn();
// The row detail dialog checks the phone breakpoint (`useMediaQuery`); jsdom has no matchMedia.
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
});

const useFarmEvents = vi.fn();
vi.mock("../hooks/use-farm-events", () => ({
  useFarmEvents: (args: unknown) => useFarmEvents(args) as unknown,
}));

vi.mock("@/lib/auth/permissions", () => ({
  useCan: () => () => true,
}));

vi.mock("@/features/cattle/hooks/use-cattle", () => ({
  useSheds: () => ({ data: { items: [{ id: "s1", name: "Shed A" }] } }),
  useAnimalGroups: () => ({ data: { items: [{ id: "g1", name: "Milking Group" }] } }),
  useCattleDetail: () => ({ data: undefined, isError: false }),
  useCattleInfiniteList: () => ({
    items: [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    isNextPageError: false,
    fetchNextPage: vi.fn(),
  }),
}));

vi.mock("./record-event-launcher", () => ({
  RecordEventLauncher: ({ open }: { open?: boolean }) => (open ? <div data-testid="single-launcher" /> : null),
}));

vi.mock("./bulk/multi-animal-picker-sheet", () => ({
  MultiAnimalPickerSheet: ({ open }: { open: boolean }) => (open ? <div data-testid="multi-picker" /> : null),
}));

vi.mock("./bulk/bulk-event-sheet", () => ({
  BulkEventSheet: () => null,
}));

function state(over: Record<string, unknown> = {}) {
  return {
    items: [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    isNextPageError: false,
    fetchNextPage: vi.fn(),
    ...over,
  };
}

function renderHub(locale: "en" | "bn" = "en") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const messages = locale === "en" ? en : bn;
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Dhaka">
        <LabelsProvider labels={buildSharedLabels(messages)}>
          <EventsHubView />
        </LabelsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("EventsHubView", () => {
  it("renders empty state when no events exist", () => {
    useFarmEvents.mockReturnValue(state());
    renderHub();
    expect(screen.getByText("No events recorded yet.")).toBeInTheDocument();
  });

  it("renders error state with retry button", () => {
    const refetch = vi.fn();
    useFarmEvents.mockReturnValue(state({ isError: true, refetch }));
    renderHub();
    expect(screen.getByText("Could not load events.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("renders farm-wide event rows, summary strip, and animal links", () => {
    const items: FarmEventItem[] = [
      {
        id: "ev1",
        cattleId: "c1",
        cattle: { id: "c1", tagNumber: "RK-101", name: "Lalmoni", shedName: "Shed A" },
        type: "VACCINATION",
        group: "HEALTH",
        eventAt: new Date().toISOString(),
        provenance: "RECORDED",
        status: "ACTIVE",
        payload: { nextDoseDays: 30 },
        detail: { medicineName: "FMD Vaccine", doseAmount: 2, doseUnit: "ml", route: "SC" },
        notes: "Morning batch",
        batchId: null,
        customTypeId: null,
        voidedAt: null,
        createdBy: { id: "u1", name: "Dr. Karim" },
      },
      {
        id: "ev2",
        cattleId: "c2",
        cattle: { id: "c2", tagNumber: "RK-102", name: null, shedName: null },
        type: "HEAT",
        group: "REPRODUCTION",
        eventAt: "2026-10-01T08:00:00.000Z",
        provenance: "HISTORICAL",
        status: "ACTIVE",
        payload: null,
        detail: { detectionMethod: "VISUAL", standingHeat: true },
        notes: null,
        batchId: null,
        customTypeId: null,
        voidedAt: null,
        createdBy: { id: "u2", name: "Rahim" },
      },
    ];
    useFarmEvents.mockReturnValue(state({ items }));
    renderHub();

    const link = screen.getByRole("link", { name: /RK-101/ });
    expect(link).toHaveAttribute("href", "/animals/c1");
    expect(screen.getByText("· Shed A")).toBeInTheDocument();
    expect(screen.getByText("Morning batch")).toBeInTheDocument();
    expect(screen.getByText("By Dr. Karim")).toBeInTheDocument();
  });

  it("opens single launcher and multi-animal picker from header buttons", () => {
    useFarmEvents.mockReturnValue(state());
    renderHub();

    fireEvent.click(screen.getByRole("button", { name: "Record Event" }));
    expect(screen.getByTestId("single-launcher")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Bulk Record" }));
    expect(screen.getByTestId("multi-picker")).toBeInTheDocument();
  });

  it("updates query filters when group chip or shed changes", async () => {
    useFarmEvents.mockReturnValue(state());
    renderHub();

    fireEvent.click(screen.getByRole("button", { name: "Health" }));
    expect(useFarmEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ group: "HEALTH" }),
    );

    // The Shed filter is the themed Radix Select (native selects are off-theme on this page).
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Shed"));
    await user.click(await screen.findByRole("option", { name: "Shed A" }));
    expect(useFarmEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ group: "HEALTH", shedId: "s1" }),
    );
  });
});
