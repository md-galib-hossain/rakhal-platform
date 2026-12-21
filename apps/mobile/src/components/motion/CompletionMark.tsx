/**
 * The "this one is done" mark: a thin ring with a tick, drawn in the brand edge colour, no fill, no pill. It scales and fades
 * in once when it appears (a nutrient reaching its need); `settled` (the screen opened with it already done) or reduced
 * motion shows it at once; `delayMs` lets the bar finish filling first. Decorative: the words beside it carry the meaning.
 */
import { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Glyph } from '../internal/Glyph.tsx';
import { useReduceMotion } from '../internal/useReduceMotion.ts';
import { useTheme } from '../../providers/ThemeProvider.tsx';

export function CompletionMark({
  settled = false,
  delayMs = 0,
  size = 20,
  fill,
  testID,
}: {
  settled?: boolean;
  delayMs?: number;
  /** Ring diameter in dp. */
  size?: number;
  /** Fill behind the tick (the surface it sits on) when it overlaps something, e.g. the end of a bar. */
  fill?: string;
  testID?: string;
}) {
  const { colors } = useTheme();
  const reduce = useReduceMotion();
  const appear = useRef(new Animated.Value(settled ? 1 : 0)).current;
  useEffect(() => {
    if (settled || reduce) {
      appear.setValue(1);
      return;
    }
    const run = Animated.timing(appear, { toValue: 1, duration: 320, delay: delayMs, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [settled, reduce, delayMs, appear]);
  return (
    <Animated.View
      testID={testID}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ opacity: appear, transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] }}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 1,
          borderColor: colors.primaryEdge,
          backgroundColor: fill,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Glyph name="check" size={16} color="primaryEdge" />
      </View>
    </Animated.View>
  );
}
