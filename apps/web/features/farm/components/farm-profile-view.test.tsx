import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import en from "@/i18n/messages/en.json";
import { FarmProfileView } from "./farm-profile-view";

const farm = {
  farm_name: "Demo Farm",
  public_id: "F-7K4M2",
  description: "Crossbred dairy",
  district: "Sirajganj",
  upazila: "Shahjadpur",
  can_edit: true,
  logo: null,
  cover: null,
};
let query = { data: farm as typeof farm | undefined, isLoading: false, isError: false, refetch: vi.fn() };

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth/permissions", () => ({ useCan: () => () => false }));
vi.mock("@/features/settings/hooks/use-workspace", () => ({ useFarmSettings: () => query }));

function renderView() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        <FarmProfileView />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("FarmProfileView", () => {
  beforeEach(() => {
    query = { data: farm, isLoading: false, isError: false, refetch: vi.fn() };
  });

  it("shows the farm and lets the owner change pictures", () => {
    renderView();
    expect(screen.getByRole("heading", { name: "Demo Farm" })).toBeTruthy();
    expect(screen.getByText("F-7K4M2 · Shahjadpur, Sirajganj")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change cover picture" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change farm picture" })).toBeTruthy();
  });

  it("has no edit controls for someone who is not the owner", () => {
    query.data = { ...farm, can_edit: false };
    renderView();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows one error when the farm cannot be read", () => {
    query = { data: undefined, isLoading: false, isError: true, refetch: vi.fn() };
    renderView();
    expect(screen.getAllByText("Could not load the farm profile.")).toHaveLength(1);
  });
});
