/**
 * Activity Log (T-20261224-galib-04): the mobile version of the web `/activity` page. Read only and online only.
 * Module chips and one farm day are server filters; the search box narrows the loaded rows (no server search exists).
 * A hidden tab reached from More, so the app header and bottom bar come from the tab shell. Pages load on scroll.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ChevronDownIcon, ChevronRightIcon } from '../cattle/CattleIcons.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { DatePill } from '../components/forms/DatePill.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { DatePickerSheet } from '../components/picker/index.ts';
import { Text } from '../components/primitives/Text.tsx';
import { usePagedList } from '../formulator/usePagedList.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { ActivityCard } from './ActivityCard.tsx';
import {
  ACTIVITY_MODULES,
  activityQuery,
  groupByDay,
  moduleLabelKey,
  parseActivityPage,
  parseChain,
  searchEntries,
  type ActivityEntry,
  type ChainResult,
  type ModuleFilter,
} from './activity-model.ts';

export function ActivityScreen() {
  return (
    <PermissionGate permission="activity.read">
      <ActivityLog />
    </PermissionGate>
  );
}

const FOG_HEIGHT = 16;
/** One page of `activityQuery`. */
const PAGE_SIZE = 20;

type Row = { kind: 'day'; day: string; key: string } | { kind: 'entry'; entry: ActivityEntry };

function ActivityLog() {
  const { client, permissions } = useAuth();
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const stacked = useWindowDimensions().fontScale >= 1.3;

  const [module, setModule] = useState<ModuleFilter>('ALL');
  const [day, setDay] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [picking, setPicking] = useState(false);
  const [chain, setChain] = useState<ChainResult | null>(null);
  const [chainAttempt, setChainAttempt] = useState(0);

  const buildQuery = useCallback((cursor: string | null) => activityQuery(module, day, cursor), [module, day]);
  const list = usePagedList({ path: '/activity-log', buildQuery, parse: parseActivityPage });

  // The badge is extra: if the check cannot run, show nothing (the web does the same).
  useEffect(() => {
    let cancelled = false;
    void client
      .get<unknown>('/activity-log/verify-chain')
      .then((res) => {
        if (!cancelled) setChain(parseChain(res.data));
      })
      .catch(() => {
        // A failed re-check must not leave the earlier result on screen.
        if (!cancelled) setChain(null);
      });
    return () => {
      cancelled = true;
    };
  }, [client, chainAttempt]);

  // Folded dates. Everything starts expanded.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const toggleDay = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const groups = useMemo(() => groupByDay(searchEntries(list.items, search)), [list.items, search]);
  const rows = useMemo<Row[]>(
    () =>
      groups.flatMap((group) => [
        { kind: 'day' as const, day: group.day, key: `${group.day}-${group.entries[0]?.id}` },
        ...(collapsed.has(group.day) ? [] : group.entries.map((entry) => ({ kind: 'entry' as const, entry }))),
      ]),
    [groups, collapsed],
  );

  const canOpenAnimal = can(permissions, 'cattle.read');
  const openAnimal = useCallback((id: string) => router.push({ pathname: '/cattle/[id]', params: { id } }), []);

  // A tab stays mounted, so coming back refreshes the log. Not after scrolling past page one: a refresh would drop
  // the loaded pages and the user's place (for example on return from an animal).
  const { refresh } = list;
  const loaded = useRef(0);
  loaded.current = list.items.length;
  useFocusEffect(
    useCallback(() => {
      if (loaded.current === 0 || loaded.current > PAGE_SIZE) return;
      refresh();
      setChainAttempt((n) => n + 1);
    }, [refresh]),
  );

  // The search only narrows loaded rows, so it must not pull the whole log while it hides them.
  const loadOnScroll = () => {
    if (list.status !== 'ready' || !list.hasMore || list.moreFailed || list.refreshing || search.trim()) return;
    list.loadMore();
  };

  // Rows loaded into a folded last date add no height, so scrolling would never ask for the next page and older
  // dates would be unreachable. Keep loading until an older date shows.
  const lastDay = groups[groups.length - 1]?.day;
  const lastFolded = lastDay !== undefined && collapsed.has(lastDay);
  useEffect(() => {
    if (lastFolded) loadOnScroll();
    // loadOnScroll is rebuilt each render; these are the values that can make it act.
  }, [lastFolded, list.items.length, list.status, list.refreshing]);

  const dayLabel = (key: string) => format.dateSafe(Date.parse(`${key}T12:00:00+06:00`));

  const empty =
    list.status === 'loading' ? (
      <SkeletonList rows={4} />
    ) : list.status === 'error' ? (
      <ErrorState onRetry={list.reload} testID="activity-error" />
    ) : (
      <EmptyState
        title={t(search.trim() && list.items.length > 0 ? 'activity.noMatch' : 'activity.empty')}
        testID="activity-empty"
      />
    );

  const footer =
    list.status === 'ready' && (list.loadingMore || list.moreFailed) ? (
      <View style={{ paddingVertical: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}>
        {list.loadingMore ? (
          <ActivityIndicator
            color={colors.primary}
            testID="activity-loading-more"
            accessibilityLabel={t('inventory.loading')}
          />
        ) : (
          <>
            <Text role="caption" color="destructiveText" testID="activity-more-failed">
              {t('activity.moreFailed')}
            </Text>
            <Button
              label={t('common.retry')}
              variant="secondary"
              size="md"
              fullWidth={false}
              onPress={list.loadMore}
              testID="activity-load-more-retry"
            />
          </>
        )}
      </View>
    ) : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-activity">
      {/* Fixed above the list, with the same fog as the other list pages instead of a border. */}
      <View style={{ backgroundColor: colors.card, zIndex: 10 }}>
        <View
          style={{
            gap: tokens.spacing.sm,
            paddingHorizontal: tokens.spacing.md,
            paddingTop: tokens.spacing.xs,
            paddingBottom: tokens.spacing.sm,
          }}
        >
          {/* The badge wraps under the title at large text instead of squeezing it. */}
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: tokens.spacing.xs,
            }}
          >
            <Text
              role="title"
              color="foreground"
              accessibilityRole="header"
              style={{ flexGrow: 1, flexShrink: 0, maxWidth: '100%', fontWeight: '700' }}
            >
              {t('activity.title')}
            </Text>
            {chain ? (
              <StatusBadge
                tone={chain.valid ? 'success' : 'destructive'}
                label={t(chain.valid ? 'activity.chain.verified' : 'activity.chain.broken')}
                testID="activity-chain"
                singleLine
              />
            ) : null}
          </View>
          <View
            style={{
              flexDirection: stacked ? 'column' : 'row',
              alignItems: stacked ? 'stretch' : 'center',
              gap: tokens.spacing.xs,
            }}
          >
            <View style={stacked ? undefined : { flex: 1, minWidth: 0 }}>
              <SearchField
                value={search}
                onChangeText={setSearch}
                placeholder={t('activity.search')}
                testID="activity-search"
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
              <DatePill
                label={day ? dayLabel(day) : t('activity.allDates')}
                accessibilityLabel={`${t('activity.dateFilter')}, ${day ? dayLabel(day) : t('activity.allDates')}`}
                onPress={() => setPicking(true)}
                testID="activity-date"
              />
              {day ? (
                <Button
                  label={t('common.clear')}
                  variant="ghost"
                  size="md"
                  fullWidth={false}
                  onPress={() => setDay(null)}
                  testID="activity-date-clear"
                />
              ) : null}
            </View>
          </View>
          <FilterChips<ModuleFilter>
            accessibilityLabel={t('activity.moduleFilter')}
            selected={module}
            onSelect={setModule}
            options={[
              { key: 'ALL', label: t('activity.allModules'), testID: 'activity-module-ALL' },
              ...ACTIVITY_MODULES.map((m) => ({
                key: m,
                label: t(moduleLabelKey(m)),
                testID: `activity-module-${m}`,
              })),
            ]}
          />
        </View>
        {/* Soft fog under the fixed block (ADR-007: a gradient, never a shadow). */}
        <View
          pointerEvents="none"
          style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT }}
        >
          <Svg width="100%" height={FOG_HEIGHT}>
            <Defs>
              <LinearGradient id="activityStickyFog" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
                <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height={FOG_HEIGHT} fill="url(#activityStickyFog)" />
          </Svg>
        </View>
      </View>

      <FlatList
        testID="activity-list"
        data={rows}
        keyExtractor={(row) => (row.kind === 'day' ? row.key : row.entry.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: tokens.spacing.md,
          paddingBottom: tokens.spacing.md,
          gap: tokens.spacing.sm,
          flexGrow: 1,
        }}
        refreshControl={
          <RefreshControl
            refreshing={list.refreshing}
            onRefresh={() => {
              list.refresh();
              setChainAttempt((n) => n + 1);
            }}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        onEndReached={loadOnScroll}
        onEndReachedThreshold={0.6}
        initialNumToRender={8}
        windowSize={9}
        removeClippedSubviews
        renderItem={({ item }) =>
          item.kind === 'day' ? (
            <PressableSurface
              accessibilityRole="button"
              accessibilityLabel={dayLabel(item.day)}
              accessibilityState={{ expanded: !collapsed.has(item.day) }}
              pressedStyle="overlay"
              onPress={() => toggleDay(item.day)}
              testID={`activity-day-${item.day}`}
              style={{
                minHeight: tokens.touchTarget.min,
                flexDirection: 'row',
                alignItems: 'center',
                gap: tokens.spacing.xs,
                borderRadius: tokens.radius.md,
              }}
            >
              {collapsed.has(item.day) ? (
                <ChevronRightIcon size={18} color={colors.foreground} />
              ) : (
                <ChevronDownIcon size={18} color={colors.foreground} />
              )}
              <Text role="label" color="foreground" style={{ flex: 1 }}>
                {dayLabel(item.day)}
              </Text>
            </PressableSurface>
          ) : (
            <ActivityCard entry={item.entry} onOpenAnimal={canOpenAnimal ? openAnimal : undefined} />
          )
        }
      />

      <DatePickerSheet
        visible={picking}
        onClose={() => setPicking(false)}
        mode="single"
        value={day}
        onConfirmSingle={(value) => {
          setCollapsed(new Set());
          setDay(value);
        }}
        maxDate={format.farmDay(Date.now())}
        title={t('activity.dateFilter')}
      />
    </View>
  );
}
