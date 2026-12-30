import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "@/i18n/messages/en.json";
import { WorkspaceSettingsView } from "./workspace-settings-view";

const farm = {
  farm_id: "farm-1",
  farm_name: "Demo Farm",
  description: null,
  division: "Dhaka",
  district: null,
  upazila: null,
  operational_purpose: null,
  timezone: "Asia/Dhaka",
};
const query = { data: farm, isLoading: false, isError: false, refetch: vi.fn() };
const mutateAsync = vi.fn();
let canUpdate = true;

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth/permissions", () => ({
  useCan: () => () => canUpdate,
  Can: ({ children }: { children: React.ReactNode }) => (canUpdate ? <>{children}</> : null),
}));
vi.mock("../hooks/use-workspace", () => ({ useFarmSettings: () => query }));
vi.mock("../hooks/use-workspace-mutations", () => ({ useUpdateFarm: () => ({ mutateAsync, isPending: false }) }));

function renderView() {
  render(
    <NextIntlClientProvider messages={en} locale="en">
      <WorkspaceSettingsView />
    </NextIntlClientProvider>,
  );
}

describe("WorkspaceSettingsView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canUpdate = true;
    mutateAsync.mockResolvedValue({});
  });

  it("keeps Save off until something changes, then saves and settles", async () => {
    renderView();
    const save = screen.getByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("District"), { target: { value: "Gazipur" } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ district: "Gazipur" })));
    await waitFor(() => expect(save).toBeDisabled());
  });

  it("discard puts the saved values back", () => {
    renderView();
    fireEvent.change(screen.getByLabelText("Farm name"), { target: { value: "Other" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByLabelText("Farm name")).toHaveValue("Demo Farm");
  });

  it("is read-only without settings.update", () => {
    canUpdate = false;
    renderView();
    expect(screen.getByText("You can view these settings but not change them.")).toBeInTheDocument();
    expect(screen.getByLabelText("Farm name")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });
});
