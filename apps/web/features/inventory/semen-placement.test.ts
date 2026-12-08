import { describe, expect, it } from "vitest";
import {
  canisterSlotOptions,
  gobletSlotOptions,
  parseSlotNumber,
  placementFieldState,
  slotInDeclaredRange,
  slotLabel,
} from "./semen-placement";

describe("parseSlotNumber", () => {
  it("reads the first digit run out of canonical and free-text labels", () => {
    expect(parseSlotNumber("C2")).toBe(2);
    expect(parseSlotNumber("G12")).toBe(12);
    expect(parseSlotNumber("canister 2")).toBe(2);
    expect(parseSlotNumber("canister-4")).toBe(4);
    expect(parseSlotNumber("2nd")).toBe(2);
    expect(parseSlotNumber("  7 ")).toBe(7);
  });

  it("accepts Bangla digits", () => {
    expect(parseSlotNumber("গবেলেট ৩")).toBe(3);
    expect(parseSlotNumber("১২")).toBe(12);
  });

  it("rejects anything that is not a positive slot number", () => {
    expect(parseSlotNumber("")).toBeNull();
    expect(parseSlotNumber("   ")).toBeNull();
    expect(parseSlotNumber("top shelf")).toBeNull();
    expect(parseSlotNumber("A")).toBeNull();
    expect(parseSlotNumber("0")).toBeNull();
    expect(parseSlotNumber("-1")).toBeNull();
    expect(parseSlotNumber(null)).toBeNull();
    expect(parseSlotNumber(undefined)).toBeNull();
  });
});

describe("slotLabel", () => {
  it("builds the canonical picker value the parser reads", () => {
    expect(slotLabel("C", 2)).toBe("C2");
    expect(slotLabel("G", 40)).toBe("G40");
    expect(parseSlotNumber(slotLabel("C", 5))).toBe(5);
  });
});

describe("canisterSlotOptions / gobletSlotOptions", () => {
  it("offer exactly the declared slots as canonical labels", () => {
    expect(canisterSlotOptions(6)).toEqual(["C1", "C2", "C3", "C4", "C5", "C6"]);
    expect(gobletSlotOptions(3)).toEqual(["G1", "G2", "G3"]);
  });

  it("are capped at the storage-map render guard", () => {
    expect(canisterSlotOptions(100)).toHaveLength(24);
    expect(gobletSlotOptions(100)).toEqual(gobletSlotOptions(24));
    expect(canisterSlotOptions(100).at(-1)).toBe("C24");
  });

  it("are empty when the tank declares no usable count", () => {
    expect(canisterSlotOptions(null)).toEqual([]);
    expect(canisterSlotOptions(undefined)).toEqual([]);
    expect(canisterSlotOptions(0)).toEqual([]);
    expect(gobletSlotOptions(-2)).toEqual([]);
  });
});

describe("slotInDeclaredRange", () => {
  it("resolves labels that fit the declared count", () => {
    expect(slotInDeclaredRange("C2", 6)).toBe(2);
    expect(slotInDeclaredRange("গোবলেট ১২", 40)).toBe(12);
  });

  it("rejects out-of-range or unparseable labels", () => {
    expect(slotInDeclaredRange("C9", 6)).toBeNull();
    expect(slotInDeclaredRange("top shelf", 6)).toBeNull();
    expect(slotInDeclaredRange("", 6)).toBeNull();
  });

  it("needs a declared count", () => {
    expect(slotInDeclaredRange("C2", null)).toBeNull();
    expect(slotInDeclaredRange("C2", undefined)).toBeNull();
    expect(slotInDeclaredRange("C2", 0)).toBeNull();
  });
});

describe("placementFieldState", () => {
  it("keeps the free-text field when the tank declares no counts (no hint)", () => {
    expect(placementFieldState("", null)).toEqual({ kind: "text", outsideSlots: false });
    expect(placementFieldState("C2", null)).toEqual({ kind: "text", outsideSlots: false });
    expect(placementFieldState("গবেলেট ১২", 0)).toEqual({ kind: "text", outsideSlots: false });
    expect(placementFieldState("C2", undefined)).toEqual({ kind: "text", outsideSlots: false });
  });

  it("shows the select when the value is empty or fits the declared slots", () => {
    expect(placementFieldState("", 6)).toEqual({ kind: "select", slot: null });
    expect(placementFieldState("C2", 6)).toEqual({ kind: "select", slot: 2 });
    // non-canonical stored labels normalise onto their slot in select mode
    expect(placementFieldState("canister-3", 6)).toEqual({ kind: "select", slot: 3 });
    expect(placementFieldState("গোবলেট ১২", 40)).toEqual({ kind: "select", slot: 12 });
  });

  it("falls back to the text field WITH the hint for legacy/out-of-range values (no silent data loss)", () => {
    expect(placementFieldState("top shelf", 6)).toEqual({ kind: "text", outsideSlots: true });
    expect(placementFieldState("C9", 6)).toEqual({ kind: "text", outsideSlots: true });
    expect(placementFieldState("গবেলেট ১২", 8)).toEqual({ kind: "text", outsideSlots: true });
  });

  // T-20261208-galib-08: with no tank selected, slots never make sense — locked select, not text.
  it("returns the noTank state whenever hasTank is false, even with declared counts or a stored value", () => {
    expect(placementFieldState("", 6, false)).toEqual({ kind: "noTank" });
    expect(placementFieldState("C2", 6, false)).toEqual({ kind: "noTank" });
    expect(placementFieldState("top shelf", 6, false)).toEqual({ kind: "noTank" });
    expect(placementFieldState("", null, false)).toEqual({ kind: "noTank" });
    expect(placementFieldState("", undefined, false)).toEqual({ kind: "noTank" });
  });

  it("defaults hasTank to true so existing two-argument callers keep the pre-08 semantics", () => {
    expect(placementFieldState("top shelf", 6)).toEqual({ kind: "text", outsideSlots: true });
    expect(placementFieldState("", 6)).toEqual({ kind: "select", slot: null });
  });

  it("with hasTank true keeps the select and text-fallback behaviour as before", () => {
    expect(placementFieldState("", 6, true)).toEqual({ kind: "select", slot: null });
    expect(placementFieldState("C2", 6, true)).toEqual({ kind: "select", slot: 2 });
    expect(placementFieldState("top shelf", 6, true)).toEqual({ kind: "text", outsideSlots: true });
    // a tank id not found in the loaded list degrades to the legacy text fallback, not to noTank
    expect(placementFieldState("", null, true)).toEqual({ kind: "text", outsideSlots: false });
  });
});
