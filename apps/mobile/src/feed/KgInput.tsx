/**
 * One plain kg input for the feed configuration sheet: the shared `TextField` with a `kg` unit and the decimal keyboard
 * (no stepper). Keeps a local draft so "2." can be typed; invalid keystrokes and values above `max` are ignored.
 */
import { useEffect, useState } from 'react';
import { TextField } from '../components/forms/TextField.tsx';
import { parseDecimalInput, toInputString } from '../components/forms/decimal-input.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';

export interface KgInputProps {
  label: string;
  accessibilityName?: string;
  /** null = empty. */
  value: number | null;
  onChange: (kg: number | null) => void;
  max: number;
  hint?: string;
  disabled?: boolean;
  testID?: string;
}

export function KgInput({ label, accessibilityName, value, onChange, max, hint, disabled, testID }: KgInputProps) {
  const { digits } = useLocale();
  const [draft, setDraft] = useState(() => toInputString(value, 2, digits));

  // The value changed from outside (a refetch after saving): show it, unless the draft already means the same number.
  useEffect(() => {
    const parsed = parseDecimalInput(draft, { decimals: 2 });
    const same = parsed.kind === 'invalid' ? value === null : (parsed.value ?? null) === value;
    if (!same) setDraft(toInputString(value, 2, digits));
  }, [value, digits]);

  const handle = (text: string) => {
    const parsed = parseDecimalInput(text, { decimals: 2 });
    if (parsed.kind === 'invalid') return;
    if (parsed.value !== null && parsed.value > max) return;
    setDraft(text);
    onChange(parsed.value);
  };

  return (
    <TextField
      label={label}
      accessibilityName={accessibilityName}
      value={draft}
      onChangeText={handle}
      unit="kg"
      hint={hint}
      keyboardType="decimal-pad"
      inputMode="decimal"
      disabled={disabled}
      testID={testID}
    />
  );
}
