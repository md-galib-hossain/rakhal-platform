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
  // Only the urgent ones: a badge on every card says nothing.
  const priority = item.priority === 'HIGH' || item.priority === 'CRITICAL' ? t(PRIORITY_KEYS[item.priority]) : null;
  const status = t(STATUS_KEYS[item.status]);
  const next = item.nextTask ? nextStepWhen(item.nextTask.dueDateTime, now) : null;
  const nextText = next && item.nextTask ? `${t(next.key, { days: format.numberSafe(next.days) })}: ${item.nextTask.title}` : null;
  const held =
    item.withdrawalDaysLeft !== null
      ? t('health.card.withheldDays', { days: format.numberSafe(item.withdrawalDaysLeft) })
      : item.withholding
        ? t('health.card.withheld')
        : null;

  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={[cowName(item.cow), where, title, priority, status, held, nextText].filter(Boolean).join(', ')}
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
        {priority ? <StatusBadge tone={PRIORITY_TONES[item.priority]} label={priority} singleLine /> : null}
      </View>

      <Text role="body" weight="semibold">
        {title}
      </Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm, alignItems: 'center' }}>
        <StatusBadge tone={STATUS_TONES_BY_CASE[item.status]} label={status} singleLine />
        {held ? <StatusBadge tone="warning" label={held} singleLine /> : null}
      </View>

      {nextText ? (
        <Text role="caption" color={next?.overdue ? 'destructiveText' : 'foreground'}>
          {nextText}
        </Text>
      ) : null}
    </PressableSurface>
  );
}
