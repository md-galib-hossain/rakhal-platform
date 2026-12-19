/**
 * The ONE nutrition field group (ADR-026): used by the Create Feed Item sheet and the Edit nutrition sheet. A short
 * required block (DM, CP, ME) and a collapsible "More nutrients" block for the ten optional ones. Empty = not
 * measured (null), never 0.
 *
 * Layout: the values are short, so they sit in a grid instead of one full-width row each. DM, CP and ME share one
 * row (short labels, the full names in one caption line); the optional nutrients go two per row. At large system
 * font scale (`shouldStack`) the grid becomes one column so a label or a value never gets clipped.
 */
import { useState, type ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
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

/** Split `items` into rows of `perRow` (a single column when `perRow` is 1). */
export function chunk<T>(items: readonly T[], perRow: number): T[][] {
  const size = Math.max(1, Math.floor(perRow));
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

function Grid<T extends string>({
  keys,
  perRow,
  gap,
  render,
  testID,
}: {
  keys: readonly T[];
  perRow: number;
  gap: number;
  render: (key: T) => ReactNode;
  testID: string;
}) {
  return (
    <View style={{ gap }} testID={testID}>
      {chunk(keys, perRow).map((row) => (
        <View key={row.join('-')} style={{ flexDirection: 'row', gap, alignItems: 'flex-start' }}>
          {row.map((key) => (
            // minWidth 0 lets a flex child shrink below its content; a short last row keeps the column width.
            <View key={key} style={{ flex: 1, minWidth: 0 }}>
              {render(key)}
            </View>
          ))}
          {row.length < perRow
            ? Array.from({ length: perRow - row.length }, (_, i) => <View key={`pad-${i}`} style={{ flex: 1 }} />)
            : null}
        </View>
      ))}
    </View>
  );
}

export function NutritionFields({ value, onChange, errors, initiallyOpen = false, testIDPrefix }: NutritionFieldsProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const { fontScale } = useWindowDimensions();
  const stacked = shouldStack(fontScale);
  const [open, setOpen] = useState(initiallyOpen);
  // A range error on a hidden optional field must never stay out of sight.
  const showMore = open || OPTIONAL_NUTRIENTS.some((k) => errors[k]);
  const gap = tokens.spacing.sm;
  return (
    <View style={{ gap: tokens.spacing.md }} testID={`${testIDPrefix}-nutrition`}>
      <Text role="label" weight="semibold">
        {t('inventory.nutri.title')}
      </Text>
      <Text role="caption" color="mutedForeground">
        {t('inventory.nutri.requiredHint')}
      </Text>
      <Grid
        keys={REQUIRED_NUTRIENTS}
        perRow={stacked ? 1 : 3}
        gap={gap}
        testID={`${testIDPrefix}-required-grid`}
        render={(key) => (
          <NumberField
            label={t(stacked ? `inventory.nutri.${key}` : `inventory.nutri.short.${key}`)}
            value={value[key]}
            onChange={(v) => onChange(key, v)}
            error={errors[key]}
            testID={`${testIDPrefix}-${key}`}
          />
        )}
      />
      {stacked ? null : (
        <Text role="caption" color="mutedForeground">
          {t('inventory.nutri.legend')}
        </Text>
      )}
      <Button
        label={t(showMore ? 'inventory.nutri.less' : 'inventory.nutri.more')}
        variant="secondary"
        size="md"
        onPress={() => setOpen((o) => !o)}
        testID={`${testIDPrefix}-more`}
      />
      {showMore ? (
        <Grid
          keys={OPTIONAL_NUTRIENTS}
          perRow={stacked ? 1 : 2}
          gap={gap}
          testID={`${testIDPrefix}-optional-grid`}
          render={(key) => (
            <NumberField
              label={t(`inventory.nutri.${key}`)}
              value={value[key]}
              onChange={(v) => onChange(key, v)}
              error={errors[key]}
              optional
              testID={`${testIDPrefix}-${key}`}
            />
          )}
        />
      ) : null}
    </View>
  );
}
