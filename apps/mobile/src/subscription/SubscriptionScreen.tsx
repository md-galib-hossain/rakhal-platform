/**
 * Subscription (T-20261227-galib-01), reached from More. Swipeable plan cards with the neighbours peeking, then where
 * the farm stands (status, expiry, usage, a scheduled change) and its recent payments. Data and rules follow the API;
 * the layout does not follow the web page.
 */
import { useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Heading, Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { spacing } from '../theme/tokens.ts';
import { CheckoutSheet, type Choice } from './CheckoutSheet.tsx';
import { PaymentsList } from './PaymentsList.tsx';
import { PlanCard, type CardTone } from './PlanCard.tsx';
import { StandingCard } from './StandingCard.tsx';
import { isFree, isUsable, planAction, startIndex, type Period, type Plan } from './subscription-model.ts';
import { useBilling } from './useBilling.ts';

/** Card width as a share of the screen, so the next card shows at the edge. */
const CARD_SHARE = 0.82;
const MAX_CARD_WIDTH = 420;

export function SubscriptionScreen() {
  return (
    <PermissionGate permission="subscription.read">
      <Subscriptions />
    </PermissionGate>
  );
}

function Subscriptions() {
  const { client, permissions } = useAuth();
  const { t } = useLocale();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const format = useFormat();
  const toast = useToast();
  const billing = useBilling(true);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [opened, setOpened] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const carousel = useRef<ScrollViewInstance>(null);
  const positioned = useRef(false);

  const { plans, subscription, invoices } = billing;
  const canManage = can(permissions, 'subscription.manage');

  if (plans.status === 'error' || subscription.status === 'error') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.card }}>
        <ErrorState onRetry={billing.refresh} testID="billing-error" />
      </View>
    );
  }
  if (!plans.data || !subscription.data) {
    return (
      <View
        testID="billing-loading"
        accessibilityLabel={t('a11y.loading')}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card }}
      >
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const list = plans.data;
  const sub = subscription.data;
  const cardWidth = Math.min(MAX_CARD_WIDTH, Math.round(width * CARD_SHARE));
  const side = Math.max(spacing.lg, Math.round((width - cardWidth) / 2));
  const step = cardWidth + spacing.md;
  const firstPaid = list.findIndex((p) => !isFree(p));
  const toneFor = (plan: Plan, index: number): CardTone => (isFree(plan) ? 'plain' : index === firstPaid ? 'brand' : 'deep');
  const date = (iso: string) => format.dateSafe(new Date(iso));

  function note(plan: Plan): string | undefined {
    const action = planAction(plan, sub, list);
    if (action === 'schedule') return t('billing.note.schedule');
    if (action === 'renew') return t('billing.note.renew');
    if (sub.status === 'TRIALING' && plan.id === sub.planId && sub.expiresAt) return t('billing.note.trial', { date: date(sub.expiresAt) });
    return undefined;
  }

  function choose(plan: Plan, period: Period) {
    const action = planAction(plan, sub, list);
    if (action === 'none') return;
    const current = list.find((p) => p.id === sub.planId);
    setChoice({ plan, period, action, replacesPlan: isUsable(sub.status) && !!current && current.id !== plan.id && !isFree(current) });
    setOpened((n) => n + 1);
    setSheetOpen(true);
  }

  async function keepPlan() {
    setCancelling(true);
    try {
      await client.post('/billing/downgrade/cancel', {});
      toast.show({ message: t('billing.changeCancelled'), tone: 'success', bottomOffset: 90 });
      billing.reload();
    } catch {
      toast.show({ message: t('billing.error.network'), tone: 'error', bottomOffset: 90 });
    } finally {
      setCancelling(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }}>
      <ScrollView
        testID="screen-subscription"
        contentContainerStyle={{ paddingTop: spacing.md, paddingBottom: spacing.xxl, gap: spacing.lg }}
        refreshControl={<RefreshControl refreshing={plans.refreshing || subscription.refreshing} onRefresh={billing.refresh} />}
      >
        <Heading role="h2" style={{ textAlign: 'center', paddingHorizontal: spacing.lg }}>
          {t('billing.choosePlan')}
        </Heading>

        <ScrollView
          ref={carousel}
          testID="plan-carousel"
          horizontal
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={step}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: side, gap: spacing.md }}
          onContentSizeChange={() => {
            if (positioned.current) return;
            positioned.current = true;
            carousel.current?.scrollTo({ x: startIndex(list, sub) * step, animated: false });
          }}
        >
          {list.map((plan, index) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              tone={toneFor(plan, index)}
              width={cardWidth}
              current={isUsable(sub.status) && plan.id === sub.planId}
              action={planAction(plan, sub, list)}
              note={note(plan)}
              canManage={canManage}
              onChoose={(period) => choose(plan, period)}
            />
          ))}
        </ScrollView>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.lg }}>
          {!canManage ? <Text color="mutedForeground">{t('billing.ownerOnly')}</Text> : null}
          <StandingCard sub={sub} canManage={canManage} cancelling={cancelling} onKeepPlan={() => void keepPlan()} />

          <PaymentsList invoices={invoices.data ?? undefined} failed={invoices.status === 'error'} plans={list} onRetry={billing.reload} />
        </View>
      </ScrollView>

      {choice ? (
        <CheckoutSheet
          key={opened}
          choice={choice}
          visible={sheetOpen}
          onClose={() => {
            setSheetOpen(false);
            billing.reload();
          }}
          onChanged={billing.reload}
        />
      ) : null}
    </View>
  );
}
