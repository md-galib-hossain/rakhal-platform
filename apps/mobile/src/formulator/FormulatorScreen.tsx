/**
 * Feed Formulator screen (T-20261221-galib-01), a hidden tab reached from More. Three segments: Recipes (Concentrate Mixers
 * and Feed Mixtures), Plans (daily rations applied to cows, groups or the herd, T-20261222-galib-10) and Needs (what an
 * animal needs per day).
 *
 * Recipes follows the list-page anatomy of Tasks / Animals / Milk (LESSONS): ONE sticky block (title + "New recipe",
 * search, type chips) with a soft fog under it (an SVG gradient, never a shadow), then slim rows, infinite scroll over the
 * cursor-paged `GET /feed/concentrations/page` (search runs on the server), pull-to-refresh, no "Load more" button. A row
 * opens `RecipeDetailSheet`. Creating needs `feed.create`; a worker (feed.read only) sees everything read-only.
 * Online only (the formulator reads live stock and prices). ADR-007: no shadows.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { FilterChips, type FilterChipOption } from '../components/forms/FilterChips.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { parseInventoryPage } from '../inventory/inventory-model.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { NeedsPanel } from './NeedsPanel.tsx';
import { PlansList } from './PlansList.tsx';
import { RecipeBuilderSheet } from './RecipeBuilderSheet.tsx';
import { RecipeDetailSheet } from './RecipeDetailSheet.tsx';
import { RECIPE_KINDS, RECIPE_KIND_LABEL, buildRecipeQuery, toRecipeRow, type RecipeKind, type RecipeRow } from './formulator-model.ts';
import { usePagedList } from './usePagedList.ts';

type Segment = 'recipes' | 'plans' | 'needs';
type KindFilter = RecipeKind | 'ALL';

const FOG_HEIGHT = 16;
const parseRecipes = (data: unknown, meta: unknown) => parseInventoryPage(data, meta, toRecipeRow);

type Row = { kind: 'controls'; key: 'controls' } | { kind: 'recipe'; key: string; recipe: RecipeRow } | { kind: 'state'; key: 'state' };

export function FormulatorScreen() {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const [segment, setSegment] = useState<Segment>('recipes');

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-formulator">
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.xs, backgroundColor: colors.card }}>
        <FilterChips
          options={[
            { key: 'recipes', label: t('formulator.tab.recipes'), testID: 'formulator-tab-recipes' },
            { key: 'plans', label: t('formulator.tab.plans'), testID: 'formulator-tab-plans' },
            { key: 'needs', label: t('formulator.tab.needs'), testID: 'formulator-tab-needs' },
          ]}
          selected={segment}
          onSelect={setSegment}
          accessibilityLabel={t('formulator.tabs.label')}
          testID="formulator-tabs"
        />
      </View>
      {segment === 'recipes' ? <RecipesList /> : segment === 'plans' ? <PlansList /> : <NeedsPanel />}
    </View>
  );
}

function RecipesList() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { permissions } = useAuth();
  const canCreate = can(permissions, 'feed.create');
  const { fontScale } = useWindowDimensions();
  const stackHeader = shouldStack(fontScale);

  const [kind, setKind] = useState<KindFilter>('ALL');
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [builderOpen, setBuilderOpen] = useState(false);
  const [selected, setSelected] = useState<RecipeRow | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const buildQuery = useCallback((cursor: string | null) => buildRecipeQuery(kind, search, cursor), [kind, search]);
  const list = usePagedList<RecipeRow>({ path: '/feed/concentrations/page', buildQuery, parse: parseRecipes });

  const hasQuery = search !== '' || kind !== 'ALL';
  const showItems = list.status === 'ready' && list.items.length > 0;
  const clearQuery = useCallback(() => {
    setLocalSearch('');
    setSearch('');
    setKind('ALL');
  }, []);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [{ kind: 'controls', key: 'controls' }];
    if (!showItems) return [...out, { kind: 'state', key: 'state' }];
    for (const recipe of list.items) out.push({ kind: 'recipe', key: recipe.id, recipe });
    return out;
  }, [showItems, list.items]);

  const kindOptions: FilterChipOption<KindFilter>[] = [
    { key: 'ALL', label: t('formulator.kind.all'), testID: 'formulator-kind-ALL' },
    ...RECIPE_KINDS.map((k) => ({ key: k as KindFilter, label: t(RECIPE_KIND_LABEL[k]), testID: `formulator-kind-${k}` })),
  ];

  const fogId = 'formulatorStickyFog';
  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="formulator-sticky-controls">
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
            {t('formulator.list.title')}
          </Text>
          {canCreate ? (
            <Button
              label={t('formulator.new')}
              leadingIcon="plus"
              variant="primary"
              size="md"
              fullWidth={stackHeader}
              onPress={() => setBuilderOpen(true)}
              testID="formulator-new"
            />
          ) : null}
        </View>
        <SearchField
          value={localSearch}
          onChangeText={(text) => {
            setLocalSearch(text);
            if (!text.trim()) setSearch('');
          }}
          placeholder={t('formulator.search.placeholder')}
          testID="formulator-search"
        />
        <FilterChips options={kindOptions} selected={kind} onSelect={setKind} accessibilityLabel={t('formulator.kinds.label')} testID="formulator-kinds" />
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
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="formulator-loading">
        <SkeletonList rows={7} />
      </View>
    );
  } else if (list.status === 'error') {
    empty = <ErrorState kind="network" onRetry={list.reload} testID="formulator-error" />;
  } else if (hasQuery) {
    empty = (
      <EmptyState
        testID="formulator-empty-filtered"
        title={t('formulator.empty.filteredTitle')}
        description={t('formulator.empty.filteredMessage')}
        action={{ label: t('formulator.empty.clear'), onPress: clearQuery, variant: 'secondary' }}
      />
    );
  } else {
    empty = <EmptyState testID="formulator-empty" title={t('formulator.empty.title')} description={t('formulator.empty.message')} />;
  }

  const footer =
    showItems && (list.loadingMore || list.moreFailed) ? (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}>
        {list.loadingMore ? (
          <ActivityIndicator color={colors.primary} testID="formulator-loading-more" accessibilityLabel={t('inventory.loading')} />
        ) : (
          <>
            <Text role="caption" color="destructiveText" testID="formulator-more-failed">
              {t('formulator.loadMoreFailed')}
            </Text>
            <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={list.loadMore} testID="formulator-load-more-retry" />
          </>
        )}
      </View>
    ) : undefined;

  const renderRow = ({ item }: { item: Row }) => {
    if (item.kind === 'controls') return controls;
    if (item.kind === 'state') return <>{empty}</>;
    const r = item.recipe;
    const supply = t('formulator.row.supply', {
      dm: format.numberSafe(r.totals.dmKg, { fractionDigits: 1 }),
      cp: format.numberSafe(r.totals.cpKg, { fractionDigits: 2 }),
      me: format.numberSafe(r.totals.meMj, { fractionDigits: 0 }),
    });
    const status = t(r.finalized ? 'formulator.status.finalized' : 'formulator.status.draft');
    const cost = format.moneySafe(r.totals.costTk);
    const score = r.balanceScore !== null ? t('formulator.row.score', { score: format.numberSafe(r.balanceScore) }) : null;
    return (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.xs + 2 }}>
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={`${r.name}. ${t(RECIPE_KIND_LABEL[r.kind])}. ${status}. ${supply}. ${cost}${score ? `. ${score}` : ''}`}
          pressedStyle="overlay"
          onPress={() => setSelected(r)}
          testID={`formulator-row-${r.id}`}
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
              {r.name}
            </Text>
            <StatusBadge tone={r.finalized ? 'success' : 'neutral'} label={status} singleLine />
          </View>
          <Text role="caption" color="mutedForeground">
            {`${t(RECIPE_KIND_LABEL[r.kind])} · ${supply}`}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
            <Text role="label" color="foreground" style={{ fontWeight: '700' }}>
              {cost}
            </Text>
            {score ? (
              <Text role="caption" color="mutedForeground">
                {score}
              </Text>
            ) : null}
          </View>
        </PressableSurface>
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <FlatList<Row>
        testID="formulator-list"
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

      <RecipeBuilderSheet
        visible={builderOpen}
        onClose={() => setBuilderOpen(false)}
        onSaved={() => {
          setBuilderOpen(false);
          list.reload();
        }}
      />
      <RecipeDetailSheet recipe={selected} onClose={() => setSelected(null)} onChanged={list.reload} />
    </View>
  );
}
