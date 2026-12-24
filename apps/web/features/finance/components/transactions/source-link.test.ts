import { describe, expect, it } from "vitest";
import { sourceLink } from "./source-link";

const date = "2026-03-05T06:00:00.000Z";

describe("sourceLink", () => {
  it("opens the existing list page, narrowed to the row's day", () => {
    expect(sourceLink("SALE", "INV-7", date)).toBe("/sales?tab=invoices&invoice=INV-7&preset=custom&from=2026-03-05&to=2026-03-05");
    expect(sourceLink("PURCHASE", "PUR-1", date)).toBe("/purchasing?preset=custom&from=2026-03-05&to=2026-03-05");
    expect(sourceLink("EXPENSE", "Bill", date)).toBe("/purchasing?tab=expenses&preset=custom&from=2026-03-05&to=2026-03-05");
    expect(sourceLink("FEED_MIXTURE_FINALIZE", null, date)).toBe("/feed");
  });

  it("is plain text where no page exists", () => {
    for (const type of ["FINANCE_PAYMENT", "FINANCE_TRANSFER", "OTHER_INCOME", "FINANCIAL_ACCOUNT_OPENING_BALANCE", "SOMETHING_NEW"]) {
      expect(sourceLink(type, "x", date)).toBeNull();
    }
  });
});
