/** Shared parts of the case action sheets (T4-S2). The writes are online only (ADR-006 section 2). */
import { View } from 'react-native';
import { ApiError, NetworkError } from '@rakhal/api-client';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FieldHeader } from '../purchasing/PurchasingSheetFrame.tsx';
import { SYMPTOMS } from './health-model.ts';

export function useOffline(): boolean {
  return useSync().snapshot.state === 'offline';
}

/** What to show for a failed write. After a lost connection the server may have saved it, so say that. */
export function useWriteError(): (error: unknown) => string {
  const { t } = useLocale();
  return (error) => {
    if (error instanceof NetworkError) return t('health.action.maybeSaved');
    // The server's own reason (not enough stock, expired batch) is the useful part.
    if (error instanceof ApiError && error.status < 500 && error.message) return error.message;
    return t('health.action.failed');
  };
}

export interface ChoiceProps<T extends string> {
  label: string;
  required?: boolean;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  testID: string;
}

export function Choice<T extends string>({ label, required = false, options, value, onChange, testID }: ChoiceProps<T>) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: tokens.spacing.xs }}>
      <FieldHeader label={label} required={required} />
      <ChipGroup accessibilityLabel={label}>
        {options.map((o) => (
          <Chip key={o.value} label={o.label} selected={value === o.value} onPress={() => onChange(o.value)} testID={`${testID}-${o.value}`} />
        ))}
      </ChipGroup>
    </View>
  );
}

export function FieldError({ message, testID }: { message: string | null; testID: string }) {
  return message ? (
    <Text role="caption" color="destructiveText" testID={testID} accessibilityLiveRegion="polite">
      {message}
    </Text>
  ) : null;
}

export function SymptomToggles({ value, onChange, testID }: { value: readonly string[]; onChange: (next: string[]) => void; testID: string }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  // Symptoms already on the case that are not presets stay listed, so they can be kept or cleared.
  const options = [
    ...SYMPTOMS.map((s) => ({ value: s.value, label: t(s.labelKey) })),
    ...value.filter((v) => !SYMPTOMS.some((s) => s.value === v)).map((v) => ({ value: v, label: v })),
  ];
  return (
    <View style={{ gap: tokens.spacing.xs }}>
      <FieldHeader label={t('health.field.symptoms')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <PressableSurface
              key={o.value}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={o.label}
              pressedStyle="overlay"
              onPress={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
              testID={`${testID}-${o.value}`}
              style={{
                minHeight: tokens.touchTarget.min,
                flexDirection: 'row',
                alignItems: 'center',
                gap: tokens.spacing.xs,
                paddingHorizontal: tokens.spacing.md,
                paddingVertical: tokens.spacing.sm,
                borderRadius: tokens.radius.md,
                borderWidth: 1,
                borderColor: on ? colors.primary : colors.inputBorder,
                backgroundColor: on ? colors.successTint : colors.popover,
              }}
            >
              {on ? <Glyph name="check" size={16} color="primaryText" /> : null}
              <Text role="label">{o.label}</Text>
            </PressableSurface>
          );
        })}
      </View>
    </View>
  );
}
