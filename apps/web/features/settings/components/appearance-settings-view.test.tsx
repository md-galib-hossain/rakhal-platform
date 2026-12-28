import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "@/i18n/messages/en.json";
import { AppearanceSettingsView } from "./appearance-settings-view";

const setTheme = vi.fn();
const mutate = vi.fn();
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "system", setTheme }) }));
vi.mock("@/features/profile/hooks/use-update-language", () => ({
  useUpdateLanguage: () => ({ mutate, isPending: false }),
}));

describe("AppearanceSettingsView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    render(
      <NextIntlClientProvider messages={en} locale="en">
        <AppearanceSettingsView />
      </NextIntlClientProvider>,
    );
  });

  it("offers light, dark and system, and sets the chosen theme", () => {
    expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(setTheme).toHaveBeenCalledWith("dark");
  });

  it("changes the language through the profile preference", () => {
    expect(screen.getByRole("radio", { name: "English" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "বাংলা" }));
    expect(mutate).toHaveBeenCalledWith("BN", expect.anything());
  });
});
