import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sheetDragFrame, sheetReleaseSnap, type SheetRelease } from '../src/components/internal/sheet-motion.ts';

const BASE = 700;
const FULL = 880;

test('the sheet grows to full height and no further', () => {
  assert.deepEqual(sheetDragFrame(BASE, -100, BASE, FULL), { height: 800, offset: 0 });
  assert.deepEqual(sheetDragFrame(BASE, -500, BASE, FULL), { height: FULL, offset: 0 });
});

test('below the default height it slides down instead of shrinking', () => {
  assert.deepEqual(sheetDragFrame(BASE, 90, BASE, FULL), { height: BASE, offset: 90 });
  assert.deepEqual(sheetDragFrame(FULL, 230, BASE, FULL), { height: BASE, offset: 50 });
});

function release(over: Partial<SheetRelease>): SheetRelease {
  return { height: BASE, offset: 0, velocity: 0, base: BASE, full: FULL, startedFull: false, dismissable: true, ...over };
}

test('a slow release settles on the nearest height, or closes when pulled far down', () => {
  assert.equal(sheetReleaseSnap(release({ height: 850 })), 'full');
  assert.equal(sheetReleaseSnap(release({ height: 720 })), 'base');
  assert.equal(sheetReleaseSnap(release({ offset: 80 })), 'base');
  assert.equal(sheetReleaseSnap(release({ offset: 200 })), 'closed');
});

test('a fling decides the direction', () => {
  assert.equal(sheetReleaseSnap(release({ height: 710, velocity: -1.5 })), 'full');
  assert.equal(sheetReleaseSnap(release({ offset: 30, velocity: 1.5 })), 'closed');
  assert.equal(sheetReleaseSnap(release({ height: 860, velocity: 1.5, startedFull: true })), 'base');
});

test('a sheet that is not dismissable never closes', () => {
  assert.equal(sheetReleaseSnap(release({ offset: 400, velocity: 2, dismissable: false })), 'base');
});
