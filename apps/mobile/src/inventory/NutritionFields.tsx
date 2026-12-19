/**
 * The ONE nutrition field group (ADR-026): used by the Create Feed Item sheet and the Edit nutrition sheet. A short
 * required block (DM, CP, ME) and a collapsible "More nutrients" block for the ten optional ones. Empty = not
 * measured (null), never 0.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { OPTIONAL_NUTRIENTS, REQUIRED_NUTRIENTS, type FeedErrors } from './feed-equip-write-model.ts';
import type { FeedNutrition, NutrientKey } from './inventory-model.ts';
import { NumberField } from './NumberField.tsx';

export interface NutritionFieldsProps {
  value: FeedNutrition;
  onChange: (key: NutrientKey, value: number | null) => void;
  errors: FeedErrors;
  /** Start with the optional block open (the Edit nutrition sheet when an optional value is already set). */
  initiallyOpen?: boolean;
  testIDPrefix: string;
}

export function NutritionFields({ value, onChange, errors, initiallyOpen = false, testIDPrefix }: NutritionFieldsProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const [open, setOpen] = useState(initiallyOpen);
  // A range error on a hidden optional field must never stay out of sight.
  const showMore = open || OPTIONAL_NUTRIENTS.some((k) => errors[k]);
  return (
    <View style={{ gap: tokens.spacing.md }} testID={`${testIDPrefix}-nutrition`}>
      <Text role="label" weight="semibold">
        {t('inventory.nutri.title')}
      </Text>
      <Text role="caption" color="mutedForeground">
        {t('inventory.nutri.requiredHint')}
      </Text>
      {REQUIRED_NUTRIENTS.map((key) => (
        <NumberField
          key={key}
          label={t(`inventory.nutri.${key}`)}
          value={value[key]}
          onChange={(v) => onChange(key, v)}
          error={errors[key]}
          testID={`${testIDPrefix}-${key}`}
        />
      ))}
      <Button
        label={t(showMore ? 'inventory.nutri.less' : 'inventory.nutri.more')}
        variant="secondary"
        size="md"
        onPress={() => setOpen((o) => !o)}
        testID={`${testIDPrefix}-more`}
      />
      {showMore
        ? OPTIONAL_NUTRIENTS.map((key) => (
            <NumberField
              key={key}
              label={t(`inventory.nutri.${key}`)}
              value={value[key]}
              onChange={(v) => onChange(key, v)}
              error={errors[key]}
              optional
              testID={`${testIDPrefix}-${key}`}
            />
          ))
        : null}
    </View>
  );
}
