import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { splitsWord } from '../src/navigation/label-wrap.ts';

describe('splitsWord', () => {
  it('one line never splits', () => {
    assert.equal(splitsWord('Inventory', ['Inventory']), false);
  });
  it('a single word on two lines splits', () => {
    assert.equal(splitsWord('Inventory', ['Invent', 'ory']), true);
  });
  it('a break at a space is clean, with the space kept or dropped', () => {
    assert.equal(splitsWord('Sync now', ['Sync ', 'now']), false);
    assert.equal(splitsWord('Sync now', ['Sync', 'now']), false);
  });
  it('a break inside the second word splits', () => {
    assert.equal(splitsWord('Sync inventory', ['Sync ', 'inven', 'tory']), true);
  });
  it('empty input is clean', () => {
    assert.equal(splitsWord('', []), false);
  });
});
