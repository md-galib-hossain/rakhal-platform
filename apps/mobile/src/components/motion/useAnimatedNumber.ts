/**
 * The number to show while a value counts from its old figure to the new one (LESSONS "Values move").
 * Returns the target itself, exactly, once the count is over, and straight away when motion is reduced.
 * `fromZero`: also count up from 0 on first mount (a sheet opening); default is to start settled (a card in a list).
 */
import { useEffect, useRef, useState } from 'react';
import { countValue, MOTION_MS, progressAt, shouldAnimate } from './motion-math.ts';
import { useReduceMotion } from '../internal/useReduceMotion.ts';

export interface AnimatedNumberOptions {
  /** Decimals of the final figure; intermediate steps are rounded to it. */
  digits: number;
  fromZero?: boolean;
  durationMs?: number;
}

export function useAnimatedNumber(target: number, { digits, fromZero = false, durationMs = MOTION_MS }: AnimatedNumberOptions): number {
  const reduce = useReduceMotion();
  const [shown, setShown] = useState(fromZero ? 0 : target);
  const current = useRef(shown);
  const frame = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);

  useEffect(() => {
    const from = current.current;
    const stop = () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
    if (!shouldAnimate(from, target, reduce)) {
      stop();
      current.current = target;
      setShown(target);
      return stop;
    }
    const start = Date.now();
    const tick = () => {
      const p = progressAt(Date.now() - start, durationMs);
      const v = countValue(from, target, p, digits);
      current.current = v;
      setShown(v);
      frame.current = p >= 1 ? null : requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return stop;
  }, [target, reduce, digits, durationMs]);

  return shown;
}
