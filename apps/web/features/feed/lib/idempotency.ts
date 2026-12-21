/**
 * A fresh `Idempotency-Key` for one attempt at a stock-changing write (finalize a recipe, log Feed Today).
 * The dialog keeps the key until the write succeeds, so a double click or a retry after a timeout returns the
 * first answer instead of deducting stock twice (ADR-006). The same shape the Events form uses.
 */
export function newIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
