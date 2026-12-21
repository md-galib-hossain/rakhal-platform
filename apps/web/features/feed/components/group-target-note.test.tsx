import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "@/i18n/messages/en.json";
import bn from "@/i18n/messages/bn.json";
import { GroupTargetNote } from "./group-target-note";

const warning = { nutrient: "me" as const, max_over_mean_pct: 31, underfed_members: 2, member_count: 5 };

function show(locale: "en" | "bn", props: Parameters<typeof GroupTargetNote>[0]) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : bn} timeZone="Asia/Dhaka">
      <GroupTargetNote {...props} />
    </NextIntlClientProvider>,
  );
}

describe("GroupTargetNote (W1)", () => {
  it("says the ration is scored against the average of N animals", () => {
    show("en", { memberCount: 4, removed: false, warning: null });
    expect(screen.getByText(/Average of 4 animals/)).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the mixed-group warning as text, and never as a blocker", () => {
    show("en", { memberCount: 5, removed: false, warning });
    const note = screen.getByRole("status");
    expect(note.textContent).toContain("31%");
    expect(note.textContent).toContain("energy");
    expect(note.textContent).toContain("You can still save and feed");
  });

  it("shows a removed group instead of an average", () => {
    show("en", { memberCount: null, removed: true, warning: null });
    expect(screen.getByRole("status").textContent).toContain("removed");
    expect(screen.queryByText(/Average of/)).toBeNull();
  });

  it("reads in Bangla", () => {
    show("bn", { memberCount: 5, removed: false, warning });
    expect(screen.getByRole("status").textContent).toContain("শক্তি");
  });
});
