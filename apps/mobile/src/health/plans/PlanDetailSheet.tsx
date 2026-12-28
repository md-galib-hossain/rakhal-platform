/** One plan: its figures and day-wise steps, with Apply, Edit and Delete. */
import { View } from 'react-native';

import { Button } from '../../components/actions/Button.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { InfoLine, PurchasingSheetFrame } from '../../purchasing/PurchasingSheetFrame.tsx';
import { CONDITION_KEYS, type HealthCondition } from '../health-model.ts';
import { CATEGORY_KEYS, type HealthPlan } from './plans-model.ts';

export interface PlanDetailSheetProps {
  plan: HealthPlan;
  onClose: () => void;
  /** Omitted when the account lacks the permission. */
  onApply?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

export function PlanDetailSheet({ plan, onClose, onApply, onEdit, onDelete }: PlanDetailSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const condition = plan.condition ? CONDITION_KEYS[plan.condition as HealthCondition] : undefined;
  return (
    <PurchasingSheetFrame
      visible
      title={plan.name}
      subtitle={t(CATEGORY_KEYS[plan.category])}
      onClose={onClose}
      noCancel
      actions={onApply ? [{ label: t('healthPlans.apply.title'), onPress: onApply, testID: 'plan-apply' }] : []}
      testID="plan-detail"
    >
      {plan.deleted ? (
        <Text role="label" color="destructiveText" testID="plan-deleted">
          {t('healthPlans.deletedHint')}
        </Text>
      ) : null}
      {plan.description ? <Text role="body">{plan.description}</Text> : null}
      <View style={{ gap: tokens.spacing.sm }}>
        {plan.cycleLengthDays === null ? null : (
          <InfoLine label={t('healthPlans.form.days')} value={format.numberSafe(plan.cycleLengthDays)} />
        )}
        {condition ? <InfoLine label={t('health.field.condition')} value={t(condition)} /> : null}
        <InfoLine label={t('healthPlans.detail.appliedTo')} value={format.numberSafe(plan.appliedTo)} />
        <InfoLine label={t('healthPlans.detail.inProgress')} value={format.numberSafe(plan.inProgress)} />
        {plan.rate === null ? null : (
          <InfoLine
            label={t(plan.kind === 'TREATMENT' ? 'healthPlans.detail.recovery' : 'healthPlans.detail.coverage')}
            value={`${format.numberSafe(plan.rate)}%`}
          />
        )}
      </View>
      <Text role="title" weight="semibold" accessibilityRole="header">
        {t('healthPlans.detail.steps')}
      </Text>
      {plan.steps.map((step, index) => {
        const dose = step.doseAmount === null ? '' : `${format.numberSafe(step.doseAmount, { fractionDigits: 3 })} ${step.doseUnit ?? ''}`.trim();
        return (
          <View
            key={index}
            accessible
            testID={`plan-step-${index}`}
            style={{ padding: tokens.spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.md }}
          >
            <Text role="label" weight="semibold">
              {`${t('healthPlans.detail.day', { day: format.numberSafe(step.dayNumber) })} · ${step.medicineName ?? step.title}`}
            </Text>
            {dose || step.timeOfDay ? (
              <Text role="caption" color="mutedForeground">
                {[dose, step.timeOfDay ?? ''].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>
        );
      })}
      {onEdit ? <Button label={t('healthPlans.form.editTitle')} variant="secondary" size="md" onPress={onEdit} testID="plan-edit" /> : null}
      {onDelete ? <Button label={t('healthPlans.delete')} variant="secondary" size="md" onPress={onDelete} testID="plan-delete" /> : null}
    </PurchasingSheetFrame>
  );
}
