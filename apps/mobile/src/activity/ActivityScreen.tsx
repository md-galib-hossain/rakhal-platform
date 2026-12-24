/**
 * Activity Log (T-20261224-galib-04): the mobile version of the web `/activity` page. Read only and online only.
 * Module chips and one farm day are server filters; the search box narrows the loaded rows (no server search exists).
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ArrowLeftIcon } from '../cattle/CattleIcons.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { DatePill } from '../components/forms/DatePill.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { DatePickerSheet } from '../components/picker/index.ts';
import { Heading, Text } from '../components/primitives/Text.tsx';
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

type Row = { kind: 'day'; day: string } | { kind: 'entry'; entry: ActivityEntry };

function ActivityLog() {
  const { client, permissions } = useAuth();
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const insets = useSafeAreaInsets();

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

  const rows = useMemo<Row[]>(
    () =>
      groupByDay(searchEntries(list.items, search)).flatMap((group) => [
        { kind: 'day' as const, day: group.day },
        ...group.entries.map((entry) => ({ kind: 'entry' as const, entry })),
      ]),
    [list.items, search],
  );

  const openAnimal = can(permissions, 'cattle.read')
    ? (id: string) => router.push({ pathname: '/cattle/[id]', params: { id } })
    : undefined;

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

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.spacing.xs,
          padding: tokens.spacing.sm,
        }}
      >
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
          pressedStyle="overlay"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/more'))}
          testID="activity-back"
          style={{
            width: tokens.touchTarget.min,
            height: tokens.touchTarget.min,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: tokens.radius.full,
          }}
        >
          <ArrowLeftIcon color={colors.foreground} />
        </PressableSurface>
        <Heading role="h2" style={{ flex: 1 }}>
          {t('activity.title')}
        </Heading>
      </View>
      {/* On its own line: beside the title it squeezed the title to a few letters per line at 200% Bangla. */}
      {chain ? (
        <View style={{ alignItems: 'flex-start', paddingHorizontal: tokens.spacing.lg, paddingBottom: tokens.spacing.xs }}>
          <StatusBadge
            tone={chain.valid ? 'success' : 'destructive'}
            label={t(chain.valid ? 'activity.chain.verified' : 'activity.chain.broken')}
            testID="activity-chain"
          />
        </View>
      ) : null}

      <FlatList
        data={rows}
        keyExtractor={(row, index) => (row.kind === 'day' ? `${row.day}-${index}` : row.entry.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: tokens.spacing.lg,
          paddingBottom: insets.bottom + tokens.spacing.lg,
          gap: tokens.spacing.sm,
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
        ListHeaderComponent={
          <View style={{ gap: tokens.spacing.xs }}>
            <SearchField
              value={search}
              onChangeText={setSearch}
              placeholder={t('activity.search')}
              testID="activity-search"
            />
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
                  onPress={() => setDay(null)}
                  testID="activity-date-clear"
                />
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={empty}
        ListFooterComponent={
          list.status === 'ready' && list.hasMore ? (
            <View style={{ gap: tokens.spacing.xs }}>
              {list.moreFailed ? (
                <Text role="caption" color="destructiveText">
                  {t('activity.moreFailed')}
                </Text>
              ) : null}
              <Button
                label={t('activity.loadMore')}
                variant="secondary"
                size="md"
                loading={list.loadingMore}
                onPress={list.loadMore}
                testID="activity-load-more"
              />
            </View>
          ) : undefined
        }
        renderItem={({ item }) =>
          item.kind === 'day' ? (
            <Text role="caption" weight="semibold" color="foreground" style={{ marginTop: tokens.spacing.xs }}>
              {dayLabel(item.day)}
            </Text>
          ) : (
            <ActivityCard entry={item.entry} onOpenAnimal={openAnimal} />
          )
        }
      />

      <DatePickerSheet
        visible={picking}
        onClose={() => setPicking(false)}
        mode="single"
        value={day}
        onConfirmSingle={setDay}
        maxDate={format.farmDay(Date.now())}
        title={t('activity.dateFilter')}
      />
    </View>
  );
}
