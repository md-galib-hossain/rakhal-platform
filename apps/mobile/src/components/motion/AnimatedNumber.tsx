/**
 * A text whose number counts from its old value to the new one (LESSONS 2026-12-18 "Values move").
 * `format` builds the WHOLE string from the number, so the caller keeps `useFormat()` / `t()` (Bangla digits, units,
 * "{fed}/{need}", "{met} of {total}") and the final text is exactly what a static Text would show. Tabular numerals keep
 * the width from jittering. The screen reader gets the final text at once (it must not hear the count).
 */
import { Text, type TextProps } from '../primitives/Text.tsx';
import { useAnimatedNumber } from './useAnimatedNumber.ts';

export interface AnimatedNumberProps extends Omit<TextProps, 'children'> {
  value: number;
  /** Decimals of the final figure (steps are rounded to it). */
  digits: number;
  format: (n: number) => string;
  /** Count up from 0 when first shown. Leave off inside long lists (a row scrolling in must not animate). */
  fromZero?: boolean;
  durationMs?: number;
}

export function AnimatedNumber({ value, digits, format, fromZero, durationMs, style, ...rest }: AnimatedNumberProps) {
  const shown = useAnimatedNumber(value, { digits, fromZero, durationMs });
  return (
    <Text {...rest} accessibilityLabel={rest.accessibilityLabel ?? format(value)} style={[{ fontVariant: ['tabular-nums'] }, style]}>
      {format(shown)}
    </Text>
  );
}
