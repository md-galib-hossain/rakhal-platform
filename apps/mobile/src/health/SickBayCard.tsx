/**
 * One open case (T4): the web sick-bay card's facts in the mobile card anatomy (hairline card, no shadow). The whole
 * card opens the case; it is one screen-reader stop with every fact in the label.
 */
import { View } from 'react-native';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  CONDITION_KEYS,
  PRIORITY_KEYS,
  PRIORITY_TONES,
  STATUS_KEYS,
  STATUS_TONES_BY_CASE,
  cowName,
  dayOfIllness,
  nextStepWhen,
  type SickCase,
} from './health-model.ts';

export function SickBayCard({ item, onOpen }: { item: SickCase; onOpen: (id: string) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const now = Date.now();

  const title = item.condition ? t(CONDITION_KEYS[item.condition]) : (item.note ?? '—');
  const where = [item.cow.name ? item.cow.tagNumber : null, item.shedName].filter(Boolean).join(' · ');
  const day = t('health.card.day', { day: format.numberSafe(dayOfIllness(item.startDate, now)) });
  const priority = t(PRIORITY_KEYS[item.priority]);
  const status = t(STATUS_KEYS[item.status]);
  const next = item.nextTask ? nextStepWhen(item.nextTask.dueDateTime, now) : null;
  const nextText = next && item.nextTask ? `${t(next.key, { days: format.numberSafe(next.days) })}: ${item.nextTask.title}` : null;
  const plan = item.planName
    ? `${item.planName} · ${t('health.card.steps', { done: format.numberSafe(item.currentStep), total: format.numberSafe(item.totalSteps) })}`
    : null;
  const held =
    item.withdrawalDaysLeft !== null
      ? t('health.card.withheldDays', { days: format.numberSafe(item.withdrawalDaysLeft) })
      : item.withholding
        ? t('health.card.withheld')
        : null;

  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={[cowName(item.cow), where, title, priority, status, day, held, plan, nextText].filter(Boolean).join(', ')}
      pressedStyle="overlay"
      onPress={() => onOpen(item.id)}
      testID={`health-case-${item.id}`}
      style={{
        gap: tokens.spacing.sm,
        padding: tokens.spacing.md,
        borderRadius: tokens.radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm, alignItems: 'flex-start' }}>
        <View style={{ flexGrow: 1, flexShrink: 1, gap: 2 }}>
          <Text role="title" weight="semibold">
            {cowName(item.cow)}
          </Text>
          {where ? (
            <Text role="caption" color="mutedForeground">
              {where}
            </Text>
          ) : null}
        </View>
        <StatusBadge tone={PRIORITY_TONES[item.priority]} label={priority} singleLine />
      </View>

      <View style={{ gap: 2 }}>
        <Text role="body" weight="semibold">
          {title}
        </Text>
        {item.condition && item.note ? (
          <Text role="caption" color="mutedForeground">
            {item.note}
          </Text>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm, alignItems: 'center' }}>
        <StatusBadge tone={STATUS_TONES_BY_CASE[item.status]} label={status} singleLine />
        {held ? <StatusBadge tone="warning" label={held} singleLine /> : null}
        <Text role="caption" color="mutedForeground">
          {day}
        </Text>
      </View>

      {plan ? (
        <Text role="caption" color="mutedForeground">
          {plan}
        </Text>
      ) : null}
      {nextText ? (
        <Text role="caption" color={next?.overdue ? 'destructiveText' : 'foreground'}>
          {nextText}
        </Text>
      ) : null}
    </PressableSurface>
  );
}
