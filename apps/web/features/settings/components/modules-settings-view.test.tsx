import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import en from "@/i18n/messages/en.json";
import bn from "@/i18n/messages/bn.json";
import { ModulesSettingsView } from "./modules-settings-view";

const useModuleSettings = vi.fn();
const useSuppliers = vi.fn();
const mutateAsync = vi.fn();
let canManageSessions = true;

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth/permissions", () => ({
  Can: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useCan: () => (permission: string) => (permission === "settings.milk-sessions-manage" ? canManageSessions : true),
}));
vi.mock("@/features/suppliers/components/supplier-form-dialog", () => ({
  SupplierFormDialog: () => null,
}));
vi.mock("../hooks/use-workspace", () => ({
  useModuleSettings: (enabled?: boolean) => useModuleSettings(enabled) as unknown,
  useSuppliers: () => useSuppliers() as unknown,
}));
vi.mock("../hooks/use-workspace-mutations", () => ({
  useDeleteSupplier: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateMilkSessions: () => ({
    mutateAsync: (input: unknown) => mutateAsync(input) as Promise<unknown>,
    isPending: false,
  }),
}));

function renderView(locale: "en" | "bn" = "en") {
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : bn} timeZone="Asia/Dhaka">
      <ModulesSettingsView />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  canManageSessions = true;
  mutateAsync.mockResolvedValue({ active_sessions: ["morning", "evening"] });
  useSuppliers.mockReturnValue({ isLoading: false, isError: false, data: { suppliers: [] }, refetch: vi.fn() });
  useModuleSettings.mockReturnValue({
    isLoading: false,
    isError: false,
    data: { milk: { active_sessions: ["morning", "noon", "evening"] } },
    refetch: vi.fn(),
  });
});

describe("ModulesSettingsView — Milking Sessions", () => {
  it("hides the Milking Sessions card when settings.milk-sessions-manage is not granted", () => {
    canManageSessions = false;
    renderView();
    expect(useModuleSettings).toHaveBeenCalledWith(false);
    expect(screen.queryByText("Milking Sessions")).not.toBeInTheDocument();
  });

  it("renders initial active sessions from /settings/modules", () => {
    renderView();
    expect(screen.getByRole("checkbox", { name: "Morning" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Noon" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Evening" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Night" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("prevents unchecking the last remaining active session", () => {
    useModuleSettings.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { milk: { active_sessions: ["morning"] } },
      refetch: vi.fn(),
    });
    renderView();
    const morning = screen.getByRole("checkbox", { name: "Morning" });
    expect(morning).toBeChecked();
    expect(morning).toBeDisabled();
    expect(screen.getByText("At least one milking session must stay active.")).toBeInTheDocument();
  });

  it("saves updated active_sessions and shows success toast", async () => {
    renderView();
    fireEvent.click(screen.getByRole("checkbox", { name: "Noon" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Night" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync).toHaveBeenCalledWith({
      active_sessions: ["morning", "evening", "night"],
    });
    expect(toast.success).toHaveBeenCalledWith("Milking sessions updated.");
  });

  it("shows error toast if saving fails", async () => {
    mutateAsync.mockRejectedValueOnce(new Error("network"));
    renderView();
    fireEvent.click(screen.getByRole("checkbox", { name: "Night" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not update milking sessions."));
  });

  it("renders in Bangla locale", () => {
    renderView("bn");
    expect(screen.getByText("দোহনের সময়সূচি")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "সকাল" })).toBeChecked();
  });
});
