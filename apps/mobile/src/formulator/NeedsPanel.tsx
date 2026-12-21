/**
 * "Needs" segment (T-20261221-galib-01): what one animal needs per day, from the server's requirement model (the farm's own
 * feeding settings). Either an average animal typed by hand (weight, milk) or one of the farm's cows. Read only: nothing is
 * saved. Minerals are shown in grams (finding W9). The farm-settings editor and the per-cow override of the web are not on
 * mobile yet (listed in the PR as follow-ups).
 */
import { useMemo, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { cattleTitle } from '../cattle/cattle-model.ts';
import { Button } from '../components/actions/Button.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { AnimalPickerModal } from '../events/AnimalPickerModal.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { DecimalField } from './DecimalField.tsx';
import { NUTRIENT_LABEL, UNIT_LABEL, decimalsOf } from './FitGrid.tsx';
import { NUTRIENT_ORDER, NUTRIENT_UNIT } from './formula-math.ts';
import { ANIMAL_LIMITS, validAnimal } from './formulator-model.ts';
import { useRequirement, type RequirementTarget } from './useRequirement.ts';

type Mode = 'average' | 'cow';

export function NeedsPanel() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { fontScale } = useWindowDimensions();
  const stacked = shouldStack(fontScale);

  const [mode, setMode] = useState<Mode>('average');
  const [weight, setWeight] = useState<number | null>(550);
  const [milk, setMilk] = useState<number | null>(20);
  const [cow, setCow] = useState<{ id: string; label: string } | null>(null);
  const [cowOpen, setCowOpen] = useState(false);

  const target: RequirementTarget = useMemo(() => {
    if (mode === 'cow') return cow ? { cattleId: cow.id } : null;
    const animal = validAnimal(weight, milk);
    return animal ? { animal } : null;
  }, [mode, cow, weight, milk]);
  const need = useRequirement(target);

  const invalid = mode === 'average' && target === null;

  return (
    <ScrollView
      contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.md }}
      keyboardShouldPersistTaps="handled"
      testID="formulator-needs"
    >
      <Text role="title" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
        {t('formulator.needs.title')}
      </Text>
      <Text role="caption" color="mutedForeground">
        {t('formulator.needs.hint')}
      </Text>

      <FilterChips
        options={[
          { key: 'average', label: t('formulator.builder.target.average'), testID: 'formulator-needs-mode-average' },
          { key: 'cow', label: t('formulator.builder.target.cow'), testID: 'formulator-needs-mode-cow' },
        ]}
        selected={mode}
        onSelect={setMode}
        accessibilityLabel={t('formulator.needs.mode')}
      />

      {mode === 'average' ? (
        <View style={{ flexDirection: stacked ? 'column' : 'row', gap: tokens.spacing.sm }}>
          <View style={{ flex: 1 }}>
            <DecimalField
              label={t('formulator.builder.target.weight')}
              value={weight}
              onChange={setWeight}
              unit={t('formulator.unit.kg')}
              max={ANIMAL_LIMITS.weightKg.max}
              decimals={0}
              testID="formulator-needs-weight"
            />
          </View>
          <View style={{ flex: 1 }}>
            <DecimalField
              label={t('formulator.builder.target.milk')}
              value={milk}
              onChange={setMilk}
              unit="L"
              max={ANIMAL_LIMITS.milkLitres.max}
              decimals={1}
              testID="formulator-needs-milk"
            />
          </View>
        </View>
      ) : (
        <Button
          label={cow ? `${t('formulator.builder.target.changeCow')}: ${cow.label}` : t('formulator.builder.target.pickCow')}
          variant="secondary"
          size="md"
          onPress={() => setCowOpen(true)}
          testID="formulator-needs-pick-cow"
        />
      )}
      {invalid ? (
        <Text role="caption" color="destructiveText" testID="formulator-needs-invalid">
          {t('formulator.builder.target.limits')}
        </Text>
      ) : null}

      {need.status === 'error' ? (
        <ErrorState kind="network" message={t('formulator.builder.needFailed')} onRetry={need.retry} testID="formulator-needs-error" />
      ) : need.requirement ? (
        <View style={{ gap: tokens.spacing.xs }} testID="formulator-needs-table">
          <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
            {t('formulator.needs.table')}
          </Text>
          {need.requirement.weightKg !== null && need.requirement.milkLitres !== null ? (
            <Text role="caption" color="mutedForeground">
              {t('formulator.builder.basedOn', {
                weight: format.numberSafe(need.requirement.weightKg),
                milk: format.numberSafe(need.requirement.milkLitres, { fractionDigits: 1 }),
              })}
            </Text>
          ) : null}
          {need.requirement.flags.length > 0 ? (
            <Text role="caption" color="warningText" testID="formulator-needs-flag">
              {t('formulator.needs.flag')}
            </Text>
          ) : null}
          <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.md, overflow: 'hidden' }}>
            {NUTRIENT_ORDER.filter((id) => need.requirement?.needs[id] !== undefined).map((id, i) => {
              const n = need.requirement!.needs[id]!;
              const unit = t(UNIT_LABEL[NUTRIENT_UNIT[id]]);
              const d = decimalsOf(NUTRIENT_UNIT[id]);
              const name = t(NUTRIENT_LABEL[id]);
              const valueText = `${format.numberSafe(n.need, { fractionDigits: d })} ${unit}`;
              const maxText = n.max !== null ? t('formulator.needs.max', { max: `${format.numberSafe(n.max, { fractionDigits: d })} ${unit}` }) : null;
              return (
                <View
                  key={id}
                  accessible
                  accessibilityLabel={`${name}: ${valueText}${maxText ? `, ${maxText}` : ''}`}
                  testID={`formulator-needs-row-${id}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: tokens.spacing.sm,
                    minHeight: tokens.touchTarget.min,
                    paddingHorizontal: tokens.spacing.sm,
                    paddingVertical: tokens.spacing.xs,
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: colors.border,
                    backgroundColor: colors.card,
                  }}
                >
                  <Text role="label" color="foreground" style={{ flex: 1, minWidth: 0, fontWeight: '700' }}>
                    {name}
                  </Text>
                  <View style={{ alignItems: 'flex-end' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                      <AnimatedNumber
                        value={n.need}
                        digits={d}
                        format={(v) => format.numberSafe(v, { fractionDigits: d })}
                        role="body"
                        color="foreground"
                        style={{ fontWeight: '700' }}
                      />
                      <Text role="caption" color="mutedForeground">
                        {unit}
                      </Text>
                    </View>
                    {maxText ? (
                      <Text role="caption" color="mutedForeground">
                        {maxText}
                      </Text>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : need.status === 'loading' ? (
        <Text role="caption" color="mutedForeground">
          {t('formulator.builder.needLoading')}
        </Text>
      ) : null}

      <AnimalPickerModal
        visible={cowOpen}
        mode="single"
        title={t('formulator.builder.target.pickCow')}
        onClose={() => setCowOpen(false)}
        onConfirm={(selected) => {
          const c = selected[0];
          if (c) setCow({ id: c.id, label: cattleTitle(c) });
          setCowOpen(false);
        }}
      />
    </ScrollView>
  );
}
