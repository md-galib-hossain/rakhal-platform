import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { LocaleProvider } from "@rakhal/ui/lib/locale";
import { LabelsProvider } from "@rakhal/ui/lib/labels";
import { buildSharedLabels } from "@/test/shared-ui-providers";
import en from "@/i18n/messages/en.json";
import type { CattleListFilters, CattleListItem } from "@/features/cattle/types";
import { MultiAnimalPickerSheet } from "./multi-animal-picker-sheet";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const listApiMock = vi.fn();
const infiniteMock = vi.fn();

const COW_SICK = {
  id: "c1",
  tagNumber: "T-01",
  name: "Lali",
  gender: "FEMALE",
  animalCategory: "COW",
  herdStatus: "ACTIVE",
  healthStatus: "SICK",
  reproductiveStatus: "OPEN",
  productionStatus: "MILKING",
  shed: { id: "s1", name: "Shed A", code: "SA" },
} as unknown as CattleListItem;

vi.mock("@/lib/hooks/use-media-query", () => ({ useMediaQuery: () => false }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/features/cattle/api", () => ({
  cattleApi: {
    list: (...args: unknown[]) => listApiMock(...args),
  },
}));
vi.mock("@/features/cattle/hooks/use-cattle", () => ({
  useSheds: () => ({ data: { items: [{ id: "s1", name: "Shed A", code: "SA" }] } }),
  useAnimalGroups: () => ({ data: { items: [{ id: "g1", name: "Group 1" }] } }),
  useCattleInfiniteList: (filters: CattleListFilters) => {
    infiniteMock(filters);
    return {
      items: [COW_SICK],
      isLoading: false,
      isError: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      isNextPageError: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    };
  },
}));

function renderPicker() {
  const onOpenChange = vi.fn();
  const onConfirm = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Dhaka">
      <LocaleProvider locale="en">
        <LabelsProvider labels={buildSharedLabels(en)}>
          <MultiAnimalPickerSheet open onOpenChange={onOpenChange} onConfirm={onConfirm} />
        </LabelsProvider>
      </LocaleProvider>
    </NextIntlClientProvider>,
  );
  return { onOpenChange, onConfirm };
}

beforeEach(() => {
  vi.clearAllMocks();
  listApiMock.mockResolvedValue({ items: [COW_SICK], nextCursor: null });
});

describe("MultiAnimalPickerSheet", () => {
  it("renders smart status filter chips and passes the corresponding GET /cattle query filters", async () => {
    renderPicker();

    const chips = ["All", "Sick", "Inseminated", "Pregnant", "Milking", "Open", "Calves"];
    for (const label of chips) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: "Sick" }));
    expect(infiniteMock).toHaveBeenLastCalledWith(expect.objectContaining({ healthStatus: "SICK", status: "ACTIVE" }));

    fireEvent.click(screen.getByRole("button", { name: "Select all matching" }));
    await waitFor(() => expect(listApiMock).toHaveBeenCalledTimes(1));
    expect(listApiMock).toHaveBeenCalledWith(expect.objectContaining({ healthStatus: "SICK", status: "ACTIVE" }), undefined, 100);

    fireEvent.click(screen.getByRole("button", { name: "Inseminated" }));
    expect(infiniteMock).toHaveBeenLastCalledWith(expect.objectContaining({ reproductiveStatus: "BRED_AWAITING_CONFIRMATION" }));

    fireEvent.click(screen.getByRole("button", { name: "Pregnant" }));
    expect(infiniteMock).toHaveBeenLastCalledWith(expect.objectContaining({ reproductiveStatus: "PREGNANT" }));

    fireEvent.click(screen.getByRole("button", { name: "Milking" }));
    expect(infiniteMock).toHaveBeenLastCalledWith(expect.objectContaining({ productionStatus: "MILKING" }));

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(infiniteMock).toHaveBeenLastCalledWith(expect.objectContaining({ reproductiveStatus: "OPEN" }));

    fireEvent.click(screen.getByRole("button", { name: "Calves" }));
    expect(infiniteMock).toHaveBeenLastCalledWith(expect.objectContaining({ animalCategory: "CALF" }));
  });
});
