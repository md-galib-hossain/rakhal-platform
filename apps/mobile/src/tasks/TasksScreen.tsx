/**
 * Tasks hub (WP12, T2): the phone version of the web Task Hub, built from the same parts as the Inventory, Milk and
 * Animal pages. Top: tab chips (All / Mine / Overdue / Blocked / Done, with the farm-wide Overdue and Blocked counts)
 * and the highlight row (Due today shortcut, late-completion rate). Sticky below: search, the icon-only filter button
 * with a count badge, and a gated "New task" button. Then bordered `TaskCard` rows, pull-to-refresh, cursor "Load
 * more" and the loading / empty / filtered-empty / error states. A card opens the shared `TaskDetailSheet`
 * (complete, snooze, cancel; complete queues offline). Gated by `task.read` from the nav config; creating needs
 * `task.create`. ADR-007: no shadows; sections are separated by a 1px border and a fill that differs from the page.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { RefreshControl, SectionList, View } from 'react-native';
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
import { CalendarClockIcon, FilterIcon } from '../cattle/CattleIcons.tsx';
import type { CowTaskItem } from '../cattle/cattle-detail-model.ts';
import { TaskDetailSheet } from '../cattle/workspace/TaskDetailSheet.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { TABS } from '../navigation/nav-config.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { CreateTaskSheet } from './CreateTaskSheet.tsx';
import { TaskCard } from './TaskCard.tsx';
import { TaskFilterSheet } from './TaskFilterSheet.tsx';
import {
  EMPTY_TASK_FILTERS,
  TASK_TABS,
  activeTaskFilterCount,
  type TaskFilters,
  type TaskTab,
} from './tasks-model.ts';
import { useTasksScreen } from './useTasksScreen.ts';

/** One list row: a task, or the single placeholder (skeleton / empty / error) when there is nothing to list. A
 * SectionList never shows `ListEmptyComponent` for a section header, so the placeholder is a real row and the sticky
 * search box stays mounted (typing keeps focus while the list reloads). */
type TaskRow = { kind: 'task'; task: CowTaskItem } | { kind: 'placeholder' };

const TASKS_PERMISSION = TABS.find((tab) => tab.key === 'tasks')?.permission ?? 'task.read';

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

  const tabOptions: FilterChipOption<TaskTab>[] = TASK_TABS.map((entry) => {
    const count = entry.key === 'overdue' ? highlights?.overdue : entry.key === 'blocked' ? highlights?.blocked : undefined;
    return {
      key: entry.key,
      label: t(entry.labelKey),
      count: count !== undefined && count > 0 ? format.numberSafe(count) : undefined,
      testID: `tasks-tab-${entry.key}`,
    };
  });

  const dueTodayActive = filters.datePreset === 'today';
  const topBlock = (
    <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, backgroundColor: colors.card }}>
      <FilterChips options={tabOptions} selected={tab} onSelect={setTab} accessibilityLabel={t('tasks.tabs.label')} testID="tasks-tabs" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
        <PressableSurface
          accessibilityRole="button"
          accessibilityState={{ selected: dueTodayActive }}
          accessibilityLabel={
            highlights ? t('tasks.highlight.dueTodayCount', { count: format.numberSafe(highlights.dueToday) }) : t('tasks.highlight.dueToday')
          }
          pressedStyle="overlay"
          onPress={() => {
            setTab('all');
            setFilters((f) => ({ ...f, datePreset: f.datePreset === 'today' ? 'all' : 'today' }));
          }}
          testID="tasks-due-today"
          hitSlop={tokens.spacing.xs}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            minHeight: 38,
            paddingHorizontal: 12,
            borderRadius: tokens.radius.full,
            borderWidth: 1,
            borderColor: dueTodayActive ? colors.primaryEdge : colors.border,
            backgroundColor: dueTodayActive ? colors.successTint : colors.card,
          }}
        >
          <CalendarClockIcon size={15} color={dueTodayActive ? colors.primary : colors.mutedForeground} />
          <Text role="caption" color="foreground" style={{ fontWeight: '600' }}>
            {t('tasks.highlight.dueToday')}
          </Text>
          <Text role="caption" color="foreground" style={{ fontWeight: '700' }} testID="tasks-due-today-count">
            {highlights ? format.numberSafe(highlights.dueToday) : '–'}
          </Text>
        </PressableSurface>
        <View
          testID="tasks-late-rate"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            minHeight: 38,
            paddingHorizontal: 12,
            borderRadius: tokens.radius.full,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
          }}
        >
          <Text role="caption" color="mutedForeground" style={{ fontWeight: '600' }}>
            {t('tasks.highlight.lateRate')}
          </Text>
          <Text role="caption" color="foreground" style={{ fontWeight: '700' }}>
            {highlights ? `${format.numberSafe(highlights.lateCompletionRatePct)}%` : '–'}
          </Text>
        </View>
      </View>
    </View>
  );

  // Sticky search / filter / add block: same metrics as the Inventory and Animal pages.
  const stickyControls = (
    <View
      testID="tasks-sticky-controls"
      style={{
        gap: tokens.spacing.sm,
        paddingHorizontal: tokens.spacing.md,
        paddingTop: tokens.spacing.sm,
        paddingBottom: tokens.spacing.sm,
        backgroundColor: colors.card,
        zIndex: 10,
      }}
    >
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
      {canCreate ? (
        <Button
          label={t('tasks.create.open')}
          leadingIcon="plus"
          variant="primary"
          size="md"
          onPress={() => setCreateOpen(true)}
          testID="tasks-add"
        />
      ) : null}
      {/* Soft vignette under the sticky block (ADR-007: a gradient, never a shadow). */}
      <View pointerEvents="none" style={{ position: 'absolute', bottom: -16, left: 0, right: 0, height: 16, zIndex: 10 }}>
        <Svg width="100%" height={16}>
          <Defs>
            <LinearGradient id="tasksStickyFog" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={16} fill="url(#tasksStickyFog)" />
        </Svg>
      </View>
    </View>
  );

  let empty: ReactNode;
  if (data.status === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="tasks-loading">
        <SkeletonList rows={5} />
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
    empty = (
      <EmptyState
        testID="tasks-empty"
        title={t(`tasks.empty.${tab}.title`)}
        description={t(`tasks.empty.${tab}.message`)}
      />
    );
  }

  const showItems = data.status === 'ready' && data.items.length > 0;
  const rows: TaskRow[] = showItems ? data.items.map((task): TaskRow => ({ kind: 'task', task })) : [{ kind: 'placeholder' }];

  const footer = data.hasMore && showItems ? (
    <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, gap: tokens.spacing.xs }}>
      {data.moreFailed ? (
        <Text role="caption" color="destructiveText" testID="tasks-more-failed">
          {t('tasks.loadMoreFailed')}
        </Text>
      ) : null}
      <Button
        label={data.loadingMore ? t('inventory.loading') : t('inventory.loadMore')}
        variant="secondary"
        size="md"
        loading={data.loadingMore}
        onPress={data.loadMore}
        testID="tasks-load-more"
      />
    </View>
  ) : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-tasks">
      <SectionList<TaskRow, { key: string; data: TaskRow[] }>
        testID="tasks-list"
        sections={[{ key: 'tasks', data: rows }]}
        keyExtractor={(row) => (row.kind === 'task' ? row.task.id : 'placeholder')}
        ListHeaderComponent={topBlock}
        renderSectionHeader={() => stickyControls}
        stickySectionHeadersEnabled
        renderItem={({ item }) =>
          item.kind === 'task' ? (
            <View style={{ paddingHorizontal: tokens.spacing.md }}>
              <TaskCard task={item.task} onOpen={setSelected} />
            </View>
          ) : (
            <>{empty}</>
          )
        }
        ItemSeparatorComponent={() => <View style={{ height: tokens.spacing.sm }} />}
        ListFooterComponent={footer}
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
