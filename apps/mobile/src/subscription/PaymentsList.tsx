/** The farm's latest invoices as one list. A plan given without a charge has no invoice, so the empty state says so. */
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { spacing } from '../theme/tokens.ts';
import { invoiceStatus, type Invoice, type Plan } from './subscription-model.ts';
import { SkeletonList } from '../components/display/Skeleton.tsx';

interface Props {
  /** `undefined` while loading. */
  invoices: readonly Invoice[] | undefined;
  failed: boolean;
  plans: readonly Plan[];
  onRetry: () => void;
}

export function PaymentsList({ invoices, failed, plans, onRetry }: Props) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();

  return (
    <View style={{ gap: spacing.sm }}>
      <Text role="title" accessibilityRole="header">
        {t('billing.payments')}
      </Text>
      {failed ? (
        <Button label={t('common.retry')} variant="secondary" size="md" onPress={onRetry} testID="invoices-retry" />
      ) : !invoices ? (
        <SkeletonList rows={2} />
      ) : invoices.length === 0 ? (
        <Card padding="lg" testID="invoices-empty" style={{ gap: spacing.xs, alignItems: 'center' }}>
          <Text role="label">{t('billing.noPayments')}</Text>
          <Text role="caption" color="mutedForeground" style={{ textAlign: 'center' }}>
            {t('billing.noPaymentsHint')}
          </Text>
        </Card>
      ) : (
        <Card padding="none">
          {invoices.map((invoice, index) => {
            const status = invoiceStatus(invoice.status);
            const detail = [
              invoice.createdAt ? format.dateSafe(new Date(invoice.createdAt)) : null,
              t(invoice.period === 'YEARLY' ? 'billing.yearlyPlan' : 'billing.monthlyPlan'),
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <View
                key={invoice.id}
                testID={`invoice-${invoice.id}`}
                style={{ padding: spacing.md, gap: spacing.xs, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: colors.border }}
              >
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm }}>
                  <Text role="label">{plans.find((p) => p.id === invoice.planId)?.name ?? t('billing.plan')}</Text>
                  <Text role="title">{format.money(invoice.total)}</Text>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
                  <Text role="caption" color="mutedForeground">
                    {detail}
                  </Text>
                  <StatusBadge label={t(status.key)} tone={status.tone} singleLine />
                </View>
                {invoice.number ? (
                  <Text role="caption" color="mutedForeground">
                    {invoice.number}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </Card>
      )}
    </View>
  );
}
