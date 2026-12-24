import { describe, expect, it } from "vitest";
import { createAssetSchema } from "./schemas";
import { settlementSchema } from "./schemas-v2";

const asset = { name: "Pump", purchaseDate: "2020-01-01", purchasePrice: 1000 };

describe("createAssetSchema", () => {
  it("rejects a salvage value above the price and a future purchase date", () => {
    expect(createAssetSchema.safeParse({ ...asset, salvageValue: 1001 }).success).toBe(false);
    expect(createAssetSchema.safeParse({ ...asset, purchaseDate: "2999-01-01" }).success).toBe(false);
    expect(createAssetSchema.safeParse({ ...asset, salvageValue: 1000 }).success).toBe(true);
  });
});

describe("settlementSchema", () => {
  it("caps the amount at what is owed", () => {
    const schema = settlementSchema(500, "too much");
    const values = { financialAccountId: "a", method: "CASH", transactionDate: "2026-12-24" };
    expect(schema.safeParse({ ...values, amount: 500 }).success).toBe(true);
    expect(schema.safeParse({ ...values, amount: 500.01 }).success).toBe(false);
  });
});
