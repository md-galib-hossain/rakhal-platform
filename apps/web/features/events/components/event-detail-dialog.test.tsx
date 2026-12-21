import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "@/i18n/messages/en.json";
import { formatDate } from "@/lib/format";
import type { FarmEventItem } from "../hooks/use-farm-events";
import { EventDetailDialog } from "./event-detail-dialog";

// jsdom has no ResizeObserver (Radix measures with one) and no matchMedia; the dialog checks the
// phone breakpoint through `useMediaQuery`, so the stub keeps it on the desktop Dialog path.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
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

// The phone bottom-Sheet variant branches purely on `useMediaQuery("(max-width: 767px)")`; with the
// stub above reporting `matches: false` these tests cover the desktop Dialog path, and the Sheet
// swap itself is asserted indirectly by that logic (same pattern as bulk-event-sheet.tsx).

const item: FarmEventItem = {
  id: "ev1",
  cattleId: "c1",
  cattle: { id: "c1", tagNumber: "RK-101", name: "Lalmoni", shedName: "Shed A" },
  type: "VACCINATION",
  group: "HEALTH",
  eventAt: "2026-07-09T08:00:00.000Z",
  provenance: "RECORDED",
  status: "VOIDED",
  payload: { nextDoseDays: 30 },
  detail: { medicineName: "FMD Vaccine", doseAmount: 2, doseUnit: "ml", route: "IM" },
  notes: "Morning batch",
  batchId: null,
  customTypeId: null,
  voidedAt: "2026-07-20T00:00:00.000Z",
  createdBy: { id: "u1", name: "Dr. Karim" },
};

function renderDialog(over: Partial<FarmEventItem> = {}) {
  const onOpenChange = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Dhaka">
      <EventDetailDialog item={{ ...item, ...over }} open onOpenChange={onOpenChange} />
    </NextIntlClientProvider>,
  );
  return onOpenChange;
}

describe("EventDetailDialog", () => {
  it("renders nothing when no item is open", () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Dhaka">
        <EventDetailDialog item={null} open onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the type title, group chip and the void stamp", () => {
    renderDialog();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Vaccination")).toBeInTheDocument(); // events.timeline.type.VACCINATION
    expect(screen.getByText("Health")).toBeInTheDocument(); // events.timeline.filter.HEALTH chip
    expect(screen.getByText(/Voided on /)).toBeInTheDocument(); // voidedAt is formatted as a day
  });

  it("leaves the void stamp out for an active event", () => {
    renderDialog({ status: "ACTIVE", voidedAt: null });
    expect(screen.queryByText(/Voided on /)).not.toBeInTheDocument();
  });

  it("links the animal row to the animal page with tag, name and shed", () => {
    renderDialog();
    const link = screen.getByRole("link", { name: /RK-101 · Lalmoni · Shed A/ });
    expect(link).toHaveAttribute("href", "/animals/c1");
  });

  it("shows when it happened and who recorded it", () => {
    renderDialog();
    expect(screen.getByText("When")).toBeInTheDocument();
    expect(screen.getByText("Recorded by")).toBeInTheDocument();
    expect(screen.getByText("Dr. Karim")).toBeInTheDocument();
    // The dialog formats with the ENVIRONMENT timezone (Intl default), so the expected text is
    // computed through the same code path instead of a hardcoded clock string — the CI runner
    // runs in UTC while dev machines are not (this exact mismatch failed the CI `Web` job).
    const whenText = formatDate(item.eventAt, "en", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
    expect(screen.getByText(whenText)).toBeInTheDocument();
  });

  it("renders the merged payload + detail as labelled rows", () => {
    renderDialog();
    // detail: medicine, dose, route (enum translated through events.options.route)
    expect(screen.getByText("Medicine")).toBeInTheDocument(); // events.hub.detail.fields.medicineName
    expect(screen.getByText("FMD Vaccine")).toBeInTheDocument();
    expect(screen.getByText("Muscle (IM)")).toBeInTheDocument(); // events.options.route.IM
    expect(screen.getByText("Dose")).toBeInTheDocument(); // events.fields.doseAmount
    expect(screen.getByText("2")).toBeInTheDocument();
    // payload: next-dose reminder with a days unit
    expect(screen.getByText("Next dose in (days)")).toBeInTheDocument(); // events.fields.nextDoseDays
    expect(screen.getByText("30 days")).toBeInTheDocument();
  });

  it("shows the notes block", () => {
    renderDialog();
    expect(screen.getByText("Notes")).toBeInTheDocument();
    expect(screen.getByText("Morning batch")).toBeInTheDocument();
  });
});
