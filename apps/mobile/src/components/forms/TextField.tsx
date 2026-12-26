/**
 * TextField (spec 2.3): one labelled text input. Label above (never floating), optional unit suffix inside, hint and
 * error below. The whole 56dp container is the touch target (tap anywhere focuses the input).
 *
 * - Single accessibility stop: the input is named `label` (+ `, unit` through a11y.fieldWithUnit); its accessibilityHint
 *   is the error when present, else the hint. The error also sits in a polite live region so it is announced.
 * - Unit never truncates. At a stacking font scale it drops UNDER the value when it is wider than 40% of the field.
 * - Focus: 2dp outside ring on the container (no border-width change). Error: `destructive` border + glyph + text.
 * - Sizes via minHeight only; no `numberOfLines`. `lineHeight` only when multiline (spike V-C3, unverified on device).
 * Callers pass already-translated strings.
 */
import { useRef, useState, type ReactNode, type Ref } from 'react';
import {
  Pressable,
  TextInput,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type TextInputFocusEvent,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius, spacing, touchTarget } from '../../theme/tokens.ts';
import { focusRingStyle } from '../internal/focus-ring.ts';
import { shouldDropUnit } from '../internal/layout-rules.ts';
import { Text } from '../primitives/Text.tsx';
import { FieldLabel, FieldMessages, useInputTextProps } from './field-parts.tsx';
import { Stepped } from './Stepped.tsx';

export const MULTILINE_MIN_HEIGHT = 112;

export interface TextFieldTrailingAction {
  icon: ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
  testID?: string;
}

export interface TextFieldProps {
  label: string;
  /** Screen-reader name when the visible label alone is ambiguous (e.g. "Quantity" repeated per row). Defaults to `label`. */
  accessibilityName?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  unit?: string;
  optional?: boolean;
  disabled?: boolean;
  inputRef?: Ref<TextInputInstance>;
  keyboardType?: TextInputProps['keyboardType'];
  inputMode?: TextInputProps['inputMode'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  /** Credential fields (WP5d): hide the characters, and tell the OS keyboard/autofill what the field is. */
  secureTextEntry?: boolean;
  autoComplete?: TextInputProps['autoComplete'];
  textContentType?: TextInputProps['textContentType'];
  autoCorrect?: boolean;
  returnKeyType?: TextInputProps['returnKeyType'];
  onSubmitEditing?: TextInputProps['onSubmitEditing'];
  maxLength?: number;
  autoFocus?: boolean;
  multiline?: boolean;
  onFocus?: (e: TextInputFocusEvent) => void;
  onBlur?: (e: TextInputFocusEvent) => void;
  /** Action rendered inside the trailing edge of the field (e.g. password toggle). */
  trailingAction?: TextFieldTrailingAction;
  /** Placed on the TextInput itself. */
  testID?: string;
  /** Weight or litre amounts: minus and plus buttons (0.1) around the box. */
  stepper?: { decimals?: number; max?: number };
}

function assignRef<T>(ref: Ref<T> | undefined, node: T | null): void {
  if (typeof ref === 'function') ref(node);
  else if (ref) (ref as { current: T | null }).current = node;
}

export function TextField({
  label,
  accessibilityName,
  value,
  onChangeText,
  placeholder,
  hint,
  error,
  unit,
  optional,
  disabled = false,
  inputRef,
  keyboardType,
  inputMode,
  autoCapitalize,
  secureTextEntry,
  autoComplete,
  textContentType,
  autoCorrect,
  returnKeyType,
  onSubmitEditing,
  maxLength,
  autoFocus,
  multiline = false,
  onFocus,
  onBlur,
  trailingAction,
  testID,
  stepper,
}: TextFieldProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const { fontScale } = useWindowDimensions();
  const innerRef = useRef<TextInputInstance | null>(null);
  const [focused, setFocused] = useState(false);
  const [widths, setWidths] = useState({ container: 0, unit: 0 });

  const inputText = useInputTextProps(value || placeholder || '', 'body', { multiline });
  const dropUnit = unit !== undefined && shouldDropUnit({ fontScale, unitWidth: widths.unit, containerWidth: widths.container });

  const textColor = disabled ? colors.mutedForeground : colors.foreground;
  const borderColor = disabled
    ? colors.border
    : error
      ? colors.destructive
      : focused
        ? colors.primary
        : colors.inputBorder;
  const spokenLabel = accessibilityName ?? label;
  const accessibilityLabel = unit ? t('a11y.fieldWithUnit', { label: spokenLabel, unit }) : spokenLabel;

  const box = (
      <Pressable
        accessible={false}
        disabled={disabled}
        onPress={() => innerRef.current?.focus()}
        onLayout={(e: LayoutChangeEvent) => setWidths((w) => ({ ...w, container: e.nativeEvent.layout.width }))}
        testID="text-field-container"
        style={[
          {
            minHeight: multiline ? MULTILINE_MIN_HEIGHT : touchTarget.primary,
            paddingHorizontal: spacing.md,
            borderWidth: 1,
            borderRadius: radius.md,
            backgroundColor: disabled ? colors.muted : colors.card,
            borderColor,
            flexDirection: dropUnit ? 'column' : 'row',
            alignItems: dropUnit ? 'stretch' : multiline ? 'flex-start' : 'center',
          },
          focused && !disabled ? focusRingStyle(colors) : null,
        ]}
      >
        <TextInput
          ref={(node) => {
            innerRef.current = node;
            assignRef(inputRef, node);
          }}
          testID={testID}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.mutedForeground}
          editable={!disabled}
          multiline={multiline}
          keyboardType={keyboardType}
          inputMode={inputMode}
          autoCapitalize={autoCapitalize}
          secureTextEntry={secureTextEntry}
          autoComplete={autoComplete}
          textContentType={textContentType}
          autoCorrect={autoCorrect}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          maxLength={maxLength}
          autoFocus={autoFocus}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={error ?? hint}
          accessibilityState={{ disabled }}
          allowFontScaling={inputText.allowFontScaling}
          maxFontSizeMultiplier={inputText.maxFontSizeMultiplier}
          cursorColor={colors.primaryText}
          selectionColor={colors.primaryText}
          style={[
            inputText.style,
            {
              flex: dropUnit ? undefined : 1,
              color: textColor,
              paddingVertical: spacing.sm,
              paddingHorizontal: 0,
              textAlignVertical: multiline ? 'top' : 'center',
              ...(multiline ? { minHeight: MULTILINE_MIN_HEIGHT - 2 } : null),
            },
          ]}
        />
        {unit ? (
          <View
            testID="text-field-unit"
            onLayout={(e: LayoutChangeEvent) => setWidths((w) => ({ ...w, unit: e.nativeEvent.layout.width }))}
            style={{
              flexShrink: 0,
              marginLeft: dropUnit ? 0 : spacing.sm,
              alignSelf: dropUnit ? 'flex-end' : multiline ? 'flex-start' : 'center',
              paddingBottom: dropUnit ? spacing.sm : 0,
              paddingTop: multiline && !dropUnit ? spacing.sm : 0,
            }}
          >
            <Text role="label" color="mutedForeground">
              {unit}
            </Text>
          </View>
        ) : null}
        {trailingAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={trailingAction.accessibilityLabel}
            onPress={trailingAction.onPress}
            disabled={disabled}
            testID={trailingAction.testID}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={{
              minWidth: touchTarget.min,
              minHeight: touchTarget.min,
              justifyContent: 'center',
              alignItems: 'center',
              marginLeft: spacing.xs,
              marginRight: -spacing.xs,
            }}
          >
            {trailingAction.icon}
          </Pressable>
        ) : null}
      </Pressable>
  );

  return (
    <View style={{ marginHorizontal: 2 }}>
      <FieldLabel label={label} optional={optional} />
      <View style={{ marginTop: spacing.xs }}>
        {stepper ? (
          <Stepped
            value={value}
            onChangeText={onChangeText}
            label={spokenLabel}
            max={stepper.max}
            decimals={stepper.decimals}
            disabled={disabled}
            testID={testID}
          >
            {box}
          </Stepped>
        ) : (
          box
        )}
      </View>
      <FieldMessages hint={hint} error={error} />
    </View>
  );
}
