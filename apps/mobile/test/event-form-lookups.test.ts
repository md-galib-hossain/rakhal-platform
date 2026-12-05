import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTreatmentPayload,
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
