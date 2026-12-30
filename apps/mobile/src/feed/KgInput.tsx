/**
 * One plain kg input for the feed configuration sheet: the shared `TextField` with a `kg` unit and the decimal keyboard
 * (no stepper). Keeps a local draft so "2." can be typed; invalid keystrokes and values above `max` are ignored.
 */
import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import { Stepped } from '../components/forms/Stepped.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { parseDecimalInput, toInputString } from '../components/forms/decimal-input.ts';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';

export interface KgInputProps {
  label: string;
  accessibilityName?: string;
  /** null = empty. */
  value: number | null;
  onChange: (kg: number | null) => void;
  max: number;
  hint?: string;
  disabled?: boolean;
  /** A boxed number with the unit inside (no label above): for rows where the name is already beside it. */
  compact?: boolean;
  testID?: string;
}

export function KgInput({ label, accessibilityName, value, onChange, max, hint, disabled, compact = false, testID }: KgInputProps) {
  const { digits, t } = useLocale();
  const { colors, tokens } = useTheme();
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

  if (compact) {
    return (
      <Stepped value={draft} onChangeText={handle} label={accessibilityName ?? label} max={max} disabled={disabled} testID={testID}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minWidth: 80,
          height: tokens.touchTarget.min,
          paddingHorizontal: tokens.spacing.sm,
          gap: tokens.spacing.xs,
          borderRadius: tokens.radius.md,
          borderWidth: 1,
          borderColor: colors.inputBorder,
          backgroundColor: disabled ? colors.muted : colors.card,
        }}
      >
        <TextInput
          testID={testID}
          value={draft}
          onChangeText={handle}
          editable={!disabled}
          keyboardType="decimal-pad"
          inputMode="decimal"
          selectTextOnFocus
          accessibilityLabel={accessibilityName ?? label}
          placeholder="0"
          placeholderTextColor={colors.mutedForeground}
          style={{ flex: 1, minWidth: 0, textAlign: 'right', color: colors.foreground, fontSize: 16, fontWeight: '700', paddingVertical: 0 }}
        />
        <Text role="caption" color="mutedForeground">
          {t('feed.kgUnit')}
        </Text>
      </View>
      </Stepped>
    );
  }

  return (
    <TextField
      label={label}
      accessibilityName={accessibilityName}
      value={draft}
      onChangeText={handle}
      unit={t('feed.kgUnit')}
      hint={hint}
      keyboardType="decimal-pad"
      inputMode="decimal"
      disabled={disabled}
      testID={testID}
      stepper={{ max }}
    />
  );
}
