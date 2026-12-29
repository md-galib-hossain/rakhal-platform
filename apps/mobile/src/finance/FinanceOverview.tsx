/**
 * Finance Overview, read top down: where the money stands now (balance, then to collect / to pay), the period choice,
 * income against expense and the profit or loss it leaves, cash flow under it, and the latest transactions.
 * A comparison shows only when the server has an earlier figure. A loss is said in words and with a minus sign.
 */
import { router } from 'expo-router';
import { View, useWindowDimensions } from 'react-native';
import { CalendarIcon, ChevronDownIcon } from '../cattle/CattleIcons.tsx';
import { GroupRow } from '../components/display/GroupList.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { AnimatedBar } from '../components/motion/AnimatedBar.tsx';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { PurchasingKpiRow, type KpiTile } from '../purchasing/PurchasingKpiRow.tsx';
import { cashKey, changeOf, typeKey, type Metric, type TransactionRow } from './finance-model.ts';
import { useMoney } from './useMoney.ts';
import type { useFinanceSummary, useRecentTransactions } from './useFinance.ts';

/** Opens the list that holds what is owed, already filtered. The stamp makes every tap apply the filter again. */
export function openDues(side: 'receivable' | 'payable') {
  router.push({ pathname: side === 'receivable' ? '/sales' : '/purchasing', params: { dues: String(Date.now()) } });
}

export function TransactionCard({ row, first, last, onOpen }: { row: TransactionRow; first: boolean; last: boolean; onOpen: (row: TransactionRow) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const money = useMoney();
  const type = t(typeKey(row.type));
  const who = [row.party, row.reference].filter(Boolean).join(' · ') || row.accounts.join(', ');
  const amount = money(row.amount);
  const direction = t(cashKey(row.cash));
  const reversed = row.reversed ? t('finance.reversed') : null;
  return (
    <GroupRow
      label={[type, who, format.dateSafe(new Date(row.at)), amount, direction, reversed].filter(Boolean).join(', ')}
      first={first}
      last={last}
      onPress={() => onOpen(row)}
      testID={`finance-txn-${row.id}`}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8 }}>
          <Text role="label" weight="semibold" color="foreground" style={{ flexGrow: 1, flexShrink: 1 }}>
            {type}
          </Text>
          <Text role="label" color="foreground" style={{ fontWeight: '800' }}>
            {amount}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8, rowGap: 2 }}>
          <Text role="caption" color="mutedForeground" style={{ flexGrow: 1, flexShrink: 1 }}>
            {who}
          </Text>
          <Text role="caption" color={row.cash > 0.004 ? 'primaryText' : row.cash < -0.004 ? 'destructiveText' : 'mutedForeground'} style={{ flexGrow: 1, flexShrink: 1, textAlign: 'right' }}>
            {direction}
          </Text>
        </View>
        {reversed ? <StatusBadge tone="neutral" label={reversed} singleLine /> : null}
      </View>
    </GroupRow>
  );
}

/** The period the figures cover, always readable, and the way to change it. */
export function PeriodButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={`${t('purchasing.filter.period')}, ${label}`}
      pressedStyle="overlay"
      onPress={onPress}
      testID="finance-period-button"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.spacing.xs,
        minHeight: tokens.touchTarget.min,
        paddingHorizontal: tokens.spacing.sm,
        paddingVertical: 6,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      <CalendarIcon size={16} color={colors.mutedForeground} />
      <Text role="label" color="foreground" style={{ flex: 1, fontWeight: '600' }} testID="finance-period-label">
        {label}
      </Text>
      <ChevronDownIcon size={16} color={colors.foreground} />
    </PressableSurface>
  );
}

type Change = ReturnType<typeof changeOf>;

function useChange() {
  const { t } = useLocale();
  const format = useFormat();
  return (value: Metric | null, isCost: boolean) => {
    const change: Change = value ? changeOf(value.changePct, isCost) : null;
    if (!change) return null;
    const color = change.tone === 'good' ? ('primaryText' as const) : change.tone === 'bad' ? ('destructiveText' as const) : ('mutedForeground' as const);
    return { text: t(change.key, { pct: format.numberSafe(change.pct) }), color };
  };
}

/** One side of income against expense: name and figure, a bar against the bigger side, the change when there is one. */
function FlowLine({ label, value, isCost, max, testID }: { label: string; value: Metric | null; isCost: boolean; max: number; testID: string }) {
  const { colors, tokens } = useTheme();
  const money = useMoney();
  const change = useChange()(value, isCost);
  const shown = value ? money(value.current) : '–';
  const fraction = value && max > 0 ? Math.max(0, value.current) / max : 0;
  return (
    <View accessible accessibilityLabel={[label, shown, change?.text].filter(Boolean).join(', ')} style={{ gap: 4 }} testID={testID}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: tokens.spacing.sm }}>
        <Text role="label" color="mutedForeground" style={{ flexGrow: 1 }}>
          {label}
        </Text>
        <Text role="label" color="foreground" style={{ fontWeight: '800' }}>
          {shown}
        </Text>
      </View>
      <AnimatedBar fraction={fraction} fillColor={isCost ? colors.mutedForeground : colors.primary} trackStyle={{ height: 6, borderRadius: tokens.radius.full, backgroundColor: colors.muted }} />
      {change ? (
        <Text role="caption" color={change.color}>
          {change.text}
        </Text>
      ) : null}
    </View>
  );
}

/** A figure with its name above (or beside, for the secondary one) that counts to its value. */
function Figure({ label, value, size, color, change, testID }: { label: string; value: number | null; size: number; color: 'foreground' | 'destructiveText' | 'primaryText'; change: ReturnType<ReturnType<typeof useChange>>; testID: string }) {
  const money = useMoney();
  const shown = value === null ? '–' : money(value);
  const style = { fontWeight: '800' as const, fontSize: size, lineHeight: Math.round(size * 1.35) };
  return (
    <View accessible accessibilityLabel={[label, shown, change?.text].filter(Boolean).join(', ')} testID={testID}>
      <Text role="caption" color="mutedForeground" style={{ fontWeight: '600' }}>
        {label}
      </Text>
      {value === null ? (
        <Text role="title" color={color} style={style} testID={`${testID}-value`}>
          {shown}
        </Text>
      ) : (
        <AnimatedNumber role="title" color={color} style={style} value={value} digits={2} format={money} fromZero testID={`${testID}-value`} />
      )}
      {change ? (
        <Text role="caption" color={change.color}>
          {change.text}
        </Text>
      ) : null}
    </View>
  );
}

export function Overview({
  summary,
  recent,
  periodLabel,
  canSales,
  canPurchasing,
  onPeriodPress,
  onRetry,
  onSeeAll,
  onOpen,
}: {
  summary: ReturnType<typeof useFinanceSummary>;
  recent: ReturnType<typeof useRecentTransactions>;
  periodLabel: string;
  canSales: boolean;
  canPurchasing: boolean;
  onPeriodPress: () => void;
  onRetry: () => void;
  onSeeAll: () => void;
  onOpen: (row: TransactionRow) => void;
}) {
  const { fontScale } = useWindowDimensions();
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const money = useMoney();
  const changeText = useChange();
  if (!summary.data && summary.failed) return <ErrorState kind="network" onRetry={onRetry} testID="finance-overview-error" />;

  // Balance and dues are "now". Period figures of another period never sit under this period's label.
  const position = summary.data;
  const stale = summary.failed && !summary.current;
  const data = stale ? null : summary.data;
  const due = (side: 'receivable' | 'payable', value: number | null, allowed: boolean): KpiTile => ({
    key: side,
    label: t(side === 'receivable' ? 'finance.kpi.receivable' : 'finance.kpi.payable'),
    value,
    format: money,
    tone: side === 'payable' ? 'owed' : 'default',
    onPress: allowed && value !== null && value > 0 ? () => openDues(side) : undefined,
    actionLabel: t('finance.dues.open'),
  });
  const max = data ? Math.max(data.revenue.current, data.expenses.current) : 0;
  const net = data ? data.netProfit.current : null;
  const loss = net !== null && net < 0;
  const rows = recent.data ?? [];
  return (
    <View style={{ gap: tokens.spacing.sm, paddingBottom: tokens.spacing.md }} testID="finance-overview">
      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md }} testID="finance-position-block">
        <Figure
          label={t('finance.kpi.balance')}
          value={position ? position.balance : null}
          size={32}
          color={position && position.balance < 0 ? 'destructiveText' : 'foreground'}
          change={null}
          testID="finance-position-balance"
        />
        <PurchasingKpiRow
          testID="finance-position"
          tiles={[due('receivable', position ? position.receivable : null, canSales), due('payable', position ? position.payable : null, canPurchasing)]}
        />
      </View>

      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md }}>
        <PeriodButton label={periodLabel} onPress={onPeriodPress} />
        {stale ? (
          <ErrorState kind="network" onRetry={onRetry} testID="finance-overview-error" />
        ) : (
          <View style={{ gap: tokens.spacing.sm, padding: tokens.spacing.sm, borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }} testID="finance-period">
            <FlowLine label={t('finance.kpi.revenue')} value={data?.revenue ?? null} isCost={false} max={max} testID="finance-period-revenue" />
            <FlowLine label={t('finance.kpi.expenses')} value={data?.expenses ?? null} isCost max={max} testID="finance-period-expenses" />
            <View style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: tokens.spacing.sm }}>
              <Figure
                label={t(loss ? 'finance.kpi.netLoss' : 'finance.kpi.netProfit')}
                value={net}
                size={24}
                color={loss ? 'destructiveText' : net ? 'primaryText' : 'foreground'}
                change={changeText(data?.netProfit ?? null, false)}
                testID="finance-period-profit"
              />
            </View>
          </View>
        )}
        {stale ? null : (
          <Figure
            label={t('finance.kpi.netCashFlow')}
            value={data ? data.netCashFlow.current : null}
            size={16}
            color={data && data.netCashFlow.current < 0 ? 'destructiveText' : 'foreground'}
            change={changeText(data?.netCashFlow ?? null, false)}
            testID="finance-period-cash"
          />
        )}
      </View>

      <View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: tokens.spacing.md, columnGap: tokens.spacing.sm }}>
          <Text role="label" color="foreground" style={{ fontWeight: '700', flexGrow: 1 }} accessibilityRole="header">
            {t('finance.recent.title')}
          </Text>
          {/* A text link flush with the right edge. The min width gives Android a definite box, so a Bangla label keeps its last word. */}
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('finance.recent.all')}
            pressedStyle="overlay"
            onPress={onSeeAll}
            testID="finance-see-all"
            style={{ minHeight: tokens.touchTarget.min, minWidth: 96 * fontScale, justifyContent: 'center', marginLeft: 'auto' }}
          >
            <Text role="label" color="primaryText" numberOfLines={1} style={{ alignSelf: 'stretch', textAlign: 'right', fontWeight: '700' }}>
              {t('finance.recent.all')}
            </Text>
          </PressableSurface>
        </View>
        {recent.status === 'loading' ? (
          <View style={{ paddingHorizontal: tokens.spacing.md }}>
            <SkeletonList rows={3} />
          </View>
        ) : recent.status === 'error' ? (
          // One network message per screen: the period block above already has one when its load failed.
          stale ? null : <ErrorState kind="network" onRetry={onRetry} testID="finance-recent-error" />
        ) : rows.length === 0 ? (
          <Text role="caption" color="mutedForeground" style={{ paddingHorizontal: tokens.spacing.md }} testID="finance-recent-empty">
            {t('finance.transactions.emptyMessage')}
          </Text>
        ) : (
          rows.map((row, i) => <TransactionCard key={row.id} row={row} first={i === 0} last={i === rows.length - 1} onOpen={onOpen} />)
        )}
      </View>
    </View>
  );
}
