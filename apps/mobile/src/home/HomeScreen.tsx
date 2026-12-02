/**
 * Rakhal-themed Mobile Home screen:
 * - Top bar: Rakhal logo + SyncStatusPill + Notification bell + Profile avatar
 * - Greeting row: Assalamualaikum + user name + subtitle + compact Farm pill
 * - Hero Banner (home-banner.png): Weather + Total Cattle + Disposed (zero duplication)
 * - Section 1: Quick Overview (6 non-overlapping tiles: 5 categories + Milk Today)
 * - Section 2: Today's Tasks (soft mint container with top pending task or caught-up state)
 * - Section 3: 2-Column Side-by-Side Row (Milk Summary 7d sparkline + Farm Activity)
 * - Section 4: Livestock State (9 semantic-tinted state tiles in 3-col / 2-col grid)
 *
 * ADR-007 compliant: zero drop shadows; surfaces use 1px borders + card/tint fills.
 * Touch targets >= 48dp, EN + BN parity, light & dark theme, 200% font scale safe.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ImageBackground, RefreshControl, ScrollView, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import {
  CattleIcon,
  FeedIcon,
  HealthIcon,
  MilkIcon,
  NotificationIcon,
  RakhalLogo,
  TasksIcon,
} from '../assets/icons/index.ts';
import { useAuth } from '../auth/AuthProvider.tsx';
import { CalendarIcon, DropletsIcon, HeartPulseIcon, ScaleIcon, UsersIcon } from '../cattle/CattleIcons.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { CheckCircleIcon, SunIcon } from '../milk/MilkCustomIcons.tsx';
import { SyncStatusPill } from '../offline/SyncStatusPill.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { colorsLight, type AnyColorName } from '../theme/tokens.ts';
import homeBanner from '../../assets/images/home-banner.png';
import {
  compute7DayMilkSeries,
  computeHomeHerdCounts,
  computeTodayMilkPulse,
  computeTodayTasksPulse,
  getTopPendingTask,
  parseFinancialSnapshot,
  parseHerdStatusSnapshot,
  parseWeatherSnapshot,
  type FinancialSnapshot,
  type HerdStatusSnapshot,
  type WeatherSnapshot,
} from './home-model.ts';

const HOME_BANNER = homeBanner as ImageSourcePropType;

function chunkRows<T>(items: readonly T[], columns: number): Array<Array<T | null>> {
  const rows: Array<Array<T | null>> = [];
  for (let i = 0; i < items.length; i += columns) {
    const row: Array<T | null> = [];
    for (let c = 0; c < columns; c += 1) {
      row.push(items[i + c] ?? null);
    }
    rows.push(row);
  }
  return rows;
}

interface QuickOverviewTileSpec {
  id: string;
  testID: string;
  labelKey: MessageKey;
  valueText: string;
  tint: AnyColorName;
  iconColor: AnyColorName;
  icon: (color: string) => ReactNode;
  onPress: () => void;
}

interface StateTileSpec {
  id: string;
  filterKey?: 'SICK' | 'FRESH' | 'MILKING' | 'PREGNANT' | 'INSEMINATED' | 'OPEN' | 'DRY';
  labelKey: MessageKey;
  count: number;
  tint: AnyColorName;
  iconColor: AnyColorName;
  labelColor: AnyColorName;
  icon: (color: string) => ReactNode;
}

export function HomeScreen() {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { fontScale } = useWindowDimensions();
  const { user, farmId, farmName, permissions, client } = useAuth();
  const sync = useSync();

  const [cattleRows, setCattleRows] = useState<Record<string, unknown>[]>([]);
  const [milkLogRows, setMilkLogRows] = useState<Record<string, unknown>[]>([]);
  const [taskRows, setTaskRows] = useState<Record<string, unknown>[]>([]);
  const [cachedHerdStatus, setCachedHerdStatus] = useState<HerdStatusSnapshot | null>(null);
  const [liveHerdStatus, setLiveHerdStatus] = useState<HerdStatusSnapshot | null>(null);
  const [financialSnapshot, setFinancialSnapshot] = useState<FinancialSnapshot | null>(null);
  const [weatherSnapshot, setWeatherSnapshot] = useState<WeatherSnapshot | null>(null);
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
  const isLargeFont = fontScale >= 1.35;
  const gridColumns = isLargeFont ? 2 : 3;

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

    try {
      const res = await client.get<Record<string, unknown>>('/dashboard/weather');
      const parsed = parseWeatherSnapshot(res.data);
      if (parsed && mountedRef.current) setWeatherSnapshot(parsed);
    } catch {
      // Optional weather endpoint: keep fallback gracefully.
    }

    if (canReadFinance) {
      try {
        const res = await client.get<Record<string, unknown>>('/dashboard/financial-snapshot');
        const parsed = parseFinancialSnapshot(res.data);
        if (parsed && mountedRef.current) setFinancialSnapshot(parsed);
      } catch {
        // Offline / 403 / transient error: handled gracefully in UI.
      }
    }
  }, [farmId, canReadDashboard, canReadFinance, client, syncReady, writeHerdStatusSnapshot]);

  useEffect(() => {
    setLiveHerdStatus(null);
    setFinancialSnapshot(null);
    setWeatherSnapshot(null);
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
  const milkSeries = useMemo(() => compute7DayMilkSeries(milkLogRows, todayIso), [milkLogRows, todayIso]);
  const tasksPulse = useMemo(() => computeTodayTasksPulse(taskRows, todayIso), [taskRows, todayIso]);
  const topPendingTask = useMemo(() => getTopPendingTask(taskRows, todayIso), [taskRows, todayIso]);

  const navigateCattleFilter = useCallback((filter: string) => {
    router.push({ pathname: '/(tabs)/cattle', params: { filter } });
  }, []);

  const displayName = useMemo(() => {
    const raw = user?.name?.trim() || user?.email?.split('@')[0]?.trim();
    return raw && raw.length > 0 ? raw : t('home.signedIn');
  }, [user?.name, user?.email, t]);

  const avatarInitials = useMemo(() => {
    const parts = displayName.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'R';
    if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
    return `${parts[0]!.slice(0, 1)}${parts[1]!.slice(0, 1)}`.toUpperCase();
  }, [displayName]);

  const weatherText = useMemo(() => {
    if (!weatherSnapshot || weatherSnapshot.tempC === null) {
      return t('home.weather.unavailable');
    }
    const temp = format.numberSafe(weatherSnapshot.tempC);
    if (weatherSnapshot.humidityPct !== null) {
      return t('home.weather.tempHumidity', {
        temp,
        humidity: format.numberSafe(weatherSnapshot.humidityPct),
      });
    }
    return t('home.weather.temp', { temp });
  }, [weatherSnapshot, format, t]);

  const hasUnreadAlerts = tasksPulse.overdueCount > 0 || herdCounts.states.sick > 0;

  const quickOverviewTiles: QuickOverviewTileSpec[] = useMemo(
    () => [
      {
        id: 'COW',
        testID: 'home-category-COW',
        labelKey: 'home.category.cows',
        valueText: format.numberSafe(herdCounts.categories.cows),
        tint: 'successTint',
        iconColor: 'primaryText',
        icon: (color) => <CattleIcon size={18} color={color} />,
        onPress: () => navigateCattleFilter('COW'),
      },
      {
        id: 'HEIFER',
        testID: 'home-category-HEIFER',
        labelKey: 'home.category.heifers',
        valueText: format.numberSafe(herdCounts.categories.heifers),
        tint: 'accentPinkTint',
        iconColor: 'accentPink',
        icon: (color) => <HeartPulseIcon size={18} color={color} />,
        onPress: () => navigateCattleFilter('HEIFER'),
      },
      {
        id: 'BULL',
        testID: 'home-category-BULL',
        labelKey: 'home.category.bulls',
        valueText: format.numberSafe(herdCounts.categories.bulls),
        tint: 'infoTint',
        iconColor: 'infoText',
        icon: (color) => <UsersIcon size={18} color={color} />,
        onPress: () => navigateCattleFilter('BULL'),
      },
      {
        id: 'CALF',
        testID: 'home-category-CALF',
        labelKey: 'home.category.calves',
        valueText: format.numberSafe(herdCounts.categories.calves),
        tint: 'warningTint',
        iconColor: 'warningText',
        icon: (color) => <ScaleIcon size={18} color={color} />,
        onPress: () => navigateCattleFilter('CALF'),
      },
      {
        id: 'STEER',
        testID: 'home-category-STEER',
        labelKey: 'home.category.steers',
        valueText: format.numberSafe(herdCounts.categories.steers),
        tint: 'accentTealTint',
        iconColor: 'foreground',
        icon: (color) => <FeedIcon size={18} color={color} />,
        onPress: () => navigateCattleFilter('STEER'),
      },
      {
        id: 'MILK_TODAY',
        testID: 'home-pulse-milk',
        labelKey: 'home.quick.milkToday',
        valueText: t('home.pulse.milkLitres', { litres: format.numberSafe(milkPulse.totalLitres) }),
        tint: 'stateMilkingTint',
        iconColor: 'stateMilkingText',
        icon: (color) => <DropletsIcon size={18} color={color} />,
        onPress: () => router.push('/(tabs)/milk'),
      },
    ],
    [herdCounts.categories, milkPulse.totalLitres, format, t, navigateCattleFilter],
  );

  const stateTiles: StateTileSpec[] = useMemo(
    () => [
      {
        id: 'sick',
        filterKey: 'SICK',
        labelKey: 'home.state.sick',
        count: herdCounts.states.sick,
        tint: 'stateSickTint',
        iconColor: 'stateSickText',
        labelColor: 'stateSickText',
        icon: (color) => <HealthIcon size={16} color={color} />,
      },
      {
        id: 'fresh',
        filterKey: 'FRESH',
        labelKey: 'home.state.fresh',
        count: herdCounts.states.fresh,
        tint: 'stateFreshTint',
        iconColor: 'stateFreshText',
        labelColor: 'stateFreshText',
        icon: (color) => <CheckCircleIcon size={16} color={color} />,
      },
      {
        id: 'pregnant',
        filterKey: 'PREGNANT',
        labelKey: 'home.state.pregnant',
        count: herdCounts.states.pregnant,
        tint: 'statePregnantTint',
        iconColor: 'statePregnantText',
        labelColor: 'statePregnantText',
        icon: (color) => <HeartPulseIcon size={16} color={color} />,
      },
      {
        id: 'open',
        filterKey: 'OPEN',
        labelKey: 'home.state.open',
        count: herdCounts.states.open,
        tint: 'warningTint',
        iconColor: 'warningText',
        labelColor: 'warningText',
        icon: (color) => <CalendarIcon size={16} color={color} />,
      },
      {
        id: 'milking',
        filterKey: 'MILKING',
        labelKey: 'home.state.milking',
        count: herdCounts.states.milking,
        tint: 'stateMilkingTint',
        iconColor: 'stateMilkingText',
        labelColor: 'stateMilkingText',
        icon: (color) => <DropletsIcon size={16} color={color} />,
      },
      {
        id: 'dry',
        filterKey: 'DRY',
        labelKey: 'home.state.dry',
        count: herdCounts.states.dry,
        tint: 'stateDryTint',
        iconColor: 'stateDryText',
        labelColor: 'stateDryText',
        icon: (color) => <FeedIcon size={16} color={color} />,
      },
      {
        id: 'inseminated',
        filterKey: 'INSEMINATED',
        labelKey: 'home.state.inseminated',
        count: herdCounts.states.inseminated,
        tint: 'stateInseminationTint',
        iconColor: 'stateInseminationText',
        labelColor: 'stateInseminationText',
        icon: (color) => <MilkIcon size={16} color={color} />,
      },
      {
        id: 'repeatBreeder',
        labelKey: 'home.state.repeatBreederShort',
        count: herdCounts.states.repeatBreeder,
        tint: 'accentPinkTint',
        iconColor: 'foreground',
        labelColor: 'foreground',
        icon: (color) => <UsersIcon size={16} color={color} />,
      },
      {
        id: 'fattening',
        labelKey: 'home.state.fattening',
        count: herdCounts.states.fattening,
        tint: 'accentTealTint',
        iconColor: 'foreground',
        labelColor: 'foreground',
        icon: (color) => <ScaleIcon size={16} color={color} />,
      },
    ],
    [herdCounts.states],
  );

  const quickRows = useMemo(() => chunkRows(quickOverviewTiles, gridColumns), [quickOverviewTiles, gridColumns]);
  const stateRows = useMemo(() => chunkRows(stateTiles, gridColumns), [stateTiles, gridColumns]);

  return (
    <ScrollView
      testID="screen-home"
      style={{ flex: 1, backgroundColor: colors.card }}
      contentContainerStyle={{
        padding: tokens.spacing.lg,
        gap: tokens.spacing.lg,
        paddingBottom: tokens.spacing.xxxl,
      }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} />}
    >
      {/* Top Bar: Rakhal Logo + Sync Pill + Notification Bell + Profile Avatar */}
      <View
        testID="home-header-section"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: tokens.spacing.sm,
        }}
      >
        <RakhalLogo
          width={104}
          height={22}
          color={colors.foreground}
          accentColor={colors.primary}
          testID="home-brand-logo"
        />

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
          <SyncStatusPill />

          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('home.a11y.notifications')}
            pressedStyle="overlay"
            onPress={() => router.push('/(tabs)/more')}
            testID="home-notifications-btn"
            style={{
              width: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              borderRadius: tokens.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: tokens.radius.full,
                backgroundColor: colors.secondary,
                borderWidth: 1,
                borderColor: colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <NotificationIcon size={18} color={colors.foreground} />
              {hasUnreadAlerts ? (
                <View
                  testID="home-notifications-dot"
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 7,
                    width: 8,
                    height: 8,
                    borderRadius: tokens.radius.full,
                    backgroundColor: colors.destructive,
                  }}
                />
              ) : null}
            </View>
          </PressableSurface>

          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('home.a11y.profile')}
            pressedStyle="overlay"
            onPress={() => router.push('/(tabs)/more')}
            testID="home-profile-btn"
            style={{
              width: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              borderRadius: tokens.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: tokens.radius.full,
                backgroundColor: colors.successTint,
                borderWidth: 1,
                borderColor: colors.primaryEdge,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text role="label" color="primaryText">
                {avatarInitials}
              </Text>
            </View>
          </PressableSurface>
        </View>
      </View>

      {/* Greeting Row + Compact Farm Pill */}
      <View
        style={{
          flexDirection: isLargeFont ? 'column' : 'row',
          alignItems: isLargeFont ? 'flex-start' : 'center',
          justifyContent: 'space-between',
          gap: tokens.spacing.sm,
        }}
      >
        <View style={{ flex: isLargeFont ? undefined : 1, gap: 2 }}>
          <Text role="label" color="mutedForeground">
            {t('home.greetingSalutation')}
          </Text>
          <Text role="h2" color="foreground" numberOfLines={2} testID="home-user-greeting">
            {displayName}
          </Text>
          <Text role="caption" color="mutedForeground" numberOfLines={2}>
            {t('home.greetingSubtitle')}
          </Text>
        </View>

        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={t('home.changeFarm')}
          pressedStyle="overlay"
          onPress={() => router.push('/(tabs)/more')}
          testID="home-farm-title"
          style={{
            minHeight: tokens.touchTarget.min,
            maxWidth: isLargeFont ? '100%' : '45%',
            backgroundColor: colors.secondary,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: tokens.radius.full,
            paddingHorizontal: tokens.spacing.md,
            paddingVertical: tokens.spacing.xs,
            flexDirection: 'row',
            alignItems: 'center',
            gap: tokens.spacing.xs,
          }}
        >
          <CattleIcon size={15} color={colors.primaryText} />
          <Text role="label" color="foreground" numberOfLines={1} style={{ flexShrink: 1 }}>
            {farmName ?? t('common.appName')}
          </Text>
          <Glyph name="chevronRight" size={16} color="mutedForeground" />
        </PressableSurface>
      </View>

      {/* Hero Banner (home-banner.png): Weather + Total Cattle + Disposed */}
      <View
        testID="home-hero-banner"
        style={{
          borderRadius: tokens.radius.lg,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: 'hidden',
          backgroundColor: colorsLight.stateFreshTint,
        }}
      >
        <ImageBackground source={HOME_BANNER} resizeMode="cover" style={{ width: '100%', minHeight: 156 }}>
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('home.a11y.filterTile', {
              label: t('home.banner.totalCattle'),
              count: format.numberSafe(herdCounts.totalActive),
            })}
            pressedStyle="overlay"
            onPress={() => navigateCattleFilter('ALL')}
            testID="home-hero-total"
            style={{
              minHeight: 156,
              padding: tokens.spacing.lg,
              justifyContent: 'space-between',
            }}
          >
            <View style={{ maxWidth: '64%', gap: tokens.spacing.sm }}>
              {/* Today's Temperature */}
              <View
                testID="home-banner-weather"
                style={{
                  alignSelf: 'flex-start',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: tokens.spacing.xs,
                  backgroundColor: colorsLight.card,
                  borderWidth: 1,
                  borderColor: colorsLight.border,
                  borderRadius: tokens.radius.full,
                  paddingHorizontal: tokens.spacing.sm,
                  paddingVertical: 4,
                }}
              >
                <SunIcon size={14} color={colorsLight.warningText} />
                <Text role="caption" style={{ color: colorsLight.foreground, fontVariant: ['tabular-nums'] }}>
                  {weatherText}
                </Text>
              </View>

              {/* Total Cattle + Disposed */}
              <View style={{ gap: 2 }}>
                <Text role="label" style={{ color: colorsLight.foreground }}>
                  {t('home.banner.totalCattle')}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.sm }}>
                  <Text
                    role="stat"
                    style={{ color: colorsLight.foreground, fontVariant: ['tabular-nums'] }}
                    testID="home-hero-total-count"
                  >
                    {format.numberSafe(herdCounts.totalActive)}
                  </Text>
                  <View
                    testID="home-disposed-summary"
                    style={{
                      backgroundColor: colorsLight.card,
                      borderWidth: 1,
                      borderColor: colorsLight.border,
                      borderRadius: tokens.radius.full,
                      paddingHorizontal: tokens.spacing.sm,
                      paddingVertical: 2,
                    }}
                  >
                    <Text role="caption" style={{ color: colorsLight.foreground, fontVariant: ['tabular-nums'] }}>
                      {t('home.banner.disposed', { count: format.numberSafe(herdCounts.disposed.total) })}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </PressableSurface>
        </ImageBackground>
      </View>

      {/* Section 1: Quick Overview (6 non-overlapping tiles) */}
      <View style={{ gap: tokens.spacing.sm }}>
        <SectionHeader
          title={t('home.section.quickOverview')}
          actionLabel={t('home.herd.viewAll')}
          onAction={() => navigateCattleFilter('ALL')}
          titleTestID="home-section-quick-overview"
          actionTestID="home-quick-overview-view-all"
        />

        <View testID="home-category-grid" style={{ gap: tokens.spacing.sm }}>
          {quickRows.map((row, rowIndex) => (
            <View key={`quick-row-${rowIndex}`} style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              {row.map((tile, colIndex) =>
                tile ? (
                  <QuickOverviewTile
                    key={tile.id}
                    tile={tile}
                    label={t(tile.labelKey)}
                    a11yLabel={t('home.a11y.filterTile', {
                      label: t(tile.labelKey),
                      count: tile.valueText,
                    })}
                  />
                ) : (
                  <View key={`quick-empty-${rowIndex}-${colIndex}`} style={{ flex: 1 }} />
                ),
              )}
            </View>
          ))}
        </View>
      </View>

      {/* Section 2: Today's Tasks */}
      <View
        testID="home-todays-tasks"
        style={{
          backgroundColor: colors.stateFreshTint,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: tokens.radius.lg,
          padding: tokens.spacing.md,
          gap: tokens.spacing.sm,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs, flex: 1 }}>
            <TasksIcon size={18} color={colors.stateFreshText} />
            <Text role="title" style={{ color: colors.stateFreshText }} numberOfLines={1}>
              {t('home.tasks.title')}
            </Text>
            <View
              testID="home-tasks-pending-badge"
              style={{
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: tokens.radius.full,
                paddingHorizontal: tokens.spacing.sm,
                paddingVertical: 2,
              }}
            >
              <Text role="caption" color="foreground" style={{ fontVariant: ['tabular-nums'] }}>
                {format.numberSafe(tasksPulse.pendingToday)}
              </Text>
            </View>
          </View>

          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={`${t('home.tasks.title')}, ${t('home.herd.viewAll')}`}
            pressedStyle="overlay"
            onPress={() => router.push('/(tabs)/tasks')}
            testID="home-tasks-view-all"
            style={{
              minHeight: tokens.touchTarget.min,
              paddingHorizontal: tokens.spacing.xs,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 2,
            }}
          >
            <Text role="label" style={{ color: colors.stateFreshText }}>
              {t('home.herd.viewAll')}
            </Text>
            <Glyph name="chevronRight" size={16} color="stateFreshText" />
          </PressableSurface>
        </View>

        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: tokens.radius.md,
            padding: tokens.spacing.md,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: tokens.spacing.md,
          }}
        >
          {topPendingTask ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm, flex: 1 }}>
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: tokens.radius.md,
                    backgroundColor: topPendingTask.isOverdue ? colors.destructiveTint : colors.successTint,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <CalendarIcon
                    size={18}
                    color={topPendingTask.isOverdue ? colors.destructiveText : colors.primaryText}
                  />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text role="label" color="foreground" numberOfLines={2} testID="home-top-task-title">
                    {topPendingTask.name}
                  </Text>
                  <Text
                    role="caption"
                    color={topPendingTask.isOverdue ? 'destructiveText' : 'mutedForeground'}
                    numberOfLines={1}
                  >
                    {topPendingTask.isOverdue ? t('home.tasks.overdue') : t('home.tasks.dueToday')}
                  </Text>
                </View>
              </View>

              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={t('home.tasks.view')}
                pressedStyle={{ fill: 'primaryHover' }}
                onPress={() => router.push('/(tabs)/tasks')}
                testID="home-top-task-view-btn"
                style={{
                  minHeight: tokens.touchTarget.min,
                  paddingHorizontal: tokens.spacing.md,
                  borderRadius: tokens.radius.md,
                  backgroundColor: colors.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text role="label" color="primaryForeground">
                  {t('home.tasks.view')}
                </Text>
              </PressableSurface>
            </>
          ) : (
            <PressableSurface
              accessibilityRole="button"
              accessibilityLabel={t('home.tasks.allCaughtUp')}
              pressedStyle="overlay"
              onPress={() => router.push('/(tabs)/tasks')}
              testID="home-tasks-caught-up"
              style={{
                flex: 1,
                minHeight: tokens.touchTarget.min,
                flexDirection: 'row',
                alignItems: 'center',
                gap: tokens.spacing.sm,
              }}
            >
              <CheckCircleIcon size={20} color={colors.primaryText} />
              <Text role="label" color="foreground" style={{ flex: 1 }}>
                {t('home.tasks.allCaughtUp')}
              </Text>
              <Glyph name="chevronRight" size={16} color="mutedForeground" />
            </PressableSurface>
          )}
        </View>
      </View>

      {/* Section 3: 2-Column Side-by-Side Row (Milk Summary + Farm Activity) */}
      <View
        testID="home-summary-row"
        style={{
          flexDirection: isLargeFont ? 'column' : 'row',
          gap: tokens.spacing.sm,
        }}
      >
        {/* Left: Milk Summary + 7-Day SVG Sparkline */}
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={`${t('home.milkSummary.title')}, ${t('home.pulse.milkLitres', {
            litres: format.numberSafe(milkSeries.total7d),
          })}`}
          pressedStyle="overlay"
          onPress={() => router.push('/(tabs)/milk')}
          testID="home-milk-summary"
          style={{
            flex: 1,
            minHeight: tokens.touchTarget.primary,
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.md,
            justifyContent: 'space-between',
            gap: tokens.spacing.sm,
          }}
        >
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.xs }}>
              <Text role="label" color="foreground" numberOfLines={1} style={{ flex: 1 }}>
                {t('home.milkSummary.title')}
              </Text>
              <MilkIcon size={16} color={colors.primaryText} />
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.xs }}>
              <Text
                role="h2"
                color="foreground"
                style={{ fontVariant: ['tabular-nums'] }}
                testID="home-milk-7d-total"
              >
                {t('home.pulse.milkLitres', { litres: format.numberSafe(milkSeries.total7d) })}
              </Text>
              {milkSeries.deltaPct !== null && milkSeries.deltaPct !== 0 ? (
                <View
                  testID="home-milk-delta-pill"
                  style={{
                    backgroundColor: milkSeries.deltaPct > 0 ? colors.successTint : colors.warningTint,
                    borderRadius: tokens.radius.full,
                    paddingHorizontal: 6,
                    paddingVertical: 2,
                  }}
                >
                  <Text
                    role="caption"
                    color={milkSeries.deltaPct > 0 ? 'primaryText' : 'warningText'}
                    style={{ fontVariant: ['tabular-nums'] }}
                  >
                    {`${milkSeries.deltaPct > 0 ? '+' : ''}${format.numberSafe(milkSeries.deltaPct)}%`}
                  </Text>
                </View>
              ) : null}
            </View>

            <Text role="caption" color="mutedForeground" numberOfLines={1}>
              {t('home.milkSummary.sevenDays')}
            </Text>
          </View>

          <MilkSparkline days={milkSeries.days} strokeColor={colors.primary} fillColor={colors.primary} />
        </PressableSurface>

        {/* Right: Farm Activity (3 compact rows) */}
        <View
          testID="home-farm-activity"
          style={{
            flex: 1,
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.md,
            gap: tokens.spacing.xs,
          }}
        >
          <Text role="label" color="foreground" numberOfLines={1}>
            {t('home.farmActivity.title')}
          </Text>

          <ActivityRow
            testID="home-activity-milk"
            icon={<DropletsIcon size={15} color={colors.stateMilkingText} />}
            iconBg={colors.stateMilkingTint}
            label={t('home.farmActivity.cowsMilked', { count: format.numberSafe(milkPulse.loggedCowsCount) })}
            onPress={() => router.push('/(tabs)/milk')}
            hasDivider
          />

          <ActivityRow
            testID="home-activity-tasks"
            icon={<CheckCircleIcon size={15} color={colors.primaryText} />}
            iconBg={colors.successTint}
            label={t('home.farmActivity.tasksDone', { count: format.numberSafe(tasksPulse.completedToday) })}
            onPress={() => router.push('/(tabs)/tasks')}
            hasDivider
          />

          {canReadFinance ? (
            <ActivityRow
              testID="home-financial-snapshot"
              valueTestID="home-finance-net"
              icon={<HealthIcon size={15} color={colors.infoText} />}
              iconBg={colors.infoTint}
              label={
                financialSnapshot
                  ? t('home.farmActivity.financeNet', { amount: format.moneySafe(financialSnapshot.profit.current) })
                  : isOffline
                    ? t('home.finance.offline')
                    : t('home.finance.title')
              }
              onPress={() => router.push('/(tabs)/more')}
              hasDivider={false}
            />
          ) : (
            <ActivityRow
              testID="home-activity-pending-tasks"
              icon={<TasksIcon size={15} color={colors.warningText} />}
              iconBg={colors.warningTint}
              label={t('home.farmActivity.tasksPending', { count: format.numberSafe(tasksPulse.pendingToday) })}
              onPress={() => router.push('/(tabs)/tasks')}
              hasDivider={false}
            />
          )}
        </View>
      </View>

      {/* Section 4: Livestock State (9 semantic-tinted tiles) */}
      <View style={{ gap: tokens.spacing.sm }}>
        <SectionHeader
          title={t('home.section.livestockState')}
          actionLabel={t('home.herd.viewAll')}
          onAction={() => navigateCattleFilter('ALL')}
          titleTestID="home-section-state"
          actionTestID="home-state-view-all"
        />

        <View testID="home-state-grid" style={{ gap: tokens.spacing.sm }}>
          {stateRows.map((row, rowIndex) => (
            <View key={`state-row-${rowIndex}`} style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              {row.map((tile, colIndex) =>
                tile ? (
                  <StateTile
                    key={tile.id}
                    tile={tile}
                    countText={format.numberSafe(tile.count)}
                    label={t(tile.labelKey)}
                    a11yLabel={
                      tile.filterKey
                        ? t('home.a11y.filterTile', {
                            label: t(tile.labelKey),
                            count: format.numberSafe(tile.count),
                          })
                        : t('home.a11y.stateTile', {
                            label: t(tile.labelKey),
                            count: format.numberSafe(tile.count),
                          })
                    }
                    onPress={tile.filterKey ? () => navigateCattleFilter(tile.filterKey!) : undefined}
                  />
                ) : (
                  <View key={`state-empty-${rowIndex}-${colIndex}`} style={{ flex: 1 }} />
                ),
              )}
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

function SectionHeader({
  title,
  actionLabel,
  onAction,
  titleTestID,
  actionTestID,
}: {
  title: string;
  actionLabel: string;
  onAction: () => void;
  titleTestID?: string;
  actionTestID?: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
      <Text role="title" color="foreground" testID={titleTestID} style={{ flex: 1 }}>
        {title}
      </Text>
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${actionLabel}`}
        pressedStyle="overlay"
        onPress={onAction}
        testID={actionTestID}
        style={{
          minHeight: tokens.touchTarget.min,
          paddingHorizontal: tokens.spacing.xs,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 2,
        }}
      >
        <Text role="label" color="primaryText">
          {actionLabel}
        </Text>
        <Glyph name="chevronRight" size={16} color="primaryText" />
      </PressableSurface>
    </View>
  );
}

function QuickOverviewTile({
  tile,
  label,
  a11yLabel,
}: {
  tile: QuickOverviewTileSpec;
  label: string;
  a11yLabel: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      pressedStyle="overlay"
      onPress={tile.onPress}
      testID={tile.testID}
      style={{
        flex: 1,
        minHeight: 92,
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: tokens.radius.lg,
        padding: tokens.spacing.sm,
        justifyContent: 'space-between',
        gap: tokens.spacing.xs,
      }}
    >
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: tokens.radius.md,
          backgroundColor: colors[tile.tint],
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {tile.icon(colors[tile.iconColor])}
      </View>
      <View style={{ gap: 1 }}>
        <Text role="title" color="foreground" style={{ fontVariant: ['tabular-nums'] }} numberOfLines={1}>
          {tile.valueText}
        </Text>
        <Text role="caption" color="mutedForeground" numberOfLines={2}>
          {label}
        </Text>
      </View>
    </PressableSurface>
  );
}

function MilkSparkline({
  days,
  strokeColor,
  fillColor,
}: {
  days: readonly number[];
  strokeColor: string;
  fillColor: string;
}) {
  const width = 120;
  const height = 44;
  const padX = 4;
  const padY = 6;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const safeDays = days.length > 0 ? days : [0, 0, 0, 0, 0, 0, 0];
  const maxVal = Math.max(...safeDays, 0);
  const minVal = Math.min(...safeDays, 0);
  const range = maxVal - minVal;

  const points = safeDays.map((val, idx) => {
    const x = safeDays.length === 1 ? width / 2 : padX + (idx / (safeDays.length - 1)) * innerW;
    const norm = range > 0 ? (val - minVal) / range : 0.2;
    const y = padY + innerH - norm * innerH;
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const areaPath = `${linePath} L ${last.x} ${height} L ${first.x} ${height} Z`;

  return (
    <View testID="home-milk-sparkline" style={{ width: '100%', height: 44 }}>
      <Svg width="100%" height={44} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="milkSparkFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={fillColor} stopOpacity={0.22} />
            <Stop offset="100%" stopColor={fillColor} stopOpacity={0.02} />
          </LinearGradient>
        </Defs>
        <Path d={areaPath} fill="url(#milkSparkFill)" />
        <Path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx={last.x} cy={last.y} r={3} fill={strokeColor} />
      </Svg>
    </View>
  );
}

function ActivityRow({
  testID,
  valueTestID,
  icon,
  iconBg,
  label,
  onPress,
  hasDivider,
}: {
  testID: string;
  valueTestID?: string;
  icon: ReactNode;
  iconBg: string;
  label: string;
  onPress: () => void;
  hasDivider: boolean;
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
        minHeight: tokens.touchTarget.min,
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.spacing.xs,
        borderBottomWidth: hasDivider ? 1 : 0,
        borderBottomColor: colors.border,
      }}
    >
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: tokens.radius.sm,
          backgroundColor: iconBg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon}
      </View>
      <Text role="caption" color="foreground" numberOfLines={2} style={{ flex: 1 }} testID={valueTestID}>
        {label}
      </Text>
      <Glyph name="chevronRight" size={16} color="mutedForeground" />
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
    <View style={{ flex: 1, padding: tokens.spacing.sm, justifyContent: 'space-between', gap: tokens.spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.xs }}>
        {tile.icon(colors[tile.iconColor])}
        <Text role="title" color="foreground" style={{ fontVariant: ['tabular-nums'] }}>
          {countText}
        </Text>
      </View>
      <Text role="caption" style={{ color: colors[tile.labelColor] }} numberOfLines={2}>
        {label}
      </Text>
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
          minHeight: 72,
          backgroundColor: colors[tile.tint],
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: 14,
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
        minHeight: 72,
        backgroundColor: colors[tile.tint],
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 14,
        overflow: 'hidden',
      }}
    >
      {content}
    </View>
  );
}
