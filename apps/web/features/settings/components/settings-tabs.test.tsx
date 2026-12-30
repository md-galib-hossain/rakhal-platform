import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import en from "@/i18n/messages/en.json";
import { SettingsTabs } from "./settings-tabs";

let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock("./workspace-settings-view", () => ({ WorkspaceSettingsView: () => <p>view:general</p> }));
vi.mock("./sheds-settings-view", () => ({ ShedsSettingsView: () => <p>view:sheds</p> }));
vi.mock("./team-settings-view", () => ({ TeamSettingsView: () => <p>view:team</p> }));
vi.mock("./follow-up-rules-view", () => ({ FollowUpRulesView: () => <p>view:followUps</p> }));
vi.mock("./appearance-settings-view", () => ({ AppearanceSettingsView: () => <p>view:appearance</p> }));
vi.mock("./notification-settings-link", () => ({ NotificationSettingsLink: () => <p>view:notifications</p> }));
vi.mock("@/features/subscription/components/billing/billing-settings-view", () => ({
  BillingSettingsView: () => <p>view:billing</p>,
}));

function renderTabs(query: string) {
  search = query;
  render(
    <NuqsTestingAdapter searchParams={query} hasMemory>
      <NextIntlClientProvider messages={en} locale="en">
        <SettingsTabs />
      </NextIntlClientProvider>
    </NuqsTestingAdapter>,
  );
}

describe("SettingsTabs", () => {
  beforeEach(() => {
    search = "";
  });

  it.each([
    ["", "view:general"],
    ["?tab=modules", "view:general"],
    ["?tab=team", "view:team"],
    ["?tab=billing", "view:billing"],
    ["?status=success", "view:billing"],
  ])("shows the right section for %j", (query, expected) => {
    renderTabs(query);
    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it("marks the current section and switches on click", async () => {
    renderTabs("");
    expect(screen.getByRole("button", { name: "General" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Sheds" }));
    expect(await screen.findByText("view:sheds")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sheds" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button", { name: /module/i })).not.toBeInTheDocument();
  });
});
