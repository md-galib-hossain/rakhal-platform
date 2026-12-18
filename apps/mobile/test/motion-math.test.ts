import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clamp01, countValue, easeOutCubic, justCompleted, MOTION_MS, progressAt, roundTo, shouldAnimate } from '../src/components/motion/motion-math.ts';
import { surplusOf } from '../src/feed/feed-model.ts';

describe('motion-math', () => {
  it('duration is inside the 400-600ms rule', () => {
    assert.ok(MOTION_MS >= 400 && MOTION_MS <= 600);
  });

  it('easeOutCubic starts at 0, ends at 1, is monotonic and front-loaded', () => {
    assert.equal(easeOutCubic(0), 0);
    assert.equal(easeOutCubic(1), 1);
    assert.ok(easeOutCubic(0.5) > 0.5);
    let prev = 0;
    for (let i = 1; i <= 20; i++) {
      const v = easeOutCubic(i / 20);
      assert.ok(v >= prev);
      prev = v;
    }
    assert.equal(easeOutCubic(2), 1);
    assert.equal(easeOutCubic(-1), 0);
  });

  it('progressAt clamps and treats a zero duration as finished', () => {
    assert.equal(progressAt(250, 500), 0.5);
    assert.equal(progressAt(900, 500), 1);
    assert.equal(progressAt(-5, 500), 0);
    assert.equal(progressAt(0, 0), 1);
  });

  it('countValue: exact at both ends, never past the final precision, never outside the range', () => {
    assert.equal(countValue(2, 5, 0, 1), 2);
    assert.equal(countValue(2, 5, 1, 1), 5);
    assert.equal(countValue(2, 5.3, 1, 1), 5.3);
    for (let i = 0; i <= 40; i++) {
      const v = countValue(0.4, 2.2, i / 40, 1);
      assert.equal(v, roundTo(v, 1), `step ${i} has more than 1 decimal: ${v}`);
      assert.ok(v >= 0.4 && v <= 2.2);
    }
  });

  it('countValue counts down as well as up, and returns the target when nothing changes', () => {
    const mid = countValue(10, 0, 0.5, 0);
    assert.ok(mid > 0 && mid < 10);
    assert.equal(countValue(3, 3, 0.4, 2), 3);
  });

  it('shouldAnimate: not for reduced motion, no change or a non-finite value', () => {
    assert.equal(shouldAnimate(1, 2, false), true);
    assert.equal(shouldAnimate(1, 2, true), false);
    assert.equal(shouldAnimate(2, 2, false), false);
    assert.equal(shouldAnimate(Number.NaN, 2, false), false);
    assert.equal(shouldAnimate(0, Number.POSITIVE_INFINITY, false), false);
  });

  it('justCompleted only on the step that reaches 100%', () => {
    assert.equal(justCompleted(0.6, 1), true);
    assert.equal(justCompleted(0, 1.4), true);
    assert.equal(justCompleted(1, 1), false);
    assert.equal(justCompleted(0.2, 0.9), false);
    assert.equal(justCompleted(1, 0.5), false);
  });

  it('clamp01 maps junk to 0', () => {
    assert.equal(clamp01(Number.NaN), 0);
    assert.equal(clamp01(3), 1);
  });
});

describe('surplusOf', () => {
  it('is 0 inside the met tolerance and when there is no target', () => {
    assert.equal(surplusOf(2.05, 2), 0);
    assert.equal(surplusOf(1.9, 2), 0);
    assert.equal(surplusOf(5, null), 0);
    assert.equal(surplusOf(5, 0), 0);
  });
  it('is how far past need she was fed, two decimals', () => {
    assert.equal(surplusOf(2.4, 2), 0.4);
    assert.equal(surplusOf(22.5, 20), 2.5);
  });
});
