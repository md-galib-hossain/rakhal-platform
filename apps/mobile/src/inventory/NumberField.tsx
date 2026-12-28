/**
 * Compact numeric field for the feed forms (nutrition, prices): a TextField on the decimal keypad that keeps its own
 * draft string, so "12." mid-typing is legal and Bangla digits work. Reports a number, or null when emptied.
 * Invalid keystrokes (letters, signs, a second separator, too many fraction digits) are ignored.
 */
import { useEffect, useState } from 'react';
import { TextField } from '../components/forms/TextField.tsx';
import { parseDecimalInput, toInputString } from '../components/forms/decimal-input.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';

export interface NumberFieldProps {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  decimals?: number;
  unit?: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  testID?: string;
  /** A weight or litre amount: show the 0.1 buttons. */
  stepper?: boolean;
}

export function NumberField({ label, value, onChange, decimals = 2, unit, hint, error, optional, testID, stepper }: NumberFieldProps) {
  const { digits } = useLocale();
  const [draft, setDraft] = useState(() => toInputString(value, decimals, digits));

  // Follow external changes (a reset, a digit-system switch) without fighting the user's own typing.
  useEffect(() => {
    const parsed = parseDecimalInput(draft, { decimals });
    if (parsed.kind === 'invalid' ? value !== null : parsed.value !== value) setDraft(toInputString(value, decimals, digits));
  }, [value, decimals, digits]);

  return (
    <TextField
      label={label}
      value={draft}
      onChangeText={(text) => {
        const parsed = parseDecimalInput(text, { decimals });
        if (parsed.kind === 'invalid') return;
        setDraft(text);
        onChange(parsed.value);
      }}
      keyboardType="decimal-pad"
      unit={unit}
      hint={hint}
      error={error}
      optional={optional}
      testID={testID}
      stepper={stepper ? { decimals } : undefined}
    />
  );
}
