/**
 * Money entry in taka: the boxed ৳ input the app already uses for costs (`StepperField` with a ৳ prefix). `step` is what
 * the - / + buttons move by; typing any amount is always allowed.
 */
import { StepperField } from '../../components/forms/StepperField.tsx';
import { useLocale } from '../../providers/LocaleProvider.tsx';

export interface TakaFieldProps {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  step?: number;
  optional?: boolean;
  hint?: string;
  error?: string;
  testID: string;
}

export function TakaField({ label, value, onChange, step = 100, optional = false, hint, error, testID }: TakaFieldProps) {
  const { t } = useLocale();
  return (
    <StepperField
      label={optional ? `${label} (${t('field.optional')})` : label}
      value={value}
      onChange={onChange}
      step={step}
      min={0}
      decimals={2}
      prefix={t('inventory.field.currency')}
      hint={hint}
      error={error}
      testID={testID}
    />
  );
}
