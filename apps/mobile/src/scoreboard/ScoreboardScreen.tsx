/**
 * Scoreboard (T-20261227-galib-11, ADR-009), a hidden tab reached from More. Own animals are ranked on every plan; the
 * lists with other farms need Pro (the server answers 403) and a farm joins them only by agreeing in the join sheet.
 */
import { ApiError, NetworkError } from '@rakhal/api-client';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { FilterIcon } from '../cattle/CattleIcons.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { usePagedList } from '../formulator/usePagedList.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { useBoardText } from './useBoardText.ts';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { Segmented } from '../settings/SettingsGroup.tsx';
import { AqrSheet } from './AqrSheet.tsx';
import { BoardFilterSheet } from './BoardFilterSheet.tsx';
import { BoardRow } from './BoardRow.tsx';
import { FarmHeader } from './FarmHeader.tsx';
import { FarmScoreSheet } from './FarmScoreSheet.tsx';
import { JoinSheet } from './JoinSheet.tsx';
import {
  CATEGORIES,
  CATEGORY_KEYS,
  HERD_SIZES,
  HERD_SIZE_KEYS,
  boardPath,
  boardQuery,
  monthLabel,
  parseBoard,
  type Area,
  type BoardEntry,
  type BoardView,
  type Category,
  type HerdSize,
} from './scoreboard-model.ts';
import { useSummary } from './useSummary.ts';

const FOG_HEIGHT = 16;
const PAGE_SIZE = 50;

export function ScoreboardScreen() {
  return (
    <PermissionGate permission="scoreboard.read">
      <Scoreboard />
    </PermissionGate>
  );
}

function Scoreboard() {
  const { client, permissions } = useAuth();
  const { colors, tokens } = useTheme();
  const { t, locale, digits } = useBoardText();
  const format = useFormat();
  const toast = useToast();
  const { summary, badges, error: summaryError, reload: reloadSummary } = useSummary();

  const [view, setView] = useState<BoardView>('mine');
  const [category, setCategory] = useState<Category>('COW');
  const [pickedSize, setPickedSize] = useState<HerdSize | null>(null);
  const [area, setArea] = useState<Area>('national');
  const [month, setMonth] = useState<string | null>(null);
  const [own, setOwn] = useState<BoardEntry[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [farmOpen, setFarmOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [aqrAnimal, setAqrAnimal] = useState<{ id: string; name: string } | null>(null);

  // A farm meets its own size first.
  const herdSize = pickedSize ?? summary?.herdSize ?? '1-10';
  const buildQuery = useCallback(
    (cursor: string | null) => boardQuery({ view, category, herdSize, area, month }, cursor),
    [view, category, herdSize, area, month],
  );
  const parse = useCallback((data: unknown, meta: unknown) => {
    const page = parseBoard(data, meta);
    setOwn(page.own);
    return page;
  }, []);
  const list = usePagedList<BoardEntry>({ path: boardPath(view), buildQuery, parse });

  // The tab stays mounted: refresh on return, but keep the place of someone who scrolled past page one.
  const { refresh } = list;
  const loaded = useRef(0);
  loaded.current = list.items.length;
  useFocusEffect(
    useCallback(() => {
      if (loaded.current === 0 || loaded.current > PAGE_SIZE) return;
      refresh();
      reloadSummary();
    }, [refresh, reloadSummary]),
  );

  const others = view !== 'mine';
  const locked = others && list.status === 'error' && list.error instanceof ApiError && list.error.isForbidden;
  const showItems = list.status === 'ready' && list.items.length > 0;
  const canJoin = can(permissions, 'scoreboard.join');
  const canOpenAnimal = can(permissions, 'cattle.read');
  const filterCount = (month === null ? 0 : 1) + (others && area !== 'national' ? 1 : 0);
  // Own places that the loaded rows do not show yet.
  const shownRanks = new Set(list.items.filter((e) => e.own).map((e) => e.rank));
  const pinnedOwn = others && showItems ? own.filter((e) => !shownRanks.has(e.rank)).slice(0, 1) : [];

  // One screen, one failure message: the list's error stands for the header's too, and either retry reloads both.
  const headerError = list.status === 'ready' ? summaryError : null;
  const { reload: reloadList } = list;
  const retry = useCallback(() => {
    reloadList();
    reloadSummary();
  }, [reloadList, reloadSummary]);

  const openEntry = useCallback((entry: BoardEntry) => {
    if (entry.cattleId) setAqrAnimal({ id: entry.cattleId, name: entry.title });
  }, []);

  async function leave() {
    setLeaving(true);
    try {
      await client.delete('/scoreboard/join');
      toast.show({ message: t('board.leave.done'), tone: 'success', bottomOffset: 90 });
      reloadSummary();
      list.reload();
    } catch {
      toast.show({ message: t('board.join.failed'), tone: 'error', bottomOffset: 90 });
    } finally {
      setLeaving(false);
      setLeaveOpen(false);
    }
  }

  const controls = (
    <View style={{ backgroundColor: colors.card, zIndex: 10 }}>
      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text role="title" accessibilityRole="header" style={{ fontWeight: '700' }}>
              {t('nav.scoreboard')}
            </Text>
            {summary ? (
              <Text role="caption" color="mutedForeground" testID="board-season">
                {month === null
                  ? t('board.subtitle', { month: monthLabel(summary.month, locale, digits), days: format.numberSafe(summary.daysLeft) })
                  : monthLabel(month, locale, digits)}
              </Text>
            ) : null}
          </View>
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={filterCount > 0 ? `${t('board.filter.title')}, ${format.numberSafe(filterCount)}` : t('board.filter.title')}
            pressedStyle="overlay"
            disabled={!summary}
            onPress={() => setFilterOpen(true)}
            testID="board-filter-button"
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              width: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: filterCount > 0 ? colors.primaryEdge : colors.border,
              backgroundColor: filterCount > 0 ? colors.successTint : colors.card,
            }}
          >
            <FilterIcon size={18} color={filterCount > 0 ? colors.primary : colors.foreground} />
          </PressableSurface>
        </View>
        <View style={{ alignItems: 'flex-start' }}>
          <Segmented<BoardView>
            value={view}
            onChange={setView}
            segments={[
              { value: 'mine', label: t('board.view.mine'), testID: 'board-view-mine' },
              { value: 'animals', label: t('board.view.animals'), testID: 'board-view-animals' },
              { value: 'farms', label: t('board.view.farms'), testID: 'board-view-farms' },
            ]}
          />
        </View>
        {view === 'farms' ? (
          <FilterChips<HerdSize>
            accessibilityLabel={t('board.herdSize')}
            selected={herdSize}
            onSelect={setPickedSize}
            options={HERD_SIZES.map((s) => ({ key: s, label: t(HERD_SIZE_KEYS[s]), testID: `board-size-${s}` }))}
          />
        ) : (
          <FilterChips<Category>
            accessibilityLabel={t('board.category')}
            selected={category}
            onSelect={setCategory}
            options={CATEGORIES.map((c) => ({ key: c, label: t(CATEGORY_KEYS[c]), testID: `board-category-${c}` }))}
          />
        )}
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', bottom: -FOG_HEIGHT / 2, left: 0, right: 0, height: FOG_HEIGHT, zIndex: 10 }}>
        <Svg width="100%" height={FOG_HEIGHT}>
          <Defs>
            <LinearGradient id="boardStickyFog" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={FOG_HEIGHT} fill="url(#boardStickyFog)" />
        </Svg>
      </View>
    </View>
  );

  const state =
    list.status === 'loading' ? (
      <View style={{ paddingHorizontal: tokens.spacing.md }} testID="board-loading">
        <SkeletonList rows={5} />
      </View>
    ) : locked ? (
      <EmptyState
        testID="board-locked"
        title={t('board.locked.title')}
        description={t('board.locked.hint')}
        action={
          can(permissions, 'subscription.read') ? { label: t('board.locked.action'), onPress: () => router.push('/subscription') } : undefined
        }
      />
    ) : list.status === 'error' ? (
      <ErrorState kind={list.error instanceof NetworkError ? 'network' : 'generic'} onRetry={retry} testID="board-error" />
    ) : list.items.length === 0 ? (
      <EmptyState
        testID="board-empty"
        title={t(others ? 'board.empty.others' : 'board.empty.mine')}
        description={others ? (area === 'national' ? undefined : t('board.empty.othersHint')) : t('board.empty.mineHint')}
      />
    ) : null;

  const banner =
    others && !locked && list.status === 'ready' && summary && !summary.joined && canJoin ? (
      <Card testID="board-join-banner" style={{ gap: tokens.spacing.sm }}>
        <Text>{t('board.join.banner')}</Text>
        <Button label={t('board.join.open')} size="md" fullWidth={false} onPress={() => setJoinOpen(true)} testID="board-join" />
      </Card>
    ) : null;

  const footer = (
    <View style={{ flexGrow: 1, gap: tokens.spacing.sm, paddingTop: showItems ? 0 : tokens.spacing.sm }}>
      {state}
      {showItems && list.loadingMore ? <ActivityIndicator color={colors.primary} accessibilityLabel={t('a11y.loading')} /> : null}
      {showItems && list.moreFailed ? (
        <View style={{ alignItems: 'center' }}>
          <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={list.loadMore} testID="board-more-retry" />
        </View>
      ) : null}
      {others && list.status === 'ready' && summary?.joined && canJoin && !list.hasMore ? (
        <View style={{ alignItems: 'center' }}>
          <Button label={t('board.leave')} variant="ghost" size="md" fullWidth={false} onPress={() => setLeaveOpen(true)} testID="board-leave" />
        </View>
      ) : null}
    </View>
  );

  // Row 0 is the controls block, so it sticks under the header (cell 0).
  type Row = 'controls' | 'top' | BoardEntry;
  const rows: Row[] = ['controls', ...(banner || pinnedOwn.length > 0 ? (['top'] as const) : []), ...(showItems ? list.items : [])];

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-scoreboard">
      <FlatList<Row>
        testID="board-list"
        data={rows}
        keyExtractor={(row) => (typeof row === 'string' ? row : row.id)}
        stickyHeaderIndices={[1]}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.xs }}>
            {summary ? (
              <FarmHeader summary={summary} badges={badges} onOpen={() => setFarmOpen(true)} />
            ) : headerError ? (
              <ErrorState kind={headerError} onRetry={reloadSummary} testID="board-summary-error" />
            ) : summaryError ? null : (
              <SkeletonList rows={2} />
            )}
          </View>
        }
        renderItem={({ item }) =>
          item === 'controls' ? (
            controls
          ) : (
            <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.sm, gap: tokens.spacing.sm }}>
              {item === 'top' ? (
                <>
                  {banner}
                  {pinnedOwn.map((entry) => (
                    <View key={entry.id} style={{ gap: tokens.spacing.xs }}>
                      <Text role="label">{t('board.yourBest')}</Text>
                      <BoardRow entry={entry} markOwn onOpen={canOpenAnimal ? openEntry : undefined} />
                    </View>
                  ))}
                </>
              ) : (
                <BoardRow entry={item} markOwn={others} onOpen={canOpenAnimal ? openEntry : undefined} />
              )}
            </View>
          )
        }
        ListFooterComponent={footer}
        ListFooterComponentStyle={{ flexGrow: 1 }}
        onEndReached={() => {
          if (showItems && list.hasMore && !list.moreFailed && !list.refreshing) list.loadMore();
        }}
        onEndReachedThreshold={0.6}
        initialNumToRender={12}
        windowSize={9}
        contentContainerStyle={{ paddingBottom: tokens.spacing.md, flexGrow: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={list.refreshing}
            onRefresh={() => {
              list.refresh();
              reloadSummary();
            }}
            tintColor={colors.primary}
          />
        }
      />

      {summary ? (
        <>
          <FarmScoreSheet summary={summary} visible={farmOpen} onClose={() => setFarmOpen(false)} />
          <BoardFilterSheet
            visible={filterOpen}
            month={month}
            currentMonth={summary.month}
            pastMonths={summary.pastMonths}
            area={area}
            showArea={others && summary.district !== null}
            onApply={(next) => {
              setMonth(next.month);
              setArea(next.area);
            }}
            onClose={() => setFilterOpen(false)}
          />
          <JoinSheet
            visible={joinOpen}
            district={summary.district}
            onClose={() => setJoinOpen(false)}
            onJoined={() => {
              reloadSummary();
              list.reload();
            }}
          />
        </>
      ) : null}
      <ConfirmSheet
        visible={leaveOpen}
        title={t('board.leave')}
        message={t('board.leave.message')}
        confirmLabel={t('board.leave')}
        tone="destructive"
        loading={leaving}
        onConfirm={() => void leave()}
        onCancel={() => setLeaveOpen(false)}
      />
      <AqrSheet
        animal={aqrAnimal}
        onClose={() => setAqrAnimal(null)}
        onOpenAnimal={(id) => {
          setAqrAnimal(null);
          router.push({ pathname: '/cattle/[id]', params: { id } });
        }}
      />
    </View>
  );
}
