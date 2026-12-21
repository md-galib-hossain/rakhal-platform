import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTreatmentPayload,
  normalizeUnits,
  type TreatmentPayloadInput,
} from '../src/cattle/workspace/event-form-lookups.ts';

function baseInput(overrides: Partial<TreatmentPayloadInput> = {}): TreatmentPayloadInput {
  return {
    eventType: 'TREATMENT',
    outsideInventory: true,
    medicineId: '',
    medicineName: 'pencilin test',
    doseAmount: '',
    doseUnit: '',
    route: '',
    ...overrides,
  };
}

/** What actually goes over the wire: JSON drops keys whose value is `undefined`. */
function wire(payload: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
}

test('buildTreatmentPayload: direct entry (outsideInventory) sends medicineName + optional vetCost, no medicineId', () => {
  const payload = wire(
    buildTreatmentPayload(
      baseInput({
        medicineName: '  pencilin test  ',
        doseAmount: '10',
        doseUnit: 'ml',
        route: 'IM',
        vetCost: '250',
        nextDoseDays: '3',
        notes: '  follow up  ',
      }),
    ),
  );

  assert.deepStrictEqual(payload, {
    route: 'IM',
    notes: 'follow up',
    outsideInventory: true,
    medicineName: 'pencilin test',
    doseAmount: 10,
    doseUnit: 'ml',
    vetCost: 250,
    nextDoseDays: 3,
  });
  assert.equal('medicineId' in payload, false, 'direct entry must not send a medicineId');
  assert.equal('condition' in payload, false, 'condition is optional and omitted when blank');
});

test('buildTreatmentPayload: condition is sent only when provided (and only for TREATMENT)', () => {
  const withCondition = wire(buildTreatmentPayload(baseInput({ condition: '  Mastitis  ' })));
  assert.equal(withCondition.condition, 'Mastitis');

  const blank = wire(buildTreatmentPayload(baseInput({ condition: '   ' })));
  assert.equal('condition' in blank, false);

  // Condition/diagnosis belongs to the sickness record, not VACCINATION/DEWORMING.
  for (const eventType of ['VACCINATION', 'DEWORMING'] as const) {
    const other = wire(buildTreatmentPayload(baseInput({ eventType, condition: 'Mastitis' })));
    assert.equal('condition' in other, false, `${eventType} must not send condition`);
  }
});

test('buildTreatmentPayload: inside-inventory path sends medicineId, no outsideInventory', () => {
  const payload = wire(
    buildTreatmentPayload(
      baseInput({
        outsideInventory: false,
        medicineId: 'med-1',
        medicineName: '  Penicillin G  ',
      }),
    ),
  );
  assert.equal(payload.medicineId, 'med-1');
  assert.equal(payload.medicineName, 'Penicillin G');
  assert.equal('outsideInventory' in payload, false);
});

test('buildTreatmentPayload: optional cost / dose / nextDoseDays omitted when not provided', () => {
  const payload = wire(buildTreatmentPayload(baseInput()));
  assert.deepStrictEqual(payload, { outsideInventory: true, medicineName: 'pencilin test' });
  assert.equal('vetCost' in payload, false);
  assert.equal('doseAmount' in payload, false);
  assert.equal('doseUnit' in payload, false);
  assert.equal('nextDoseDays' in payload, false);
  assert.equal('condition' in payload, false);
});

test('buildTreatmentPayload: vetCost 0 is a valid provided cost; negative / non-numeric are dropped', () => {
  assert.equal(wire(buildTreatmentPayload(baseInput({ vetCost: '0' }))).vetCost, 0);
  assert.equal('vetCost' in wire(buildTreatmentPayload(baseInput({ vetCost: '-5' }))), false);
  assert.equal('vetCost' in wire(buildTreatmentPayload(baseInput({ vetCost: 'abc' }))), false);
});

/** One row exactly as `GET /inventory/units` returns it (`UnitResponseDto`, OpenAPI 2026-12). */
function unitRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'unit-1',
    name: 'Millilitre',
    symbol: 'ml',
    dimension: 'VOLUME',
    conversionToBase: 0.001,
    isSystemDefault: true,
    deletedAt: null,
    farmId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('normalizeUnits: keeps symbol/name/dimension from the real UnitResponseDto shape', () => {
  const units = normalizeUnits([
    unitRow(),
    unitRow({ id: 'unit-2', name: 'Kilogram', symbol: 'kg', dimension: 'WEIGHT', conversionToBase: 1 }),
    unitRow({ id: 'unit-3', name: 'Pieces', symbol: 'pcs', dimension: 'COUNT', conversionToBase: null }),
  ]);

  assert.deepEqual(units, [
    { symbol: 'ml', name: 'Millilitre', dimension: 'VOLUME' },
    { symbol: 'kg', name: 'Kilogram', dimension: 'WEIGHT' },
    { symbol: 'pcs', name: 'Pieces', dimension: 'COUNT' },
  ]);
});

test('normalizeUnits: dedupes the merged system+farm catalogue by symbol (first row wins)', () => {
  const units = normalizeUnits([
    unitRow({ id: 'sys-ml', name: 'Millilitre', symbol: 'ml' }),
    unitRow({ id: 'farm-ml', name: 'Farm ml', symbol: 'ml', farmId: 'farm-1', isSystemDefault: false }),
  ]);
  assert.deepEqual(units, [{ symbol: 'ml', name: 'Millilitre', dimension: 'VOLUME' }]);
});

test('normalizeUnits: drops malformed rows and keeps unknown/missing dimension as null', () => {
  const units = normalizeUnits([
    { id: 'no-symbol', name: 'Broken' },
    { id: 'no-name', symbol: 'x' },
    null,
    'junk',
    unitRow({ symbol: 'bag', name: 'Bag', dimension: 'SOMETHING_ELSE' }),
    unitRow({ symbol: 'dose', name: 'Dose', dimension: undefined }),
  ]);
  assert.deepEqual(units, [
    { symbol: 'bag', name: 'Bag', dimension: 'SOMETHING_ELSE' },
    { symbol: 'dose', name: 'Dose', dimension: null },
  ]);
});

test('normalizeUnits: graceful on empty / non-array input', () => {
  assert.deepEqual(normalizeUnits([]), []);
  assert.deepEqual(normalizeUnits([{}]), []);
});
