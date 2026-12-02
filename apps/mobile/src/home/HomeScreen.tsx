/**
 * Rakhal-themed Mobile Home screen:
 * - Section 0: Farm greeting / title + SyncStatusPill
 * - Section 1: Number of Animals (Total Active hero card + Disposed summary + 2-col Category grid)
 * - Section 2: Livestock State (2-col Semantic-tint grid for 9 herd states)
 * - Section 3: Today's Farm Pulse (Quick Actions, Today's Milk & Tasks pulse, Financial Snapshot)
 *
 * ADR-007 compliant: zero drop shadows; surfaces use 1px borders + card/tint fills.
 * Touch targets >= 48dp, EN + BN parity, light & dark theme, 200% font scale safe.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { CattleIcon, FeedIcon, HealthIcon, MilkIcon, MoreIcon, TasksIcon } from '../assets/icons/index.ts';
import { useAuth } from '../auth/AuthProvider.tsx';
import { DropletsIcon, HeartPulseIcon, ScaleIcon, UsersIcon } from '../cattle/CattleIcons.tsx';
import { Card } from '../components/display/Card.tsx';
import { Skeleton } from '../components/display/Skeleton.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { SyncStatusPill } from '../offline/SyncStatusPill.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import type { AnyColorName } from '../theme/tokens.ts';
import {
  computeHomeHerdCounts,
  computeTodayMilkPulse,
  computeTodayTasksPulse,
  parseFinancialSnapshot,
  parseHerdStatusSnapshot,
  type FinancialSnapshot,
  type HerdStatusSnapshot,
} from './home-model.ts';

function chunkPairs<T>(items: readonly T[]): Array<[T, T | null]> {
  const rows: Array<[T, T | null]> = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push([items[i]!, items[i + 1] ?? null]);
  }
  return rows;
}

interface CategoryTileSpec {
  key: 'COW' | 'HEIFER' | 'BULL' | 'CALF' | 'STEER';
  labelKey: MessageKey;
  count: number;
  icon: (color: string) => ReactNode;
}

interface StateTileSpec {
  id: string;
  filterKey?: 'SICK' | 'FRESH' | 'MILKING' | 'PREGNANT' | 'INSEMINATED' | 'OPEN' | 'DRY';
  labelKey: MessageKey;
  count: number;
  tint: AnyColorName;
  bar: AnyColorName;
  labelColor: AnyColorName;
}

export function HomeScreen() {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { user, farmId, farmName, permissions, client } = useAuth();
  const sync = useSync();

  const [cattleRows, setCattleRows] = useState<Record<string, unknown>[]>([]);
  const [milkLogRows, setMilkLogRows] = useState<Record<string, unknown>[]>([]);
  const [taskRows, setTaskRows] = useState<Record<string, unknown>[]>([]);
  const [cachedHerdStatus, setCachedHerdStatus] = useState<HerdStatusSnapshot | null>(null);
  const [liveHerdStatus, setLiveHerdStatus] = useState<HerdStatusSnapshot | null>(null);
  const [financialSnapshot, setFinancialSnapshot] = useState<FinancialSnapshot | null>(null);
  const [financeLoading, setFinanceLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const {
    ready: syncReady,
    snapshot: syncSnapshot,
    readCache,
    readHerdStatusSnapshot,
    writeHerdStatusSnapshot,
    syncNow,
  } = sync;

  const canReadDashboard = can(permissions, 'dashboard.read');
  const canReadFinance = can(permissions, 'finance.read') && canReadDashboard;
  const isOffline = syncReady && syncSnapshot.state === 'offline';

  const loadLocalCache = useCallback(async () => {
    if (!syncReady) return;
    const [cattle, milkLogs, tasks, herdSnap] = await Promise.all([
      readCache('cattle', { limit: 1000 }),
      readCache('milkLog', { limit: 1000 }),
      readCache('tasks', { limit: 1000 }),
      readHerdStatusSnapshot(),
    ]);
    if (!mountedRef.current) return;
    setCattleRows(cattle);
    setMilkLogRows(milkLogs);
    setTaskRows(tasks);
    setCachedHerdStatus(parseHerdStatusSnapshot(herdSnap));
  }, [syncReady, readCache, readHerdStatusSnapshot]);

  const loadOnlineDashboard = useCallback(async () => {
    if (!farmId) return;
    if (canReadDashboard) {
      try {
        const res = await client.get<Record<string, unknown>>('/dashboard/herd-status');
        const parsed = parseHerdStatusSnapshot(res.data);
        if (parsed && mountedRef.current) {
          setLiveHerdStatus(parsed);
          if (syncReady && res.data && typeof res.data === 'object' && !Array.isArray(res.data)) {
            await writeHerdStatusSnapshot(res.data);
          }
        }
      } catch {
        // Offline / 403 / transient error: keep cached snapshot silently.
      }
    }
    if (canReadFinance) {
      if (mountedRef.current) setFinanceLoading(true);
      try {
        const res = await client.get<Record<string, unknown>>('/dashboard/financial-snapshot');
        const parsed = parseFinancialSnapshot(res.data);
        if (parsed && mountedRef.current) setFinancialSnapshot(parsed);
      } catch {
        // Offline / 403 / transient error: handled gracefully in UI.
      } finally {
        if (mountedRef.current) setFinanceLoading(false);
      }
    }
  }, [farmId, canReadDashboard, canReadFinance, client, syncReady, writeHerdStatusSnapshot]);

  useEffect(() => {
    setLiveHerdStatus(null);
    setFinancialSnapshot(null);
  }, [farmId]);

  useEffect(() => {
    void loadLocalCache();
  }, [loadLocalCache, syncSnapshot.lastSyncedAt, farmId]);

  useEffect(() => {
    void loadOnlineDashboard();
  }, [loadOnlineDashboard]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([syncNow(), loadOnlineDashboard()]);
      await loadLocalCache();
    } finally {
      setRefreshing(false);
    }
  }, [syncNow, loadOnlineDashboard, loadLocalCache]);

  const herdCounts = useMemo(
    () => computeHomeHerdCounts(cattleRows, liveHerdStatus, cachedHerdStatus),
    [cattleRows, liveHerdStatus, cachedHerdStatus],
  );

  const milkPulse = useMemo(() => computeTodayMilkPulse(milkLogRows), [milkLogRows]);

  const todayIso = useMemo(() => format.farmDay(Date.now()), [format]);
  const tasksPulse = useMemo(() => computeTodayTasksPulse(taskRows, todayIso), [taskRows, todayIso]);

  const navigateCattleFilter = useCallback((filter: string) => {
    router.push({ pathname: '/(tabs)/cattle', params: { filter } });
  }, []);

  const categoryTiles: CategoryTileSpec[] = useMemo(
    () => [
      {
        key: 'COW',
        labelKey: 'home.category.cows',
        count: herdCounts.categories.cows,
        icon: (color) => <CattleIcon size={20} color={color} />,
      },
      {
        key: 'HEIFER',
        labelKey: 'home.category.heifers',
        count: herdCounts.categories.heifers,
        icon: (color) => <HeartPulseIcon size={20} color={color} />,
      },
      {
        key: 'BULL',
        labelKey: 'home.category.bulls',
        count: herdCounts.categories.bulls,
        icon: (color) => <UsersIcon size={20} color={color} />,
      },
      {
        key: 'CALF',
        labelKey: 'home.category.calves',
        count: herdCounts.categories.calves,
        icon: (color) => <ScaleIcon size={20} color={color} />,
      },
      {
        key: 'STEER',
        labelKey: 'home.category.steers',
        count: herdCounts.categories.steers,
        icon: (color) => <FeedIcon size={20} color={color} />,
      },
    ],
    [herdCounts.categories],
  );

  const stateTiles: StateTileSpec[] = useMemo(
    () => [
      {
        id: 'sick',
        filterKey: 'SICK',
        labelKey: 'home.state.sick',
        count: herdCounts.states.sick,
        tint: 'stateSickTint',
        bar: 'stateSickBar',
        labelColor: 'stateSickText',
      },
      {
        id: 'fresh',
        filterKey: 'FRESH',
        labelKey: 'home.state.fresh',
        count: herdCounts.states.fresh,
        tint: 'stateFreshTint',
        bar: 'stateFreshBar',
        labelColor: 'stateFreshText',
      },
      {
        id: 'milking',
        filterKey: 'MILKING',
        labelKey: 'home.state.milking',
        count: herdCounts.states.milking,
        tint: 'stateMilkingTint',
        bar: 'stateMilkingBar',
        labelColor: 'stateMilkingText',
      },
      {
        id: 'pregnant',
        filterKey: 'PREGNANT',
        labelKey: 'home.state.pregnant',
        count: herdCounts.states.pregnant,
        tint: 'statePregnantTint',
        bar: 'statePregnantBar',
        labelColor: 'statePregnantText',
      },
      {
        id: 'inseminated',
        filterKey: 'INSEMINATED',
        labelKey: 'home.state.inseminated',
        count: herdCounts.states.inseminated,
        tint: 'stateInseminationTint',
        bar: 'stateInseminationBar',
        labelColor: 'stateInseminationText',
      },
      {
        id: 'open',
        filterKey: 'OPEN',
        labelKey: 'home.state.open',
        count: herdCounts.states.open,
        tint: 'warningTint',
        bar: 'warningEdge',
        labelColor: 'warningText',
      },
      {
        id: 'dry',
        filterKey: 'DRY',
        labelKey: 'home.state.dry',
        count: herdCounts.states.dry,
        tint: 'stateDryTint',
        bar: 'stateDryBar',
        labelColor: 'stateDryText',
      },
      {
        id: 'repeatBreeder',
        labelKey: 'home.state.repeatBreeder',
        count: herdCounts.states.repeatBreeder,
        tint: 'accentPinkTint',
        bar: 'accentPink',
        labelColor: 'foreground',
      },
      {
        id: 'fattening',
        labelKey: 'home.state.fattening',
        count: herdCounts.states.fattening,
        tint: 'accentTealTint',
        bar: 'accentTeal',
        labelColor: 'foreground',
      },
    ],
    [herdCounts.states],
  );

  const categoryRows = useMemo(() => chunkPairs(categoryTiles), [categoryTiles]);
  const stateRows = useMemo(() => chunkPairs(stateTiles), [stateTiles]);

  return (
    <ScrollView
      testID="screen-home"
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{
        padding: tokens.spacing.lg,
        gap: tokens.spacing.xl,
        paddingBottom: tokens.spacing.xxxl,
      }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} />}
    >
      {/* Section 0: Farm Greeting & Sync Status */}
      <View
        testID="home-header-section"
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.md }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text role="h2" color="foreground" numberOfLines={2} testID="home-farm-title">
            {farmName ?? t('common.appName')}
          </Text>
          <Text role="caption" color="mutedForeground" numberOfLines={1}>
            {user?.name ? t('home.greetingUser', { name: user.name }) : t('home.subtitle')}
          </Text>
        </View>
        <SyncStatusPill />
      </View>

      {/* Section 1: Number of Animals (First Glance) */}
      <View style={{ gap: tokens.spacing.md }}>
        <Text role="title" color="foreground" testID="home-section-animals">
          {t('home.section.animals')}
        </Text>

        {/* Hero Card: Total Active Cattle + Disposed Summary */}
        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.primaryEdge,
            borderWidth: 1,
            borderRadius: tokens.radius.lg,
            overflow: 'hidden',
          }}
        >
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('home.a11y.filterTile', {
              label: t('home.herd.totalActive'),
              count: format.numberSafe(herdCounts.totalActive),
            })}
            pressedStyle="overlay"
            onPress={() => navigateCattleFilter('ALL')}
            testID="home-hero-total"
            style={{
              padding: tokens.spacing.lg,
              minHeight: tokens.touchTarget.primary,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: tokens.spacing.md,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.md, flex: 1 }}>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: tokens.radius.md,
                  backgroundColor: colors.successTint,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CattleIcon size={24} color={colors.primaryText} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text role="label" color="mutedForeground">
                  {t('home.herd.totalActive')}
                </Text>
                <Text
                  role="h1"
                  color="foreground"
                  style={{ fontVariant: ['tabular-nums'] }}
                  testID="home-hero-total-count"
                >
                  {format.numberSafe(herdCounts.totalActive)}
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
              <Text role="caption" color="primaryText">
                {t('home.herd.viewAll')}
              </Text>
              <Glyph name="chevronRight" size={16} color="primaryText" />
            </View>
          </PressableSurface>

          {/* Disposed Summary Row */}
          <View
            testID="home-disposed-summary"
            style={{
              borderTopWidth: 1,
              borderTopColor: colors.border,
              backgroundColor: colors.secondary,
              paddingHorizontal: tokens.spacing.lg,
              paddingVertical: tokens.spacing.sm,
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: tokens.spacing.sm,
            }}
          >
            <Text role="label" color="foreground" style={{ fontVariant: ['tabular-nums'] }}>
              {t('home.herd.disposedTotal', { count: format.numberSafe(herdCounts.disposed.total) })}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.md }}>
              <Text role="caption" color="mutedForeground" style={{ fontVariant: ['tabular-nums'] }}>
                {t('home.herd.disposedSold', { count: format.numberSafe(herdCounts.disposed.sold) })}
              </Text>
              <Text role="caption" color="mutedForeground" style={{ fontVariant: ['tabular-nums'] }}>
                {t('home.herd.disposedCulled', { count: format.numberSafe(herdCounts.disposed.culled) })}
              </Text>
              <Text role="caption" color="mutedForeground" style={{ fontVariant: ['tabular-nums'] }}>
                {t('home.herd.disposedDeceased', { count: format.numberSafe(herdCounts.disposed.deceased) })}
              </Text>
            </View>
          </View>
        </View>

        {/* 2-Column Tappable Category Grid */}
        <View testID="home-category-grid" style={{ gap: tokens.spacing.sm }}>
          {categoryRows.map(([left, right]) => (
            <View key={left.key} style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              <CategoryTile
                tile={left}
                countText={format.numberSafe(left.count)}
                label={t(left.labelKey)}
                a11yLabel={t('home.a11y.filterTile', {
                  label: t(left.labelKey),
                  count: format.numberSafe(left.count),
                })}
                onPress={() => navigateCattleFilter(left.key)}
              />
              {right ? (
                <CategoryTile
                  tile={right}
                  countText={format.numberSafe(right.count)}
                  label={t(right.labelKey)}
                  a11yLabel={t('home.a11y.filterTile', {
                    label: t(right.labelKey),
                    count: format.numberSafe(right.count),
                  })}
                  onPress={() => navigateCattleFilter(right.key)}
                />
              ) : (
                <View style={{ flex: 1 }} />
              )}
            </View>
          ))}
        </View>
      </View>

      {/* Section 2: Livestock State (Second Glance) */}
      <View style={{ gap: tokens.spacing.md }}>
        <Text role="title" color="foreground" testID="home-section-state">
          {t('home.section.livestockState')}
        </Text>

        <View testID="home-state-grid" style={{ gap: tokens.spacing.sm }}>
          {stateRows.map(([left, right]) => (
            <View key={left.id} style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              <StateTile
                tile={left}
                countText={format.numberSafe(left.count)}
                label={t(left.labelKey)}
                a11yLabel={
                  left.filterKey
                    ? t('home.a11y.filterTile', {
                        label: t(left.labelKey),
                        count: format.numberSafe(left.count),
                      })
                    : t('home.a11y.stateTile', {
                        label: t(left.labelKey),
                        count: format.numberSafe(left.count),
                      })
                }
                onPress={left.filterKey ? () => navigateCattleFilter(left.filterKey!) : undefined}
              />
              {right ? (
                <StateTile
                  tile={right}
                  countText={format.numberSafe(right.count)}
                  label={t(right.labelKey)}
                  a11yLabel={
                    right.filterKey
                      ? t('home.a11y.filterTile', {
                          label: t(right.labelKey),
                          count: format.numberSafe(right.count),
                        })
                      : t('home.a11y.stateTile', {
                          label: t(right.labelKey),
                          count: format.numberSafe(right.count),
                        })
                  }
                  onPress={right.filterKey ? () => navigateCattleFilter(right.filterKey!) : undefined}
                />
              ) : (
                <View style={{ flex: 1 }} />
              )}
            </View>
          ))}
        </View>
      </View>

      {/* Section 3: Today's Farm Pulse */}
      <View style={{ gap: tokens.spacing.md }}>
        <Text role="title" color="foreground" testID="home-section-pulse">
          {t('home.section.todayPulse')}
        </Text>

        {/* Quick Actions */}
        <View testID="home-quick-actions" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
          <QuickActionTile
            testID="home-action-log-milk"
            label={t('home.actions.logMilk')}
            icon={<MilkIcon size={20} color={colors.primaryText} />}
            iconBg={colors.successTint}
            onPress={() => router.push('/(tabs)/milk')}
          />
          <QuickActionTile
            testID="home-action-view-cattle"
            label={t('home.actions.viewCattle')}
            icon={<CattleIcon size={20} color={colors.infoText} />}
            iconBg={colors.infoTint}
            onPress={() => router.push('/(tabs)/cattle')}
          />
          <QuickActionTile
            testID="home-action-settings"
            label={t('home.actions.settings')}
            icon={<MoreIcon size={20} color={colors.foreground} />}
            iconBg={colors.secondary}
            onPress={() => router.push('/(tabs)/more')}
          />
        </View>

        {/* Today's Milk & Tasks Pulse (2-Column) */}
        <View testID="home-pulse-cards" style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={`${t('home.pulse.milkTitle')}, ${t('home.pulse.milkLitres', {
              litres: format.numberSafe(milkPulse.totalLitres),
            })}`}
            pressedStyle="overlay"
            onPress={() => router.push('/(tabs)/milk')}
            testID="home-pulse-milk"
            style={{
              flex: 1,
              minHeight: tokens.touchTarget.primary,
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.md,
              gap: tokens.spacing.xs,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
              <DropletsIcon size={16} color={colors.stateMilkingText} />
              <Text role="label" color="mutedForeground" numberOfLines={2} style={{ flex: 1 }}>
                {t('home.pulse.milkTitle')}
              </Text>
            </View>
            <Text role="h2" color="foreground" style={{ fontVariant: ['tabular-nums'] }}>
              {t('home.pulse.milkLitres', { litres: format.numberSafe(milkPulse.totalLitres) })}
            </Text>
            <Text role="caption" color="mutedForeground" style={{ fontVariant: ['tabular-nums'] }}>
              {t('home.pulse.milkCows', {
                logged: format.numberSafe(milkPulse.loggedCowsCount),
                total: format.numberSafe(milkPulse.expectedCowsCount),
              })}
            </Text>
          </PressableSurface>

          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={`${t('home.pulse.tasksTitle')}, ${t('home.pulse.tasksPending', {
              count: format.numberSafe(tasksPulse.pendingToday),
            })}`}
            pressedStyle="overlay"
            onPress={() => router.push('/(tabs)/tasks')}
            testID="home-pulse-tasks"
            style={{
              flex: 1,
              minHeight: tokens.touchTarget.primary,
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.md,
              gap: tokens.spacing.xs,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
              <TasksIcon size={16} color={colors.primaryText} />
              <Text role="label" color="mutedForeground" numberOfLines={2} style={{ flex: 1 }}>
                {t('home.pulse.tasksTitle')}
              </Text>
            </View>
            <Text role="h2" color="foreground" style={{ fontVariant: ['tabular-nums'] }}>
              {t('home.pulse.tasksPending', { count: format.numberSafe(tasksPulse.pendingToday) })}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
              <Text role="caption" color="mutedForeground" style={{ fontVariant: ['tabular-nums'] }}>
                {t('home.pulse.tasksDone', { count: format.numberSafe(tasksPulse.completedToday) })}
              </Text>
              {tasksPulse.overdueCount > 0 ? (
                <Text role="caption" color="destructiveText" style={{ fontVariant: ['tabular-nums'] }}>
                  {t('home.pulse.tasksOverdue', { count: format.numberSafe(tasksPulse.overdueCount) })}
                </Text>
              ) : null}
            </View>
          </PressableSurface>
        </View>

        {/* Financial Snapshot (Gated by finance.read + dashboard.read) */}
        {canReadFinance ? (
          <Card testID="home-financial-snapshot" padding="lg" style={{ gap: tokens.spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
                <HealthIcon size={18} color={colors.primaryText} />
                <Text role="title" color="foreground">
                  {t('home.finance.title')}
                </Text>
              </View>
              {financialSnapshot?.period ? (
                <Text role="caption" color="mutedForeground">
                  {financialSnapshot.period}
                </Text>
              ) : null}
            </View>

            {financeLoading && !financialSnapshot ? (
              <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <Skeleton height={44} />
                </View>
                <View style={{ flex: 1 }}>
                  <Skeleton height={44} />
                </View>
                <View style={{ flex: 1 }}>
                  <Skeleton height={44} />
                </View>
              </View>
            ) : financialSnapshot ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.md }}>
                <View style={{ flex: 1, minWidth: 90, gap: 2 }}>
                  <Text role="caption" color="mutedForeground">
                    {t('home.finance.income')}
                  </Text>
                  <Text role="title" color="primaryText" style={{ fontVariant: ['tabular-nums'] }} testID="home-finance-income">
                    {format.moneySafe(financialSnapshot.income.current)}
                  </Text>
                </View>
                <View style={{ flex: 1, minWidth: 90, gap: 2 }}>
                  <Text role="caption" color="mutedForeground">
                    {t('home.finance.expense')}
                  </Text>
                  <Text role="title" color="destructiveText" style={{ fontVariant: ['tabular-nums'] }} testID="home-finance-expense">
                    {format.moneySafe(financialSnapshot.expenses.current)}
                  </Text>
                </View>
                <View style={{ flex: 1, minWidth: 90, gap: 2 }}>
                  <Text role="caption" color="mutedForeground">
                    {t('home.finance.net')}
                  </Text>
                  <Text
                    role="title"
                    color={financialSnapshot.profit.current < 0 ? 'destructiveText' : 'foreground'}
                    style={{ fontVariant: ['tabular-nums'] }}
                    testID="home-finance-net"
                  >
                    {format.moneySafe(financialSnapshot.profit.current)}
                  </Text>
                </View>
              </View>
            ) : (
              <Text role="caption" color="mutedForeground">
                {isOffline ? t('home.finance.offline') : t('state.error.generic.title')}
              </Text>
            )}
          </Card>
        ) : null}
      </View>
    </ScrollView>
  );
}

function CategoryTile({
  tile,
  countText,
  label,
  a11yLabel,
  onPress,
}: {
  tile: CategoryTileSpec;
  countText: string;
  label: string;
  a11yLabel: string;
  onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      pressedStyle="overlay"
      onPress={onPress}
      testID={`home-category-${tile.key}`}
      style={{
        flex: 1,
        minHeight: tokens.touchTarget.primary,
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: tokens.radius.lg,
        padding: tokens.spacing.md,
        gap: tokens.spacing.sm,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.xs }}>
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: tokens.radius.md,
            backgroundColor: colors.secondary,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {tile.icon(colors.foreground)}
        </View>
        <Glyph name="chevronRight" size={16} color="mutedForeground" />
      </View>
      <View style={{ gap: 2 }}>
        <Text role="h2" color="foreground" style={{ fontVariant: ['tabular-nums'] }}>
          {countText}
        </Text>
        <Text role="label" color="mutedForeground" numberOfLines={2}>
          {label}
        </Text>
      </View>
    </PressableSurface>
  );
}

function StateTile({
  tile,
  countText,
  label,
  a11yLabel,
  onPress,
}: {
  tile: StateTileSpec;
  countText: string;
  label: string;
  a11yLabel: string;
  onPress?: () => void;
}) {
  const { colors, tokens } = useTheme();
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'stretch', flex: 1 }}>
      <View style={{ width: 4, backgroundColor: colors[tile.bar] }} />
      <View style={{ flex: 1, padding: tokens.spacing.md, gap: 2, justifyContent: 'center' }}>
        <Text role="h2" color="foreground" style={{ fontVariant: ['tabular-nums'] }}>
          {countText}
        </Text>
        <Text role="label" style={{ color: colors[tile.labelColor] }} numberOfLines={2}>
          {label}
        </Text>
      </View>
    </View>
  );

  if (onPress) {
    return (
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        pressedStyle="overlay"
        onPress={onPress}
        testID={`home-state-${tile.id}`}
        style={{
          flex: 1,
          minHeight: tokens.touchTarget.primary,
          backgroundColor: colors[tile.tint],
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: tokens.radius.md,
          overflow: 'hidden',
        }}
      >
        {content}
      </PressableSurface>
    );
  }

  return (
    <View
      accessible
      accessibilityLabel={a11yLabel}
      testID={`home-state-${tile.id}`}
      style={{
        flex: 1,
        minHeight: tokens.touchTarget.primary,
        backgroundColor: colors[tile.tint],
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: tokens.radius.md,
        overflow: 'hidden',
      }}
    >
      {content}
    </View>
  );
}

function QuickActionTile({
  testID,
  label,
  icon,
  iconBg,
  onPress,
}: {
  testID: string;
  label: string;
  icon: ReactNode;
  iconBg: string;
  onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={label}
      pressedStyle="overlay"
      onPress={onPress}
      testID={testID}
      style={{
        flex: 1,
        minWidth: 100,
        minHeight: tokens.touchTarget.primary,
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: tokens.radius.md,
        padding: tokens.spacing.md,
        alignItems: 'center',
        justifyContent: 'center',
        gap: tokens.spacing.xs,
      }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: tokens.radius.full,
          backgroundColor: iconBg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon}
      </View>
      <Text role="label" color="foreground" numberOfLines={2} style={{ textAlign: 'center' }}>
        {label}
      </Text>
    </PressableSurface>
  );
}
