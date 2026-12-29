/**
 * Pure SheetModal motion + layout rules (spec 2.0, 1.6). No React Native imports: node --test imports this file.
 */
import { spacing } from '../../theme/tokens.ts';

/** Backdrop is `scrimColor` at this opacity. */
export const SHEET_BACKDROP_OPACITY = 0.5;
export const SHEET_BACKDROP_MS = 150;
export const SHEET_ENTER_MS = 220;
export const SHEET_EXIT_MS = 160;
/** The sheet never grows past this share of the screen; taller content scrolls (200% font scale). */
export const SHEET_MAX_HEIGHT_FRACTION = 0.9;
/** Minimum bottom inset applied even when the device reports none (spec: max(insets.bottom, 16)). */
export const SHEET_MIN_BOTTOM_INSET = 16;

export interface SheetDurations {
  backdrop: number;
  enter: number;
  exit: number;
}

/** Reduce motion: every duration is 0 (instant show/hide). */
export function sheetDurations(reduceMotion: boolean): SheetDurations {
  return reduceMotion
    ? { backdrop: 0, enter: 0, exit: 0 }
    : { backdrop: SHEET_BACKDROP_MS, enter: SHEET_ENTER_MS, exit: SHEET_EXIT_MS };
}

/** Bottom padding of the sheet content: `spacing.lg` plus the bottom inset (never below 16). */
export function sheetBottomPadding(insetBottom: number): number {
  const inset = Number.isFinite(insetBottom) ? Math.max(insetBottom, SHEET_MIN_BOTTOM_INSET) : SHEET_MIN_BOTTOM_INSET;
  return spacing.lg + inset;
}

/** Back button and backdrop tap close the sheet only while it is dismissable (not busy). */
export function dismissAllowed(dismissable: boolean): boolean {
  return dismissable;
}

/** Finger travel before a touch on the drag area counts as a drag, so taps on its buttons still work. */
export const SHEET_DRAG_SLOP = 6;
/** Dragged this far below the default height, release closes the sheet. */
export const SHEET_CLOSE_DISTANCE = 120;
/** A release faster than this (dp per ms) is a fling: it decides the direction whatever the distance. */
export const SHEET_FLING_VELOCITY = 0.8;

export type SheetSnap = 'base' | 'full' | 'closed';

export interface SheetDragFrame {
  height: number;
  /** How far the sheet has moved below its default height. */
  offset: number;
}

/** Where the sheet is while the finger is down: it resizes between base and full, and slides down below base. */
export function sheetDragFrame(startHeight: number, dy: number, base: number, full: number): SheetDragFrame {
  const wanted = startHeight - dy;
  return { height: Math.min(Math.max(wanted, base), full), offset: Math.max(base - wanted, 0) };
}

export interface SheetRelease extends SheetDragFrame {
  /** Positive is downwards. */
  velocity: number;
  base: number;
  full: number;
  startedFull: boolean;
  dismissable: boolean;
}

/** Where the sheet settles. From full height, one downward fling goes to default, not straight to closed. */
export function sheetReleaseSnap(r: SheetRelease): SheetSnap {
  const closed: SheetSnap = r.dismissable ? 'closed' : 'base';
  if (r.velocity > SHEET_FLING_VELOCITY) return r.startedFull && r.offset === 0 ? 'base' : closed;
  if (r.velocity < -SHEET_FLING_VELOCITY) return 'full';
  if (r.offset > SHEET_CLOSE_DISTANCE) return closed;
  return r.height > (r.base + r.full) / 2 ? 'full' : 'base';
}
