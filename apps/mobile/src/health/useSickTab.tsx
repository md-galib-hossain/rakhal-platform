/** "Sick animals": the open cases, the "do not sell" line, filters, report sickness and the herd figures. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { useToolbarSearch } from '../components/actions/ListToolbar.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FieldHeader } from '../purchasing/PurchasingSheetFrame.tsx';
import { CaseDetailSheet } from './CaseDetailSheet.tsx';
import {
  PRIORITIES,
  PRIORITY_KEYS,
  STATUS_FILTERS,
  STATUS_FILTER_KEYS,
  canReportSickness,
  type HealthPriority,
  type StatusFilter,
} from './health-model.ts';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { HeldAnimalsSheet } from './HeldAnimalsSheet.tsx';
import { HerdHealthSheet } from './HerdHealthSheet.tsx';
import { ReportSicknessSheet } from './ReportSicknessSheet.tsx';
import { SickBayCard } from './SickBayCard.tsx';
import type { TabView } from './tab-view.ts';
import { useHealthScreen } from './useHealthScreen.ts';
import type { useHealthSummary } from './useHealthSummary.ts';

interface Filters {
  status: StatusFilter;
  priority: HealthPriority | null;
}

const NO_FILTERS: Filters = { status: 'ALL', priority: null };

export function useSickTab({ summary, notice }: { summary: ReturnType<typeof useHealthSummary>; notice: (message: string) => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { permissions } = useAuth();

  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  /** What the open filter sheet shows; `null` = closed. */
  const [draft, setDraft] = useState<Filters | null>(null);
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const searchState = useToolbarSearch();
  const [reportOpen, setReportOpen] = useState(false);
  const [herdOpen, setHerdOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [openCase, setOpenCase] = useState<string | null>(null);

  const data = useHealthScreen(filters.status, filters.priority, search);
  const canReport = canReportSickness(permissions);
  const filtered = filters.status !== 'ALL' || filters.priority !== null;
  const hasQuery = search !== '' || filtered;

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const clearSearch = useCallback(() => {
    setLocalSearch('');
    setSearch('');
  }, []);
  const clearQuery = () => {
    clearSearch();
    setFilters(NO_FILTERS);
  };
  const reloadAll = () => {
    summary.reload();
    data.reload();
  };
  const refreshAll = () => {
    summary.reload();
    data.refresh();
  };
  const changed = refreshAll;

  const active = [
    filters.status !== 'ALL' ? t(STATUS_FILTER_KEYS[filters.status]) : null,
    filters.priority ? t(PRIORITY_KEYS[filters.priority]) : null,
  ]
    .filter(Boolean)
    .join(', ');

  const held = summary.data?.heldAnimals ?? 0;
  const heldLine = t('health.held.line', { count: format.numberSafe(held) });
  const header: ReactNode =
    held > 0 ? (
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={heldLine}
        pressedStyle="overlay"
        onPress={() => setHeldOpen(true)}
        testID="health-held-line"
        style={{
          minHeight: tokens.touchTarget.min,
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.spacing.sm,
          marginHorizontal: tokens.spacing.md,
          marginBottom: tokens.spacing.sm,
          paddingHorizontal: tokens.spacing.md,
          paddingVertical: tokens.spacing.sm,
          borderRadius: tokens.radius.md,
          borderWidth: 1,
          borderColor: colors.warningText,
        }}
      >
        <Glyph name="exclamation" size={16} color="warningText" />
        <Text role="label" color="warningText" style={{ flex: 1 }}>
          {heldLine}
        </Text>
        <Glyph name="chevronRight" size={16} color="warningText" />
      </PressableSurface>
    ) : summary.failed && data.load === 'ready' ? (
      // The list loaded but the holds did not: saying nothing would read as "nothing is held".
      <View style={{ alignItems: 'flex-start', gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}>
        <Text role="caption" color="destructiveText" testID="health-held-unknown">
          {t('health.held.unknown')}
        </Text>
        <Button label={t('common.retry')} variant="secondary" fullWidth={false} onPress={refreshAll} testID="health-held-retry" />
      </View>
    ) : null;

  const showItems = data.load === 'ready' && data.items.length > 0;
  let empty: ReactNode = null;
  if (data.load === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md }} testID="health-loading">
        <SkeletonList rows={5} variant="card" />
      </View>
    );
  } else if (data.load === 'offline') {
    empty = <ErrorState kind="network" message={t('health.offline')} onRetry={reloadAll} testID="health-offline" />;
  } else if (data.load === 'error') {
    empty = <ErrorState kind="generic" onRetry={reloadAll} testID="health-error" />;
  } else if (data.items.length === 0) {
    empty = hasQuery ? (
      <EmptyState testID="health-empty-filtered" title={t('health.empty.filteredTitle')} action={{ label: t(filtered ? 'health.empty.clear' : 'health.empty.clearSearch'), onPress: clearQuery, variant: 'secondary' }} />
    ) : (
      <EmptyState testID="health-empty" title={t('health.empty.title')} description={t('health.empty.message')} />
    );
  }

  const body = (
    <FlatList
      testID="health-list"
      data={showItems ? data.items : []}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}>
          <SickBayCard item={item} onOpen={setOpenCase} />
        </View>
      )}
      ListHeaderComponent={<>{header}</>}
      ListFooterComponent={
        showItems ? (
          data.loadingMore ? (
            <ActivityIndicator color={colors.primary} testID="health-loading-more" accessibilityLabel={t('a11y.loading')} />
          ) : data.moreFailed ? (
            <View style={{ alignItems: 'center', gap: tokens.spacing.xs, padding: tokens.spacing.md }}>
              <Text role="caption" color="destructiveText">
                {t('health.loadMoreFailed')}
              </Text>
              <Button label={t('common.retry')} variant="secondary" fullWidth={false} onPress={data.loadMore} testID="health-more-retry" />
            </View>
          ) : undefined
        ) : (
          <>{empty}</>
        )
      }
      ListFooterComponentStyle={{ flexGrow: 1 }}
      onEndReached={() => {
        if (showItems && data.hasMore && !data.moreFailed) data.loadMore();
      }}
      onEndReachedThreshold={0.6}
      initialNumToRender={8}
      windowSize={9}
      contentContainerStyle={{ paddingTop: tokens.spacing.md, paddingBottom: tokens.spacing.md, flexGrow: 1 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={refreshAll} tintColor={colors.primary} />}
    />
  );

  const sheets = (
    <>
      <HealthSheetFrame
        visible={draft !== null}
        title={t('health.filter.open')}
        onClose={() => setDraft(null)}
        actions={[
          {
            label: t('picker.apply'),
            onPress: () => {
              if (draft) setFilters(draft);
              setDraft(null);
            },
            testID: 'health-filters-apply',
          },
        ]}
        testID="health-filters"
      >
        <View style={{ gap: tokens.spacing.xs }}>
          <FieldHeader label={t('health.filter.statusLabel')} />
          <ChipGroup accessibilityLabel={t('health.filter.statusLabel')}>
            {STATUS_FILTERS.map((value) => (
              <Chip
                key={value}
                label={t(STATUS_FILTER_KEYS[value])}
                selected={draft?.status === value}
                onPress={() => setDraft((d) => d && { ...d, status: value })}
                testID={`health-status-${value}`}
              />
            ))}
          </ChipGroup>
        </View>
        <View style={{ gap: tokens.spacing.xs }}>
          <FieldHeader label={t('health.field.priority')} />
          <ChipGroup accessibilityLabel={t('health.field.priority')}>
            <Chip
              label={t('health.filter.allPriorities')}
              selected={draft?.priority === null}
              onPress={() => setDraft((d) => d && { ...d, priority: null })}
              testID="health-priority-ALL"
            />
            {PRIORITIES.map((value) => (
              <Chip
                key={value}
                label={t(PRIORITY_KEYS[value])}
                selected={draft?.priority === value}
                onPress={() => setDraft((d) => d && { ...d, priority: value })}
                testID={`health-priority-${value}`}
              />
            ))}
          </ChipGroup>
        </View>
      </HealthSheetFrame>
      <HerdHealthSheet visible={herdOpen} onClose={() => setHerdOpen(false)} />
      <HeldAnimalsSheet visible={heldOpen} onClose={() => setHeldOpen(false)} onChanged={changed} onNotice={notice} />
      <CaseDetailSheet caseId={openCase} onClose={() => setOpenCase(null)} onChanged={changed} onNotice={notice} />
      <ReportSicknessSheet
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        onQueued={(message) => {
          setReportOpen(false);
          notice(message);
        }}
      />
    </>
  );

  const view: TabView = {
    toolbar: {
      search: {
        state: searchState,
        value: localSearch,
        onChange: (text) => {
          setLocalSearch(text);
          if (!text.trim()) setSearch('');
        },
        onClear: clearSearch,
        placeholder: t('health.search'),
        label: t('health.search'),
        testID: 'health-search',
      },
      actions: [
        {
          icon: 'filter',
          label: filtered ? t('health.filter.openWith', { filters: active }) : t('health.filter.open'),
          testID: 'health-filter-button',
          onPress: () => setDraft(filters),
          active: filtered,
        },
        { icon: 'info', label: t('health.herd.open'), testID: 'health-herd', onPress: () => setHerdOpen(true) },
        canReport && { icon: 'add', label: t('health.report.open'), testID: 'health-add', onPress: () => setReportOpen(true) },
      ],
    },
    body,
    sheets,
  };

  return { view, refresh: data.refresh };
}
