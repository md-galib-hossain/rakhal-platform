/**
 * Sheet footer + detail action-row layout (owner UX decisions, T-20261208-galib-02 and
 * T-20261208-galib-03): action buttons never sit left-aligned with dead space. In every
 * form/adjust sheet the Cancel + Save/Apply row is two EQUAL-width buttons filling the full
 * width; in the detail sheet every action ROW shares the row equally — 2 buttons → 50/50,
 * 1 button → 100% (N buttons → equal shares). `Button` has no `style` prop, so each row button
 * is wrapped in a flex-1 View. Source-scan test in the no-shadows.test.ts style.
 *
 * Two checks:
 * 1. Per-file wrapper counts for the files this rule was written for — a regression pin, NOT a
 *    claim that the list is exhaustive; check 2 is what generalises.
 * 2. An anti-pattern scan over EVERY .tsx file under src/inventory (enumerated from the
 *    directory, not hand-maintained) plus the shared ConfirmSheet: a `flexDirection: 'row'`
 *    View that places a Button directly on the row.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');
const FEEDBACK_CONFIRM_SHEET = join(root, 'src', 'components', 'feedback', 'ConfirmSheet.tsx');

/** file (relative to src/inventory) -> number of flex-1 wrappers (2 per two-button footer row). */
const FOOTERS: Record<string, number> = {
  'MedicineFormSheet.tsx': 2,
  'FeedEquipFormSheets.tsx': 4, // feed + equipment
  'MilkFormSheet.tsx': 2,
  'MilkAdjustSheet.tsx': 2,
  'SemenFormSheets.tsx': 4, // tank + batch
  'AdjustStockSheet.tsx': 2,
  // InventoryScreen: 2 footer wrappers (detail-sheet Edit + Adjust row, galib-03) + 2 flex-1
  // body wrappers for the empty branches above the EmptyState (galib-06 — EmptyState grows to
  // centre via flexGrow: 1, so the wrapper must flex; the medicine/feed/equipment one went into the list, T-20261230-galib-13). The pin stays an exact count: any footer
  // wrapper added or removed changes the total and still fails here.
  'InventoryScreen.tsx': 4,
};

test('every sheet footer row wraps BOTH buttons in flex:1 views (equal width, full row)', () => {
  const problems: string[] = [];
  for (const [file, expected] of Object.entries(FOOTERS)) {
    const source = readFileSync(join(root, 'src', 'inventory', file), 'utf8');
    const wrappers = source.match(/<View style=\{\{ flex: 1 \}\}>/g) ?? [];
    if (wrappers.length !== expected) {
      problems.push(`${file}: ${wrappers.length} flex:1 footer wrappers, expected ${expected}`);
    }
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});

test('no sheet footer places a Button directly on the row (the left-aligned dead-space layout)', () => {
  const problems: string[] = [];
  // Every inventory screen/sheet file, enumerated so new ones are covered without editing this test.
  const files = readdirSync(join(root, 'src', 'inventory'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => ({ name: `src/inventory/${f}`, source: readFileSync(join(root, 'src', 'inventory', f), 'utf8') }));
  files.push({ name: 'src/components/feedback/ConfirmSheet.tsx', source: readFileSync(FEEDBACK_CONFIRM_SHEET, 'utf8') });
  for (const { name, source } of files) {
    if (/flexDirection: 'row', gap: tokens\.spacing\.sm \}\}>\s*<Button/.test(source)) {
      problems.push(`${name}: a footer Button sits directly on the row instead of a flex:1 wrapper`);
    }
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});
