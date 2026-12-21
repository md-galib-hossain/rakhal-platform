import { describe, expect, it } from "vitest";
import { canVoidExpense, paymentDisplay } from "./payment-display";

describe("paymentDisplay", () => {
  it("says Part paid for a purchase part-paid at creation (server says UNPAID)", () => {
    expect(paymentDisplay({ paymentStatus: "UNPAID", paidAmount: "20000.00", outstanding: "10000.00" })).toBe("PART_PAID");
  });
  it("keeps UNPAID, OVERDUE and PAID", () => {
    expect(paymentDisplay({ paymentStatus: "UNPAID", paidAmount: "0.00", outstanding: "500.00" })).toBe("UNPAID");
    expect(paymentDisplay({ paymentStatus: "OVERDUE", paidAmount: "100", outstanding: "400" })).toBe("OVERDUE");
    expect(paymentDisplay({ paymentStatus: "PAID", paidAmount: "500", outstanding: "0" })).toBe("PAID");
  });
  it("treats PARTIALLY_PAID as part paid and nothing outstanding as paid", () => {
    expect(paymentDisplay({ paymentStatus: "PARTIALLY_PAID", paidAmount: "100", outstanding: "400" })).toBe("PART_PAID");
    expect(paymentDisplay({ paymentStatus: "UNPAID", paidAmount: "500", outstanding: "0" })).toBe("PAID");
  });
  it("shows nothing for a voided document (no payment status)", () => {
    expect(paymentDisplay({ paymentStatus: null, paidAmount: "0", outstanding: "0" })).toBeNull();
  });
});

describe("canVoidExpense", () => {
  it("hides Void for expenses posted by Health and Reproduction", () => {
    expect(canVoidExpense({ category: "HEALTH", voidedAt: null })).toBe(false);
    expect(canVoidExpense({ category: "BREEDING", voidedAt: null })).toBe(false);
  });
  it("allows Void for the rest, until voided", () => {
    expect(canVoidExpense({ category: "OTHER", voidedAt: null })).toBe(true);
    expect(canVoidExpense({ category: "OTHER", voidedAt: "2026-12-01T00:00:00.000Z" })).toBe(false);
  });
});
