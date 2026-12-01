/**
 * MoneyTab: Tab 5 of the Animal Workspace.
 * Renders:
 * 1. Financial KPIs: Total Income, Total Cost, Net Profit (BDT color coded)
 * 2. Quick range shortcut chips (This week, This month, This year, All time)
 * 3. Date Range Picker trigger card (opens DatePickerSheet in range mode)
 * 4. Expense and Income category breakdowns with proportion bars
 * Strictly zero drop shadows (ADR-007 compliant).
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { applyDigits, farmDayKey, MONTHS_SHORT, type DigitSystem, type Locale } from '@rakhal/domain';
import { AreaLineChart } from '../../components/charts/AreaLineChart.tsx';
import { DonutChart } from '../../components/charts/DonutChart.tsx';
import { Card } from '../../components/display/Card.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { DatePickerSheet } from '../../components/picker/DatePickerSheet.tsx';
import type { DateRange } from '../../components/picker/DateRangePicker.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius } from '../../theme/tokens.ts';
import { parseLocalDayMs, type CattleDetail } from '../cattle-detail-model.ts';
import { CalendarIcon, ChevronDownIcon } from '../CattleIcons.tsx';
import type { FinanceQueryParams } from '../useCattleDetail.ts';

function formatMonthLabel(rawMonth: string, locale: Locale, digits: DigitSystem): string {
  const match = /^(\d{4})-(\d{2})$/.exec(rawMonth.trim());
  if (match) {
    const idx = Number(match[2]) - 1;
    if (idx >= 0 && idx < 12) {
      return MONTHS_SHORT[locale][idx];
    }
  }
  return applyDigits(rawMonth, digits);
}

type FinancePresetKey = 'this_week' | 'this_month' | 'this_year' | 'all_time';

function startOfWeekKey(todayKey: string): string {
  const [y, m, d] = todayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - dt.getUTCDay());
  return dt.toISOString().slice(0, 10);
}

function rangeForPreset(
  preset: Exclude<FinancePresetKey, 'all_time'>,
  todayKey: string,
): { from: string; to: string } {
  if (preset === 'this_week') {
    return { from: startOfWeekKey(todayKey), to: todayKey };
  }
  if (preset === 'this_year') {
    return { from: `${todayKey.slice(0, 4)}-01-01`, to: todayKey };
  }
  return { from: `${todayKey.slice(0, 7)}-01`, to: todayKey };
}

export interface MoneyTabProps {
  detail: CattleDetail;
  onChangeFinanceRange?: (params: FinanceQueryParams) => Promise<void> | void;
  financeLoading?: boolean;
  testID?: string;
}

export function MoneyTab({
  detail,
  onChangeFinanceRange,
  financeLoading = false,
  testID = 'tab-money',
}: MoneyTabProps) {
  const { colors, tokens } = useTheme();
  const { t, locale, digits } = useLocale();
  const format = useFormat();

  const finance = detail.finance;
  const initialRange = useMemo<DateRange>(() => {
    const today = farmDayKey(Date.now());
    const { from, to } = rangeForPreset('this_month', today);
    return { startDate: from, endDate: to };
  }, []);

  const [activePreset, setActivePreset] = useState<FinancePresetKey | null>('this_month');
  const [selectedRange, setSelectedRange] = useState<DateRange>(initialRange);
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [localLoading, setLocalLoading] = useState(false);
  const requestSeqRef = useRef(0);

  const isLoading = financeLoading || localLoading;

  const triggerRangeChange = useCallback(
    async (params: FinanceQueryParams) => {
      if (!onChangeFinanceRange) return;
      const seq = ++requestSeqRef.current;
      setLocalLoading(true);
      try {
        await onChangeFinanceRange(params);
      } finally {
        if (requestSeqRef.current === seq) {
          setLocalLoading(false);
        }
      }
    },
    [onChangeFinanceRange],
  );

  const handleSelectPreset = useCallback(
    (preset: FinancePresetKey) => {
      setActivePreset(preset);
      if (preset === 'all_time') {
        setSelectedRange({ startDate: null, endDate: null });
        void triggerRangeChange({ allTime: true });
        return;
      }
      const today = farmDayKey(Date.now());
      const { from, to } = rangeForPreset(preset, today);
      setSelectedRange({ startDate: from, endDate: to });
      void triggerRangeChange({ from, to });
    },
    [triggerRangeChange],
  );

  const handleConfirmRange = useCallback(
    (range: DateRange) => {
      setDatePickerVisible(false);
      if (!range.startDate) {
        setActivePreset('all_time');
        setSelectedRange({ startDate: null, endDate: null });
        void triggerRangeChange({ allTime: true });
        return;
      }
      const from = range.startDate;
      const to = range.endDate ?? range.startDate;
      setActivePreset(null);
      setSelectedRange({ startDate: from, endDate: to });
      void triggerRangeChange({ from, to });
    },
    [triggerRangeChange],
  );

  const presets = useMemo(
    () => [
      { key: 'this_week' as const, label: t('cattle.workspace.money.thisWeek') },
      { key: 'this_month' as const, label: t('cattle.workspace.money.thisMonth') },
      { key: 'this_year' as const, label: t('cattle.workspace.money.thisYear') },
      { key: 'all_time' as const, label: t('cattle.workspace.money.allTime') },
    ],
    [t],
  );

  const rangeLabel = useMemo(() => {
    if (activePreset === 'all_time' || !selectedRange.startDate) {
      return t('cattle.workspace.money.allTime');
    }
    const startLabel = format.dateSafe(parseLocalDayMs(selectedRange.startDate));
    const endKey = selectedRange.endDate ?? selectedRange.startDate;
    const endLabel = format.dateSafe(parseLocalDayMs(endKey));
    return `${startLabel} – ${endLabel}`;
  }, [activePreset, selectedRange.startDate, selectedRange.endDate, format, t]);

  const totalIncome = finance?.total_income ?? 0;
  const totalCost = finance?.total_cost ?? 0;
  const netProfit = finance?.net_profit ?? 0;

  const expenses = finance?.expense_breakdown ?? { feed: 0, health: 0, breeding: 0, others: 0 };
  const income = finance?.income_breakdown ?? { milk_sales: 0, calf_sales: 0 };

  const expenseTotal = (expenses.feed || 0) + (expenses.health || 0) + (expenses.breeding || 0) + (expenses.others || 0);
  const incomeTotal = (income.milk_sales || 0) + (income.calf_sales || 0);
  const sharedBarMax = Math.max(totalIncome, totalCost, incomeTotal, expenseTotal, 0);

  const hasValidRatio = totalIncome > 0 && totalCost > 0 && Number.isFinite(totalIncome / totalCost);
  const ratioValue = hasValidRatio ? totalIncome / totalCost : null;
  const ratioText = ratioValue !== null ? `${applyDigits(ratioValue.toFixed(1), digits)}x` : '—';

  const pairedIncomeSegments = useMemo(
    () => [
      {
        key: 'milk_sales',
        label: t('cattle.workspace.money.milkSales'),
        value: income.milk_sales || 0,
        color: colors.primary,
      },
      {
        key: 'calf_sales',
        label: t('cattle.workspace.money.calfSales'),
        value: income.calf_sales || 0,
        color: colors.info,
      },
    ],
    [t, income.milk_sales, income.calf_sales, colors.primary, colors.info],
  );

  const pairedExpenseSegments = useMemo(
    () => [
      { key: 'feed', label: t('cattle.workspace.money.feed'), value: expenses.feed || 0, color: colors.accentPurple },
      {
        key: 'health',
        label: t('cattle.workspace.money.health'),
        value: expenses.health || 0,
        color: colors.destructive,
      },
      {
        key: 'breeding',
        label: t('cattle.workspace.money.breeding'),
        value: expenses.breeding || 0,
        color: colors.warning,
      },
      {
        key: 'others',
        label: t('cattle.workspace.money.others'),
        value: expenses.others || 0,
        color: colors.mutedForeground,
      },
    ],
    [t, expenses.feed, expenses.health, expenses.breeding, expenses.others, colors],
  );

  const monthlyChartData = useMemo(
    () =>
      (finance?.monthly_chart ?? []).map((pt) => ({
        label: formatMonthLabel(pt.month, locale, digits),
        income: pt.income,
        cost: pt.cost,
      })),
    [finance?.monthly_chart, locale, digits],
  );

  const expenseSegments = useMemo(
    () => [
      { key: 'feed', label: t('cattle.workspace.money.feed'), value: expenses.feed || 0, color: colors.info },
      { key: 'health', label: t('cattle.workspace.money.health'), value: expenses.health || 0, color: colors.destructive },
      {
        key: 'breeding',
        label: t('cattle.workspace.money.breeding'),
        value: expenses.breeding || 0,
        color: colors.accentPurple,
      },
      { key: 'others', label: t('cattle.workspace.money.others'), value: expenses.others || 0, color: colors.warning },
    ],
    [t, expenses.feed, expenses.health, expenses.breeding, expenses.others, colors],
  );

  const incomeSegments = useMemo(
    () => [
      {
        key: 'milk_sales',
        label: t('cattle.workspace.money.milkSales'),
        value: income.milk_sales || 0,
        color: colors.primary,
      },
      {
        key: 'calf_sales',
        label: t('cattle.workspace.money.calfSales'),
        value: income.calf_sales || 0,
        color: colors.accentTeal,
      },
    ],
    [t, income.milk_sales, income.calf_sales, colors],
  );

  return (
    <View testID={testID} style={{ gap: 16, paddingHorizontal: 16, paddingVertical: 12 }}>
      {/* 1. Top Financial KPIs */}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Card style={{ flex: 1, padding: 12 }}>
          <Text role="caption" style={{ color: colors.mutedForeground, fontWeight: '600' }}>
            {t('cattle.workspace.money.totalIncome')}
          </Text>
          <Text role="h2" style={{ fontWeight: '700', color: colors.primaryText, marginTop: 4 }}>
            {format.moneySafe(totalIncome)}
          </Text>
        </Card>

        <Card style={{ flex: 1, padding: 12 }}>
          <Text role="caption" style={{ color: colors.mutedForeground, fontWeight: '600' }}>
            {t('cattle.workspace.money.totalCost')}
          </Text>
          <Text role="h2" style={{ fontWeight: '700', color: colors.destructiveText, marginTop: 4 }}>
            {format.moneySafe(totalCost)}
          </Text>
        </Card>

        <Card style={{ flex: 1, padding: 12 }}>
          <Text role="caption" style={{ color: colors.mutedForeground, fontWeight: '600' }}>
            {t('cattle.workspace.money.netProfit')}
          </Text>
          <Text
            role="h2"
            style={{
              fontWeight: '700',
              color: netProfit >= 0 ? colors.primaryText : colors.destructiveText,
              marginTop: 4,
            }}
          >
            {format.moneySafe(netProfit)}
          </Text>
        </Card>
      </View>

      {/* 1b. Cost-Recovery Ratio Badge & Scope Footnote */}
      <View style={{ gap: 6 }}>
        <View
          testID="profitability-ratio-badge"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderRadius: radius.md,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Text role="caption" weight="semibold" color="mutedForeground" style={{ flexShrink: 1 }}>
            {t('cattle.workspace.money.costRecoveryRatio')}
          </Text>
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 3,
              borderRadius: radius.full,
              borderWidth: 1,
              backgroundColor:
                ratioValue === null
                  ? colors.muted
                  : ratioValue >= 1
                    ? colors.successTint
                    : colors.warningTint,
              borderColor:
                ratioValue === null
                  ? colors.border
                  : ratioValue >= 1
                    ? colors.primaryEdge
                    : colors.warningEdge,
            }}
          >
            <Text
              role="caption"
              weight="semibold"
              style={{
                fontWeight: '700',
                color:
                  ratioValue === null
                    ? colors.mutedForeground
                    : ratioValue >= 1
                      ? colors.primaryText
                      : colors.warningText,
              }}
            >
              {ratioText}
            </Text>
          </View>
        </View>
        <Text testID="money-scope-footnote" role="caption" color="mutedForeground">
          {t('cattle.workspace.money.scopeFootnote')}
        </Text>
      </View>

      {/* 2. Quick Range Shortcut Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        testID="money-range-presets"
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{ gap: 8 }}
      >
        {presets.map((preset) => {
          const isSelected = activePreset === preset.key;
          return (
            <PressableSurface
              key={preset.key}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={preset.label}
              pressedStyle="overlay"
              testID={`money-preset-${preset.key}`}
              onPress={() => handleSelectPreset(preset.key)}
              style={{
                minHeight: 48,
                paddingHorizontal: 14,
                borderRadius: radius.full,
                backgroundColor: isSelected ? colors.primary : colors.card,
                borderWidth: 1,
                borderColor: isSelected ? colors.primary : colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                role="body"
                style={{
                  fontWeight: isSelected ? '700' : '500',
                  color: isSelected ? colors.primaryForeground : colors.foreground,
                }}
              >
                {preset.label}
              </Text>
            </PressableSurface>
          );
        })}
      </ScrollView>

      {/* 3. Date Range Picker Trigger */}
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={`${t('cattle.workspace.money.selectRange')}: ${rangeLabel}`}
        pressedStyle="overlay"
        onPress={() => setDatePickerVisible(true)}
        testID="money-date-picker-trigger"
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingHorizontal: tokens.spacing.md,
          paddingVertical: 10,
          borderRadius: radius.md,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          minHeight: 48,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <View
            style={{
              width: 32,
              height: 32,
              borderRadius: radius.sm,
              backgroundColor: colors.muted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CalendarIcon size={16} color={colors.primary} />
          </View>
          <Text role="body" style={{ fontWeight: '700', fontSize: 14, color: colors.foreground, flexShrink: 1 }}>
            {rangeLabel}
          </Text>
        </View>

        {isLoading ? (
          <ActivityIndicator size="small" color={colors.primary} testID="money-finance-loading" />
        ) : (
          <ChevronDownIcon size={18} color={colors.mutedForeground} />
        )}
      </PressableSurface>

      {/* DatePickerSheet */}
      <DatePickerSheet
        visible={datePickerVisible}
        onClose={() => setDatePickerVisible(false)}
        mode="range"
        range={selectedRange}
        onConfirmRange={handleConfirmRange}
        testID="money-date-picker-sheet"
      />

      {/* 3b. Income vs Expenses (Shared Scale) */}
      <Card testID="card-income-vs-expense">
        <View style={{ gap: 14 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              paddingBottom: 10,
            }}
          >
            <Text role="title" style={{ fontWeight: '700' }}>
              {t('cattle.workspace.money.incomeVsExpenses')}
            </Text>
          </View>

          {/* Bar 1: Income */}
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
              <Text role="caption" weight="semibold" color="mutedForeground">
                {t('cattle.workspace.money.totalIncome')}
              </Text>
              <Text role="body" weight="semibold" style={{ fontWeight: '700', color: colors.primaryText }}>
                {format.moneySafe(totalIncome)}
              </Text>
            </View>
            <View
              testID="paired-bar-income"
              style={{
                width: '100%',
                height: 14,
                borderRadius: radius.full,
                backgroundColor: colors.muted,
                borderWidth: 1,
                borderColor: colors.border,
                overflow: 'hidden',
                flexDirection: 'row',
              }}
            >
              {sharedBarMax > 0 && incomeTotal > 0
                ? pairedIncomeSegments.map((seg) =>
                    seg.value > 0 ? (
                      <View
                        key={seg.key}
                        style={{
                          width: `${(seg.value / sharedBarMax) * 100}%`,
                          height: '100%',
                          backgroundColor: seg.color,
                        }}
                      />
                    ) : null,
                  )
                : sharedBarMax > 0 && totalIncome > 0 ? (
                    <View
                      style={{
                        width: `${(totalIncome / sharedBarMax) * 100}%`,
                        height: '100%',
                        backgroundColor: colors.primary,
                      }}
                    />
                  ) : null}
            </View>
          </View>

          {/* Bar 2: Expenses */}
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
              <Text role="caption" weight="semibold" color="mutedForeground">
                {t('cattle.workspace.money.totalCost')}
              </Text>
              <Text role="body" weight="semibold" style={{ fontWeight: '700', color: colors.destructiveText }}>
                {format.moneySafe(totalCost)}
              </Text>
            </View>
            <View
              testID="paired-bar-expense"
              style={{
                width: '100%',
                height: 14,
                borderRadius: radius.full,
                backgroundColor: colors.muted,
                borderWidth: 1,
                borderColor: colors.border,
                overflow: 'hidden',
                flexDirection: 'row',
              }}
            >
              {sharedBarMax > 0 && expenseTotal > 0
                ? pairedExpenseSegments.map((seg) =>
                    seg.value > 0 ? (
                      <View
                        key={seg.key}
                        style={{
                          width: `${(seg.value / sharedBarMax) * 100}%`,
                          height: '100%',
                          backgroundColor: seg.color,
                        }}
                      />
                    ) : null,
                  )
                : sharedBarMax > 0 && totalCost > 0 ? (
                    <View
                      style={{
                        width: `${(totalCost / sharedBarMax) * 100}%`,
                        height: '100%',
                        backgroundColor: colors.mutedForeground,
                      }}
                    />
                  ) : null}
            </View>
          </View>

          {/* Wrapping Category Legend */}
          <View
            testID="paired-bar-legend"
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 10,
              paddingTop: 4,
              borderTopWidth: 1,
              borderTopColor: colors.border,
            }}
          >
            {[...pairedIncomeSegments, ...pairedExpenseSegments].map((seg) => (
              <View
                key={`legend-${seg.key}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}
              >
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: radius.full,
                    backgroundColor: seg.color,
                  }}
                />
                <Text role="caption" color="mutedForeground" style={{ flexShrink: 1 }}>
                  {`${seg.label}: ${format.moneySafe(seg.value)}`}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </Card>

      {/* 4. 6-Month Income vs Cost Trend */}
      <Card testID="card-monthly-chart">
        <View style={{ gap: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              paddingBottom: 10,
            }}
          >
            <Text role="title" style={{ fontWeight: '700' }}>
              {t('cattle.workspace.money.monthlyChart')}
            </Text>
          </View>

          <AreaLineChart
            data={monthlyChartData}
            incomeLabel={t('cattle.workspace.money.incomeLabel')}
            costLabel={t('cattle.workspace.money.costLabel')}
            netLabel={t('cattle.workspace.money.netLabel')}
            emptyText={t('cattle.workspace.money.chartEmpty')}
            formatMoney={format.moneySafe}
            incomeColor={colors.primary}
            costColor={colors.destructive}
            testID="money-monthly-chart"
          />
        </View>
      </Card>

      {/* 5. Expense Breakdown */}
      <Card testID="card-expense-breakdown">
        <View style={{ gap: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              paddingBottom: 10,
            }}
          >
            <Text role="title" style={{ fontWeight: '700' }}>
              {t('cattle.workspace.money.expenses')}
            </Text>
            <Text role="body" style={{ fontWeight: '700', color: colors.destructiveText }}>
              {format.moneySafe(expenseTotal)}
            </Text>
          </View>

          <DonutChart
            segments={expenseSegments}
            total={expenseTotal}
            totalLabel={t('cattle.workspace.money.total')}
            emptyText={t('cattle.workspace.money.noData')}
            formatMoney={format.moneySafe}
            testID="money-expense-donut"
          />
        </View>
      </Card>

      {/* 6. Income Breakdown */}
      <Card testID="card-income-breakdown">
        <View style={{ gap: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              paddingBottom: 10,
            }}
          >
            <Text role="title" style={{ fontWeight: '700' }}>
              {t('cattle.workspace.money.income')}
            </Text>
            <Text role="body" style={{ fontWeight: '700', color: colors.primaryText }}>
              {format.moneySafe(incomeTotal)}
            </Text>
          </View>

          <DonutChart
            segments={incomeSegments}
            total={incomeTotal}
            totalLabel={t('cattle.workspace.money.total')}
            emptyText={t('cattle.workspace.money.noData')}
            formatMoney={format.moneySafe}
            testID="money-income-donut"
          />
        </View>
      </Card>
    </View>
  );
}
