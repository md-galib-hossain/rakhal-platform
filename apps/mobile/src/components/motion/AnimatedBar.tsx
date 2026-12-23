/**
 * A bar whose fill grows from its old width to the new one (LESSONS 2026-12-18 "Values move"): 500ms ease-out, width on
 * the JS driver (layout property). Starts settled unless `fromZero` (use it for a sheet, never inside a long list).
 * When it has just reached 100% (and the change was animated) the track pops once: a short, subtle thickening. With reduced
 * motion the fill is set at once and there is no pop.
 */
import { useEffect, useRef } from 'react';
import { Animated, Easing, View, type StyleProp, type ViewStyle } from 'react-native';
import { useReduceMotion } from '../internal/useReduceMotion.ts';
import { clamp01, justCompleted, MOTION_MS, PULSE_DOWN_MS, PULSE_UP_MS } from './motion-math.ts';

export interface AnimatedBarProps {
  /** 0..1 */
  fraction: number;
  fillColor: string;
  /** The track: height, radius, border, background. */
  trackStyle: StyleProp<ViewStyle>;
  fromZero?: boolean;
  testID?: string;
}

export function AnimatedBar({ fraction, fillColor, trackStyle, fromZero = false, testID }: AnimatedBarProps) {
  const reduce = useReduceMotion();
  const target = clamp01(fraction);
  const width = useRef(new Animated.Value(fromZero ? 0 : target)).current;
  const pop = useRef(new Animated.Value(0)).current;
  const last = useRef(fromZero ? 0 : target);

  useEffect(() => {
    const prev = last.current;
    last.current = target;
    if (reduce || prev === target) {
      width.setValue(target);
      return;
    }
    const done = justCompleted(prev, target);
    const run = Animated.timing(width, { toValue: target, duration: MOTION_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.start(({ finished }) => {
      if (!finished || !done) return;
      Animated.sequence([
        Animated.timing(pop, { toValue: 1, duration: PULSE_UP_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pop, { toValue: 0, duration: PULSE_DOWN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start();
    });
    return () => run.stop();
  }, [target, reduce, width, pop]);

  return (
    <Animated.View testID={testID} style={{ transform: [{ scaleY: pop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }] }}>
      <View style={[trackStyle, { overflow: 'hidden', flexDirection: 'row' }]}>
        <Animated.View
          style={{ width: width.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }), height: '100%', backgroundColor: fillColor }}
        />
      </View>
    </Animated.View>
  );
}
