/**
 * Sheet footer layout (owner UX decision, T-20261208-galib-02): in every form/adjust sheet the
 * Cancel + Save/Apply row must be two EQUAL-width buttons filling the full width — no
 * left-aligned pair with dead space. `Button` has no `style` prop, so each is wrapped in
 * `<View style={{ flex: 1 }}>`. Source-scan test in the no-shadows.test.ts style: catches a
 * regression in ANY footer, not just the files it was written for.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');

/** file (relative to src/inventory) -> number of flex:1 wrappers (2 per footer row). */
const FOOTERS: Record<string, number> = {
  'MedicineFormSheet.tsx': 2,
  'FeedEquipFormSheets.tsx': 4, // feed + equipment
  'MilkFormSheet.tsx': 2,
  'MilkAdjustSheet.tsx': 2,
  'SemenFormSheets.tsx': 4, // tank + batch
  'AdjustStockSheet.tsx': 2,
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
  for (const file of Object.keys(FOOTERS)) {
    const source = readFileSync(join(root, 'src', 'inventory', file), 'utf8');
    if (/flexDirection: 'row', gap: tokens\.spacing\.sm \}\}>\s*<Button/.test(source)) {
      problems.push(`${file}: a footer Button sits directly on the row instead of a flex:1 wrapper`);
    }
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});
