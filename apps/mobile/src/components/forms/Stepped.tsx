/** Minus and plus buttons around a weight or litre input. The value stays the caller's plain text. */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { DigitSystem } from '@rakhal/domain';
import { useFormat } from '../../i18n/useFormat.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { spacing } from '../../theme/tokens.ts';
import { IconButton } from '../actions/IconButton.tsx';
import { canStep, parseDecimalInput, stepValue, toInputString } from './decimal-input.ts';

export const AMOUNT_STEP = 0.1;

export interface SteppedProps {
  value: string;
  onChangeText: (text: string) => void;
  /** Names the field for the screen reader. */
  label: string;
  max?: number;
  /** Fraction digits the field keeps; at least 1 so a 0.1 step is not lost. Default 2. */
  decimals?: number;
  /** Digits written back. Pass 'latn' for inputs that only accept Latin digits. Default: the user's. */
  digits?: DigitSystem;
  disabled?: boolean;
  testID?: string;
  children: ReactNode;
}

export function Stepped({ value, onChangeText, label, max, decimals = 2, digits, disabled = false, testID, children }: SteppedProps) {
  const locale = useLocale();
  const format = useFormat();
  const places = Math.max(1, decimals);
  const bounds = { step: AMOUNT_STEP, min: 0, max, decimals: places };
  const parsed = parseDecimalInput(value, { decimals: places });
  const step = format.number(AMOUNT_STEP, { fractionDigits: 1 });

  const button = (direction: 1 | -1) => (
    <IconButton
      icon={direction === 1 ? 'plus' : 'minus'}
      accessibilityLabel={locale.t(direction === 1 ? 'stepper.increase' : 'stepper.decrease', { label, step })}
      disabled={disabled || parsed.kind === 'invalid' || !canStep(parsed.value, direction, bounds)}
      onPress={() => onChangeText(toInputString(stepValue(parsed.value, direction, bounds), places, digits ?? locale.digits))}
      testID={testID ? `${testID}-${direction === 1 ? 'plus' : 'minus'}` : undefined}
    />
  );

  return (
    // flexShrink: inside a row (feed and recipe lines) the input's own width would otherwise push the minus button off the card.
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 1, minWidth: 0 }}>
      {button(-1)}
      <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>{children}</View>
      {button(1)}
    </View>
  );
}

/** True for a stock unit that is weighed in kg or measured in litres. */
export function isWeightOrLitre(unit: string | null | undefined): boolean {
  return /^(kg|l|lt|ltr|litre|liter|কেজি|লিটার)$/i.test(unit?.trim() ?? '');
}
