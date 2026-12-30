/**
 * A labelled decimal input with a unit (T-20261221-galib-01): the shared `TextField` plus the decimal keyboard and a local
 * draft, so "2." can be typed. Invalid keystrokes are ignored; a value above `max` is ignored. `KgInput` does the same but
 * its unit is fixed to kg; the formulator also needs litres.
 */
import { useEffect, useState } from 'react';
import { TextField } from '../components/forms/TextField.tsx';
import { parseDecimalInput, toInputString } from '../components/forms/decimal-input.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';

export interface DecimalFieldProps {
  label: string;
  /** null = empty. */
  value: number | null;
  onChange: (value: number | null) => void;
  unit: string;
  max: number;
  decimals?: number;
  error?: string;
  hint?: string;
  disabled?: boolean;
  testID?: string;
}

export function DecimalField({ label, value, onChange, unit, max, decimals = 1, error, hint, disabled, testID }: DecimalFieldProps) {
  const { digits } = useLocale();
  const [draft, setDraft] = useState(() => toInputString(value, decimals, digits));

  // The value changed from outside: show it, unless the draft already means the same number.
  useEffect(() => {
    const parsed = parseDecimalInput(draft, { decimals });
    const same = parsed.kind === 'invalid' ? value === null : (parsed.value ?? null) === value;
    if (!same) setDraft(toInputString(value, decimals, digits));
  }, [value, digits, decimals]);

  const handle = (text: string) => {
    const parsed = parseDecimalInput(text, { decimals });
    if (parsed.kind === 'invalid') return;
    if (parsed.value !== null && parsed.value > max) return;
    setDraft(text);
    onChange(parsed.value);
  };

  return (
    <TextField
      label={label}
      value={draft}
      onChangeText={handle}
      unit={unit}
      error={error}
      hint={hint}
      keyboardType="decimal-pad"
      inputMode="decimal"
      stepper={{ decimals, max }}
      disabled={disabled}
      testID={testID}
    />
  );
}
