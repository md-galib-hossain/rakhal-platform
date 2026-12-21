/**
 * Pure helpers of the Semen tank tree (T-20261216-claude-02), kept free of React Native imports so
 * they run under `node --test`.
 */
import type { SemenBatchRow, SemenTankRow } from './inventory-model.ts';

/** Fill height (0..1) of a canister tube: relative to the fullest canister, never invisible when used. */
export function tubeFill(strawCount: number, maxStrawCount: number): number {
  if (!(strawCount > 0) || !(maxStrawCount > 0)) return 0;
  return Math.max(0.14, Math.min(1, strawCount / maxStrawCount));
}

/** The batches the unassigned group lists: no tank, or a tank that is no longer in the list. */
export function batchesOutsideTanks(batches: readonly SemenBatchRow[], tanks: readonly Pick<SemenTankRow, 'id'>[]): SemenBatchRow[] {
  const ids = new Set(tanks.map((tank) => tank.id));
  return batches.filter((batch) => !batch.tankId || !ids.has(batch.tankId));
}
