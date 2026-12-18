/**
 * Tasks hub (WP12, T2). Page format of Animals / Milk / Feeding: the KPI tiles (Overdue, Due today, late rate) scroll
 * away with the list; below them ONE sticky block stays pinned at the top: the title row with the compact "New task"
 * button, then search + filter, then the status chips. No border between the sticky and the scrolling part: a soft fog
 * (SVG gradient, no shadow) fades the list under it. The list is time-grouped (Overdue / Today / Tomorrow / Next 7
 * days / Later; day groups on Done) as slim `TaskCard` rows, with infinite scroll (`onEndReached`, a small spinner at
 * the end, a retry line if a page fails; no "Load more" button) and pull-to-refresh. KPI figures count up (LESSONS
 * "Values move"). A row opens the shared `TaskDetailSheet`. Gated by `task.read`; creating needs `task.create`.
 * ADR-007: no shadows.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { FilterChips, type FilterChipOption } from '../components/forms/FilterChips.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { FilterIcon } from '../cattle/CattleIcons.tsx';
import type { CowTaskItem } from '../cattle/cattle-detail-model.ts';
import { TaskDetailSheet } from '../cattle/workspace/TaskDetailSheet.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { TABS } from '../navigation/nav-config.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { CreateTaskSheet } from './CreateTaskSheet.tsx';
import { TaskCard } from './TaskCard.tsx';
import { TaskFilterSheet } from './TaskFilterSheet.tsx';
import { TaskGroupHeader } from './TaskGroupHeader.tsx';
import { TasksKpiRow } from './TasksKpiRow.tsx';
import {
  EMPTY_TASK_FILTERS,
  TASK_TABS,
  activeTaskFilterCount,
  groupTasks,
  type TaskFilters,
  type TaskGroup,
  type TaskGroupKind,
  type TaskTab,
} from './tasks-model.ts';
import { useTasksScreen } from './useTasksScreen.ts';

type Row =
  | { kind: 'controls'; key: 'controls' }
  | { kind: 'group'; key: string; group: TaskGroup }
  | { kind: 'task'; key: string; task: CowTaskItem }
  | { kind: 'state'; key: 'state' };

const FOG_HEIGHT = 16;

const TASKS_PERMISSION = TABS.find((tab) => tab.key === 'tasks')?.permission ?? 'task.read';

const GROUP_LABEL_KEY: Partial<Record<TaskGroupKind, MessageKey>> = {
  overdue: 'tasks.group.overdue',
  today: 'tasks.date.today',
  tomorrow: 'tasks.date.tomorrow',
  next7: 'tasks.date.next7',
  later: 'tasks.group.later',
  yesterday: 'tasks.group.yesterday',
};

const TAB_TITLE_KEY: Record<TaskTab, MessageKey> = {
  all: 'tasks.list.titleOpen',
  mine: 'tasks.tab.mine',
  overdue: 'tasks.tab.overdue',
  blocked: 'tasks.tab.blocked',
  done: 'tasks.tab.done',
};

export function TasksScreen() {
  return (
    <PermissionGate permission={TASKS_PERMISSION}>
      <TasksContent />
    </PermissionGate>
  );
}

function TasksContent() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { permissions } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState<TaskTab>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<TaskFilters>(EMPTY_TASK_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<CowTaskItem | null>(null);

  const data = useTasksScreen(tab, search, filters);
  const canCreate = can(permissions, 'task.create');
  const filterCount = activeTaskFilterCount(filters);
  const hasQuery = search.trim() !== '' || filterCount > 0;
  const { highlights } = data;

  // Debounce the search box before it reaches the server-side `search` param.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const clearQuery = useCallback(() => {
    setLocalSearch('');
    setSearch('');
    setFilters(EMPTY_TASK_FILTERS);
  }, []);

  const showItems = data.status === 'ready' && data.items.length > 0;
  const groups = useMemo<TaskGroup[]>(() => (showItems ? groupTasks(data.items, tab) : []), [showItems, data.items, tab]);
  // One flat list: the sticky controls first (data row 0 = list cell 1: cell 0 is the KPI header), then group headers and task rows, or one state row.
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [{ kind: 'controls', key: 'controls' }];
    if (groups.length === 0) return [...out, { kind: 'state', key: 'state' }];
    // A lone Overdue group on the Overdue tab needs no header: the tab and the title already say it.
    const showHeaders = !(tab === 'overdue' && groups.length === 1);
    for (const group of groups) {
      if (showHeaders) out.push({ kind: 'group', key: `g-${group.key}`, group });
      for (const task of group.items) out.push({ kind: 'task', key: task.id, task });
    }
    return out;
  }, [groups, tab]);

  const tabOptions: FilterChipOption<TaskTab>[] = TASK_TABS.map((entry) => {
    // The Overdue figure lives in the KPI tile; only Blocked needs its count on the chip.
    const count = entry.key === 'blocked' ? highlights?.blocked : undefined;
    return {
      key: entry.key,
      label: t(entry.labelKey),
      count: count !== undefined && count > 0 ? format.numberSafe(count) : undefined,
      testID: `tasks-tab-${entry.key}`,
    };
  });

  const dueTodayActive = filters.datePreset === 'today';

  const fogId = 'tasksStickyFog';

  // Sticky block (list row 0): title row + New task, search + filter, status chips. Same fill as the page and no
  // border: the fog below it separates it from the rows scrolling underneath (as on Animals and Milk).
  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="tasks-sticky-controls">
      <View
        style={{
          gap: tokens.spacing.sm,
          paddingHorizontal: tokens.spacing.md,
          paddingTop: tokens.spacing.xs,
          paddingBottom: tokens.spacing.sm,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
          <Text role="title" color="foreground" style={{ flex: 1, fontWeight: '700' }} accessibilityRole="header">
            {t(TAB_TITLE_KEY[tab])}
          </Text>
          {canCreate ? (
            <Button
              label={t('tasks.create.open')}
              leadingIcon="plus"
              variant="primary"
              size="md"
              fullWidth={false}
              onPress={() => setCreateOpen(true)}
              testID="tasks-add"
            />
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs + 2 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <SearchField
              value={localSearch}
              onChangeText={(text) => {
                setLocalSearch(text);
                if (!text.trim()) setSearch('');
              }}
              placeholder={t('tasks.search.placeholder')}
              testID="tasks-search"
            />
          </View>
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('tasks.filter.open')}
            pressedStyle="overlay"
            onPress={() => setFilterOpen(true)}
            testID="tasks-filters-button"
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: filterCount > 0 ? colors.primaryEdge : colors.border,
              backgroundColor: filterCount > 0 ? colors.successTint : colors.card,
              flexShrink: 0,
            }}
          >
            <FilterIcon size={18} color={filterCount > 0 ? colors.primary : colors.foreground} />
            {filterCount > 0 ? (
              <View
                testID="tasks-filter-count"
                style={{
                  position: 'absolute',
                  top: 6,
                  right: 6,
                  backgroundColor: colors.primary,
                  minWidth: 16,
                  height: 16,
                  borderRadius: tokens.radius.full,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 3,
                }}
              >
                <Text role="caption" color="primaryForeground" style={{ fontWeight: '700', fontSize: 9, lineHeight: 11 }}>
                  {format.numberSafe(filterCount)}
                </Text>
              </View>
            ) : null}
          </PressableSurface>
        </View>
        <FilterChips options={tabOptions} selected={tab} onSelect={setTab} accessibilityLabel={t('tasks.tabs.label')} testID="tasks-tabs" />
      </View>
      {/* Soft fog under the sticky block (ADR-007: a gradient, never a shadow). */}
      <View
        pointerEvents="none"
        testID="tasks-sticky-fog"
        style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT, zIndex: 10 }}
      >
        <Svg width="100%" height={FOG_HEIGHT}>
          <Defs>
            <LinearGradient id={fogId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={FOG_HEIGHT} fill={`url(#${fogId})`} />
        </Svg>
      </View>
    </View>
  );

  // Scrolls away with the list: the KPI tiles only.
  const listHeader = (
    <View
      style={{
        paddingHorizontal: tokens.spacing.md,
        paddingTop: tokens.spacing.sm,
        paddingBottom: tokens.spacing.xs,
        backgroundColor: colors.card,
      }}
    >
      <TasksKpiRow
        highlights={highlights}
        overdueSelected={tab === 'overdue'}
        dueTodaySelected={dueTodayActive}
        onOverdue={() => {
          setFilters((f) => (f.datePreset === 'today' ? { ...f, datePreset: 'all' } : f));
          setTab('overdue');
        }}
        onDueToday={() => {
          setTab('all');
          setFilters((f) => ({ ...f, datePreset: f.datePreset === 'today' ? 'all' : 'today' }));
        }}
      />
    </View>
  );

  let empty: ReactNode;
  if (data.status === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="tasks-loading">
        <SkeletonList rows={8} />
      </View>
    );
  } else if (data.status === 'error') {
    empty = <ErrorState kind="network" onRetry={data.reload} testID="tasks-error" />;
  } else if (hasQuery) {
    empty = (
      <EmptyState
        testID="tasks-empty-filtered"
        title={t('tasks.empty.filteredTitle')}
        description={t('tasks.empty.filteredMessage')}
        action={{ label: t('tasks.empty.clear'), onPress: clearQuery, variant: 'secondary' }}
      />
    );
  } else {
    empty = <EmptyState testID="tasks-empty" title={t(`tasks.empty.${tab}.title`)} description={t(`tasks.empty.${tab}.message`)} />;
  }

  // Infinite scroll end: a small spinner while the next page loads; if it fails, one retry line (no auto-retry loop).
  const footer =
    showItems && (data.loadingMore || data.moreFailed) ? (
      <View
        style={{ paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}
      >
        {data.loadingMore ? (
          <ActivityIndicator color={colors.primary} testID="tasks-loading-more" accessibilityLabel={t('inventory.loading')} />
        ) : (
          <>
            <Text role="caption" color="destructiveText" testID="tasks-more-failed">
              {t('tasks.loadMoreFailed')}
            </Text>
            <Button
              label={t('common.retry')}
              variant="secondary"
              size="md"
              fullWidth={false}
              onPress={data.loadMore}
              testID="tasks-load-more-retry"
            />
          </>
        )}
      </View>
    ) : undefined;

  const renderGroupHeader = (group: TaskGroup) => {
    const lastGroup = groups[groups.length - 1]?.key === group.key;
    const loaded = format.numberSafe(group.items.length);
    const labelKey = GROUP_LABEL_KEY[group.kind];
    let label = labelKey ? t(labelKey) : '';
    if (group.kind === 'date' && group.dateIso) {
      const [y, m, d] = group.dateIso.split('-').map(Number);
      label = y && m && d ? format.dateSafe(new Date(y, m - 1, d)) : group.dateIso;
    }
    return (
      <TaskGroupHeader
        label={label}
        count={data.hasMore && lastGroup ? `${loaded}+` : loaded}
        overdue={group.kind === 'overdue'}
        testID={`tasks-group-${group.key}`}
      />
    );
  };

  const renderRow = ({ item }: { item: Row }) => {
    switch (item.kind) {
      case 'controls':
        return controls;
      case 'group':
        return renderGroupHeader(item.group);
      case 'state':
        return <>{empty}</>;
      default:
        return (
          <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.xs + 2 }}>
            <TaskCard task={item.task} onOpen={setSelected} closedView={tab === 'done'} />
          </View>
        );
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-tasks">
      <FlatList<Row>
        testID="tasks-list"
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        ListHeaderComponent={listHeader}
        stickyHeaderIndices={[1]}
        ListFooterComponent={footer}
        onEndReached={() => {
          if (showItems && data.hasMore && !data.moreFailed) data.loadMore();
        }}
        onEndReachedThreshold={0.6}
        initialNumToRender={12}
        windowSize={9}
        removeClippedSubviews
        contentContainerStyle={{ paddingBottom: tokens.spacing.md, backgroundColor: colors.card, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
      />

      <TaskFilterSheet visible={filterOpen} filters={filters} onApply={setFilters} onClose={() => setFilterOpen(false)} />
      <TaskDetailSheet task={selected} onClose={() => setSelected(null)} onTaskUpdated={data.refresh} />
      <CreateTaskSheet
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false);
          toast.show({ message: t('tasks.create.saved'), tone: 'success', bottomOffset: 90 });
          data.reload();
        }}
      />
    </View>
  );
}
