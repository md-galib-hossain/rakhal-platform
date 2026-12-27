/** Where the farm stands: plan, status, time left, usage against the plan's limits and any scheduled change. */
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { Heading, Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing } from '../theme/tokens.ts';
import { SubscriptionIcon } from './SubscriptionIcon.tsx';
import { daysLeft, isUsable, statusKey, type Subscription } from './subscription-model.ts';

/** From this share of a limit the bar turns to the warning colour; the numbers beside it say the same. */
const NEAR_LIMIT = 0.9;

interface Props {
  sub: Subscription;
  canManage: boolean;
  cancelling: boolean;
  onKeepPlan: () => void;
}

export function StandingCard({ sub, canManage, cancelling, onKeepPlan }: Props) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const usable = isUsable(sub.status);
  const tone = sub.status === 'ACTIVE' ? 'success' : sub.status === 'TRIALING' ? 'info' : 'warning';
  const days = usable && sub.expiresAt ? daysLeft(sub.expiresAt, new Date()) : null;

  return (
    <Card testID="billing-standing" padding="lg" style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View
          style={{ width: 48, height: 48, borderRadius: radius.lg, backgroundColor: colors.successTint, alignItems: 'center', justifyContent: 'center' }}
        >
          <SubscriptionIcon size={26} color={colors.primaryText} />
        </View>
        <View style={{ flex: 1 }}>
          <Text role="caption" color="mutedForeground">
            {t('billing.currentPlan')}
          </Text>
          <Heading role="h2">{usable && sub.planName ? sub.planName : t('billing.noPlan')}</Heading>
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
        <StatusBadge label={t(statusKey(sub.status))} tone={tone} singleLine testID="billing-status" />
        {days !== null ? <Text role="label">{t('billing.daysLeft', { count: format.number(days) })}</Text> : null}
      </View>
      {sub.expiresAt ? (
        <Text color="mutedForeground">
          {t(usable ? 'billing.validUntil' : 'billing.endedOn', { date: format.dateSafe(new Date(sub.expiresAt)) })}
        </Text>
      ) : null}

      <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, gap: spacing.md }}>
        {usable ? (
          <>
            <Usage label={t('billing.cattle')} used={sub.usageCattle} max={sub.maxCattle} />
            <Usage label={t('billing.members')} used={sub.usageMembers} max={sub.maxMembers} />
          </>
        ) : (
          <Text color="warningText">{t('billing.expiredNote')}</Text>
        )}
      </View>

      {sub.pendingPlanName && sub.pendingAt ? (
        <View testID="billing-pending-change" style={{ gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.warningTint }}>
          <Text>{t('billing.pendingChange', { plan: sub.pendingPlanName, date: format.dateSafe(new Date(sub.pendingAt)) })}</Text>
          {canManage ? (
            <Button label={t('billing.keepPlan')} variant="secondary" size="md" loading={cancelling} onPress={onKeepPlan} testID="billing-keep-plan" />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

function Usage({ label, used, max }: { label: string; used: number; max: number | null }) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const value =
    max === null
      ? t('billing.unlimited', { used: format.number(used) })
      : t('billing.ofLimit', { used: format.number(used), max: format.number(max) });
  const share = max === null || max <= 0 ? null : Math.min(1, used / max);

  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={{ gap: spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text color="mutedForeground">{label}</Text>
        {/* A definite width: a content-sized Bangla value was painted wrapped with its second line cut off. */}
        <Text role="label" style={{ flex: 1, textAlign: 'right' }}>
          {value}
        </Text>
      </View>
      {share !== null ? (
        <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.secondary, overflow: 'hidden' }}>
          <View style={{ width: `${share * 100}%`, height: 8, backgroundColor: share >= NEAR_LIMIT ? colors.warning : colors.primary }} />
        </View>
      ) : null}
    </View>
  );
}
