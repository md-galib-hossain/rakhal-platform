import { expect, test, type Page } from "@playwright/test";
import bn from "../../i18n/messages/bn.json";
import { signIn } from "./session";

/** Tier B, form controls the other specs do not exercise: Switch (the on-duty toggle in the account menu). */
test.beforeEach(async ({ context, page, baseURL }) => {
  await signIn(context, baseURL!);
  await page.clock.setFixedTime(new Date("2026-01-15T08:00:00+06:00"));
});

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

test("controls: switch (account menu)", async ({ page }) => {
  await page.goto("/dashboard");
  await settle(page);
  await page.getByRole("button", { name: new RegExp(bn.topbar.accountMenuHint) }).click();
  await expect(page.getByRole("switch", { name: bn.topbar.onDuty })).toBeVisible();
  await settle(page);
  await expect(page).toHaveScreenshot("switch-account-menu.png");
});
