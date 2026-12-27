/** One Activity Log entry: time, module, title, details, who did it, and the AQR / money effect. */
import { memo } from 'react';
import { View } from 'react-native';
import {
  ChevronRightIcon,
  ClipboardCheckIcon,
  HeartPulseIcon,
  MilkIcon,
  SyringeIcon,
  UsersIcon,
  WalletIcon,
  WarehouseIcon,
} from '../cattle/CattleIcons.tsx';
import { Card } from '../components/display/Card.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { detailParts, moduleLabelKey, type ActivityEntry, type ActivityModule } from './activity-model.ts';

const ICONS: Record<ActivityModule, typeof UsersIcon> = {
  COW_MANAGEMENT: UsersIcon,
  MILK_PRODUCTION: MilkIcon,
  HEALTH_SAFETY: SyringeIcon,
  FINANCE: WalletIcon,
  BREEDING: HeartPulseIcon,
  INVENTORY: WarehouseIcon,
  GENERAL: ClipboardCheckIcon,
};

export interface ActivityCardProps {
  entry: ActivityEntry;
  /** Given only when the account may open animals. */
  onOpenAnimal?: (cattleId: string) => void;
}

/** Memoised: the list grows on scroll, and typing in the search box must not redraw every row. */
export const ActivityCard = memo(function ActivityCard({ entry, onOpenAnimal }: ActivityCardProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const Icon = ICONS[entry.module];
  const { aqrImpact, financialImpact, relatedCattleId } = entry;

  return (
    <Card testID={`activity-entry-${entry.id}`} padding="md" style={{ gap: tokens.spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs, flexWrap: 'wrap' }}>
        <Icon size={18} color={colors.primary} />
        <Text role="caption" weight="semibold" color="foreground" style={{ flex: 1 }}>
          {t(moduleLabelKey(entry.module))}
        </Text>
        <Text role="caption" color="mutedForeground">
          {format.timeSafe(entry.at)}
        </Text>
      </View>

      <Text role="label" color="foreground">
        {entry.eventTitle}
      </Text>
      <Text role="body" color="mutedForeground">
        {detailParts(entry.actionDetails).map((part, i) =>
          part.token ? (
            <Text key={i} role="body" weight="semibold" color="foreground">
              {part.text}
            </Text>
          ) : (
            part.text
          ),
        )}
      </Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.sm }}>
        <Text role="caption" color="mutedForeground" style={{ flexGrow: 1, flexShrink: 1 }}>
          {t('activity.actor', { name: entry.actorName ?? t('activity.system') })}
        </Text>
        {aqrImpact !== null ? (
          <Text role="caption" weight="semibold" color={aqrImpact >= 0 ? 'foreground' : 'destructiveText'}>
            {t('activity.aqr', {
              value: `${aqrImpact >= 0 ? '+' : '−'}${format.numberSafe(Math.abs(aqrImpact), { fractionDigits: Number.isInteger(aqrImpact) ? 0 : 1 })}`,
            })}
          </Text>
        ) : null}
        {/* Signed, not "in/out": a transfer logs a positive amount though no money entered the farm. Zero says nothing. */}
        {financialImpact ? (
          <Text role="label" color={financialImpact > 0 ? 'foreground' : 'destructiveText'}>
            {t('activity.amount', {
              amount: `${financialImpact > 0 ? '+' : '−'}${format.moneySafe(Math.abs(financialImpact))}`,
            })}
          </Text>
        ) : null}
      </View>

      {relatedCattleId && onOpenAnimal ? (
        <PressableSurface
          accessibilityRole="link"
          accessibilityLabel={`${t('activity.viewAnimal')}, ${entry.eventTitle}`}
          pressedStyle="overlay"
          onPress={() => onOpenAnimal(relatedCattleId)}
          testID={`activity-animal-${entry.id}`}
          style={{ minHeight: tokens.touchTarget.min, flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}
        >
          <Text role="label" color="primary" style={{ flex: 1 }}>
            {t('activity.viewAnimal')}
          </Text>
          <ChevronRightIcon size={16} color={colors.primary} />
        </PressableSurface>
      ) : null}
    </Card>
  );
});
