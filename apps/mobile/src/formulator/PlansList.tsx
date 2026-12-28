/**
 * Feed plans list (T-20261222-galib-11): the "Plans" segment of the Feed Formulator. Same list-page anatomy as Recipes /
 * Tasks / Animals / Milk (LESSONS): ONE sticky block (title + "New plan", search + the icon-only filter button) with a soft fog under it (an
 * SVG gradient, never a shadow), then slim rows, infinite scroll over the cursor-paged `GET /feed/plans` (the name search
 * runs on the server), pull-to-refresh, no "Load more" button. A row opens `PlanDetailSheet`. Creating needs `feed.create`;
 * a worker (feed.read only) sees every plan read-only. Online only. ADR-007: no shadows.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { FilterIcon } from '../cattle/CattleIcons.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { parseInventoryPage } from '../inventory/inventory-model.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { PlanDetailSheet } from './PlanDetailSheet.tsx';
import { PlanEditorSheet } from './PlanEditorSheet.tsx';
import { PlanFilterSheet } from './PlanFilterSheet.tsx';
import { buildPlanQuery, isApplied, toPlanRow, type PlanRow } from './plans-model.ts';
import { usePagedList } from './usePagedList.ts';

type Row = { kind: 'controls'; key: 'controls' } | { kind: 'plan'; key: string; plan: PlanRow } | { kind: 'state'; key: 'state' };

const FOG_HEIGHT = 16;
const parsePlans = (data: unknown, meta: unknown) => parseInventoryPage(data, meta, toPlanRow);

export function PlansList() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { permissions } = useAuth();
  const canCreate = can(permissions, 'feed.create');
  const { fontScale } = useWindowDimensions();
  const stackHeader = shouldStack(fontScale);

  const [includeArchived, setIncludeArchived] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [selected, setSelected] = useState<PlanRow | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const buildQuery = useCallback((cursor: string | null) => buildPlanQuery(search, includeArchived, cursor), [search, includeArchived]);
  const list = usePagedList<PlanRow>({ path: '/feed/plans', buildQuery, parse: parsePlans });

  const hasQuery = search !== '' || includeArchived;
  const showItems = list.status === 'ready' && list.items.length > 0;
  const clearQuery = useCallback(() => {
    setLocalSearch('');
    setSearch('');
    setIncludeArchived(false);
  }, []);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [{ kind: 'controls', key: 'controls' }];
    if (!showItems) return [...out, { kind: 'state', key: 'state' }];
    for (const plan of list.items) out.push({ kind: 'plan', key: plan.id, plan });
    return out;
  }, [showItems, list.items]);

  const fogId = 'plansStickyFog';
  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="plans-sticky-controls">
      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.sm }}>
        <View
          style={{
            flexDirection: stackHeader ? 'column' : 'row',
            alignItems: stackHeader ? 'stretch' : 'center',
            justifyContent: 'space-between',
            gap: tokens.spacing.sm,
          }}
        >
          <Text role="title" color="foreground" style={stackHeader ? { fontWeight: '700' } : { flex: 1, fontWeight: '700' }} accessibilityRole="header">
            {t('formulator.plans.title')}
          </Text>
          {canCreate ? (
            <Button label={t('formulator.plans.new')} leadingIcon="plus" variant="primary" size="md" fullWidth={stackHeader} onPress={() => setEditorOpen(true)} testID="plans-new" />
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <SearchField
              value={localSearch}
              onChangeText={(text) => {
                setLocalSearch(text);
                if (!text.trim()) setSearch('');
              }}
              placeholder={t('formulator.plans.search')}
              testID="plans-search"
            />
          </View>
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={
              includeArchived ? `${t('formulator.plans.filter.open')}. ${t('formulator.plans.filter.withArchived')}` : t('formulator.plans.filter.open')
            }
            pressedStyle="overlay"
            onPress={() => setFilterOpen(true)}
            testID="plans-filter-button"
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: includeArchived ? colors.primaryEdge : colors.border,
              backgroundColor: includeArchived ? colors.successTint : colors.card,
              flexShrink: 0,
            }}
          >
            <FilterIcon size={18} color={includeArchived ? colors.primary : colors.foreground} />
            {includeArchived ? (
              <View
                testID="plans-filter-count"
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
                  {format.numberSafe(1)}
                </Text>
              </View>
            ) : null}
          </PressableSurface>
        </View>
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT, zIndex: 10 }}>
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

  let empty: ReactNode;
  if (list.status === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="plans-loading">
        <SkeletonList rows={7} />
      </View>
    );
  } else if (list.status === 'error') {
    empty = <ErrorState kind="network" onRetry={list.reload} testID="plans-error" />;
  } else if (hasQuery) {
    empty = (
      <EmptyState
        testID="plans-empty-filtered"
        title={t('formulator.plans.empty.filteredTitle')}
        description={t('formulator.plans.empty.filteredMessage')}
        action={{ label: t('formulator.plans.empty.clear'), onPress: clearQuery, variant: 'secondary' }}
      />
    );
  } else {
    empty = <EmptyState testID="plans-empty" title={t('formulator.plans.empty.title')} description={t('formulator.plans.empty.message')} />;
  }

  const footer =
    showItems && (list.loadingMore || list.moreFailed) ? (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}>
        {list.loadingMore ? (
          <ActivityIndicator color={colors.primary} testID="plans-loading-more" accessibilityLabel={t('inventory.loading')} />
        ) : (
          <>
            <Text role="caption" color="destructiveText" testID="plans-more-failed">
              {t('formulator.plans.loadMoreFailed')}
            </Text>
            <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={list.loadMore} testID="plans-load-more-retry" />
          </>
        )}
      </View>
    ) : undefined;

  const renderRow = ({ item }: { item: Row }) => {
    if (item.kind === 'controls') return controls;
    if (item.kind === 'state') return <>{empty}</>;
    const p = item.plan;
    const applied = isApplied(p);
    const status = t(!p.active ? 'formulator.plans.status.archived' : applied ? 'formulator.plans.status.applied' : 'formulator.plans.status.notApplied');
    const summary = t('formulator.plans.row.summary', {
      count: format.numberSafe(p.lines.length),
      kg: format.numberSafe(p.totalKgPerDay, { fractionDigits: 2 }),
    });
    const appliedText = applied
      ? [
          t('formulator.plans.row.appliedTo', { cows: format.numberSafe(p.appliedCows), groups: format.numberSafe(p.appliedGroups) }),
          p.appliedHerd ? t('formulator.plans.row.herd') : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : null;
    return (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.xs + 2 }}>
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={`${p.name}. ${status}. ${summary}${appliedText ? `. ${appliedText}` : ''}`}
          pressedStyle="overlay"
          onPress={() => setSelected(p)}
          testID={`plans-row-${p.id}`}
          style={{
            gap: 4,
            padding: tokens.spacing.sm,
            minHeight: tokens.touchTarget.min,
            borderRadius: tokens.radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
            <Text role="body" color="foreground" style={{ flex: 1, minWidth: 0, fontWeight: '700' }}>
              {p.name}
            </Text>
            <StatusBadge tone={!p.active ? 'neutral' : applied ? 'success' : 'neutral'} label={status} singleLine />
          </View>
          <Text role="caption" color="mutedForeground">
            {summary}
          </Text>
          {appliedText ? (
            <Text role="caption" color="mutedForeground">
              {appliedText}
            </Text>
          ) : null}
        </PressableSurface>
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <FlatList<Row>
        testID="plans-list"
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        stickyHeaderIndices={[0]}
        ListFooterComponent={footer}
        onEndReached={() => {
          if (showItems && list.hasMore && !list.moreFailed) list.loadMore();
        }}
        onEndReachedThreshold={0.6}
        initialNumToRender={12}
        windowSize={9}
        removeClippedSubviews
        contentContainerStyle={{ paddingBottom: tokens.spacing.md, backgroundColor: colors.card, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} tintColor={colors.primary} />}
      />

      <PlanEditorSheet
        visible={editorOpen}
        plan={null}
        onClose={() => setEditorOpen(false)}
        onSaved={() => {
          setEditorOpen(false);
          list.reload();
        }}
      />
      <PlanFilterSheet visible={filterOpen} includeArchived={includeArchived} onApply={setIncludeArchived} onClose={() => setFilterOpen(false)} />
      <PlanDetailSheet plan={selected} onClose={() => setSelected(null)} onChanged={list.reload} />
    </View>
  );
}
