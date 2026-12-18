/**
 * Pure maths of the value motion (LESSONS 2026-12-18 "Values move"). No React, no React Native: runs under `node --test`.
 * One duration and one curve for every changing value in the app, so bars and counters land together.
 */

/** Default duration of a value change (ms). The rule is 400-600ms. */
export const MOTION_MS = 500;
/** The completion flourish of a bar that has just reached 100%: grow, then settle (ms). */
export const PULSE_UP_MS = 140;
export const PULSE_DOWN_MS = 260;

export function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

/** Ease-out cubic: fast at first, settles softly. */
export function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

/** Share of the animation that has run, 0..1. A zero or negative duration is already finished. */
export function progressAt(elapsedMs: number, durationMs: number): number {
  return durationMs <= 0 ? 1 : clamp01(elapsedMs / durationMs);
}

export function roundTo(value: number, digits: number): number {
  const f = 10 ** Math.max(0, digits);
  return Math.round(value * f) / f;
}

/**
 * The number to show `progress` (0..1, linear time) of the way from `from` to `to`. Eased, and rounded to `digits` so a
 * counter never shows more decimals than its final figure. At the end it is `to` itself, exactly (no float residue).
 */
export function countValue(from: number, to: number, progress: number, digits: number): number {
  if (progress >= 1 || from === to) return to;
  return roundTo(from + (to - from) * easeOutCubic(progress), digits);
}

/** Whether a change should be animated at all: not when motion is reduced, not when nothing changed or a value is not finite. */
export function shouldAnimate(from: number, to: number, reduceMotion: boolean): boolean {
  return !reduceMotion && from !== to && Number.isFinite(from) && Number.isFinite(to);
}

/** A bar has just completed: it was short and is now full. Drives the one-off flourish. */
export function justCompleted(prev: number, next: number): boolean {
  return clamp01(prev) < 1 && clamp01(next) >= 1;
}
