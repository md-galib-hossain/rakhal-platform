/**
 * Canister/goblet placement slot helpers for the straw-batch form (T-20261208-galib-07) — a port of
 * the mobile pure layer (`apps/mobile/src/inventory/semen-storage.ts`), same rules:
 *
 * - Placement is FREE TEXT on the wire (`SemenBatch.canister` / `.goblet`), so slot math is parsing,
 *   not a relation. Slot numbers are 1-based; `parseSlotNumber` reads the first digit run and
 *   accepts Bangla digits ("৩" = 3), so "C2", "canister 2", "2", "G-2" all resolve to slot 2.
 * - The batch form's pickers offer exactly the slots a tank DECLARES, stored as the canonical
 *   labels the parser reads ("C2" → 2). Options are capped at the same render guard as the mobile
 *   storage map so a typo cannot build 1000 options.
 * - No silent data loss: a tank that does not declare counts keeps the free-text inputs; a stored
 *   value that does not resolve to a declared slot falls back to the text field WITH a hint
 *   (`placementFieldState`), never dropped or silently overwritten.
 */

/** Render guard: more declared canisters than this are truncated (a typo must not build 1000 options). */
export const SEMEN_MAP_MAX_CANISTERS = 24;
/** Render guard for goblet slots per canister. */
export const SEMEN_MAP_MAX_GOBLETS = 24;

const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯";

/**
 * First slot number inside a free-text placement label, 1-based; `null` when there is none.
 * "C2" → 2, "গবেলেট ৩" → 3, "canister-1" → 1, "2nd" → 2, "" / "A" / "0" / "-1" → null.
 */
export function parseSlotNumber(raw: string | null | undefined): number | null {
  if (typeof raw !== "string") return null;
  let text = "";
  for (const char of raw.trim()) {
    const digit = BANGLA_DIGITS.indexOf(char);
    text += digit >= 0 ? String(digit) : char;
  }
  const match = text.match(/\d+/);
  if (!match) return null;
  // A leading minus is a negative number, not a slot ("-1"); "canister-4" still reads as 4.
  if (/^\s*-/.test(text)) return null;
  const value = Number(match[0]);
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

export type PlacementPrefix = "C" | "G";

/** Canonical stored label for a picked slot ("C2" / "G5") — exactly what `parseSlotNumber` reads. */
export function slotLabel(prefix: PlacementPrefix, slot: number): string {
  return `${prefix}${slot}`;
}

function slotOptions(count: number | null | undefined, prefix: string, cap: number): string[] {
  if (count === null || count === undefined || !Number.isFinite(count) || count < 1) return [];
  const last = Math.min(Math.floor(count), cap);
  return Array.from({ length: last }, (_, i) => `${prefix}${i + 1}`);
}

/** Picker options for the canister field of a tank declaring `numCanisters` ("C1".."C<n>", capped). */
export function canisterSlotOptions(numCanisters: number | null | undefined): string[] {
  return slotOptions(numCanisters, "C", SEMEN_MAP_MAX_CANISTERS);
}

/** Picker options for the goblet field of a tank declaring `numGoblets` ("G1".."G<n>", capped). */
export function gobletSlotOptions(numGoblets: number | null | undefined): string[] {
  return slotOptions(numGoblets, "G", SEMEN_MAP_MAX_GOBLETS);
}

/**
 * The 1-based slot a stored placement label points at, ONLY when the tank declares a count and the
 * label parses into `1..declaredCount` ("C2" with 6 canisters → 2; "canister 9" with 6 → null;
 * anything unparseable → null).
 */
export function slotInDeclaredRange(raw: string | null | undefined, declaredCount: number | null | undefined): number | null {
  const slot = parseSlotNumber(raw);
  if (slot === null || declaredCount === null || declaredCount === undefined || !Number.isFinite(declaredCount) || declaredCount < 1) {
    return null;
  }
  return slot <= Math.floor(declaredCount) ? slot : null;
}

/**
 * UI state of ONE placement field (canister or goblet) in the batch form — mirrors the mobile
 * `semen-write-model.ts`:
 * - `select`: the selected tank declares a count AND the stored value is empty or resolves to a
 *   declared slot — render the slot select; `slot` is the preselected 1-based slot or null.
 * - `text`: render the free-text field. `outsideSlots` true adds a one-line hint (the stored value
 *   does not fit the tank's declared slots — never silently dropped or overwritten).
 * - `noTank` (T-20261208-galib-08): NO tank is selected — the physical model needs the tank before
 *   slots make sense, so the field renders as a disabled select with the placeholder and a muted
 *   hint ("pick a tank first"), never as free text the user could type any number into.
 */
export type PlacementFieldState =
  | { kind: "select"; slot: number | null }
  | { kind: "text"; outsideSlots: boolean }
  | { kind: "noTank" };

/**
 * `hasTank` (T-20261208-galib-08) is the form-level "is any tank selected" flag — pass
 * `Boolean(tankId)`. Defaults to true so existing two-argument callers keep the pre-08 semantics
 * (a tank not found in the loaded list degrades to the legacy text fallback, not to `noTank`).
 */
export function placementFieldState(
  rawValue: string,
  declaredCount: number | null | undefined,
  hasTank: boolean = true,
): PlacementFieldState {
  if (!hasTank) return { kind: "noTank" };
  const declared =
    declaredCount !== null && declaredCount !== undefined && Number.isFinite(declaredCount) && declaredCount >= 1
      ? Math.floor(declaredCount)
      : null;
  if (declared === null) return { kind: "text", outsideSlots: false };
  if (!rawValue.trim()) return { kind: "select", slot: null };
  const slot = slotInDeclaredRange(rawValue, declared);
  return slot !== null ? { kind: "select", slot } : { kind: "text", outsideSlots: true };
}
