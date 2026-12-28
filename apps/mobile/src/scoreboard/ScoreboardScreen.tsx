/**
 * Scoreboard (T-20261227-galib-11, stage and podium T-20261228-galib-03, ADR-009), a hidden tab reached from More. Own animals are ranked on every plan; the
 * lists with other farms need Pro (the server answers 403) and a farm joins them only by agreeing in the join sheet.
 */
import { ApiError, NetworkError } from '@rakhal/api-client';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View, useWindowDimensions } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { FilterIcon } from '../cattle/CattleIcons.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { usePagedList } from '../formulator/usePagedList.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { useBoardText } from './useBoardText.ts';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { boardArt as art } from '../theme/mobile-only.ts';
import { AqrSheet } from './AqrSheet.tsx';
import { BadgeSheet } from './BadgeSheet.tsx';
import type { PortraitKind } from './BoardArt.tsx';
import { BoardFilterSheet } from './BoardFilterSheet.tsx';
import { BoardRow, OwnPlaceBar } from './BoardRow.tsx';
import { FarmScoreSheet } from './FarmScoreSheet.tsx';
import { JoinSheet } from './JoinSheet.tsx';
import { ProfileSheet } from './ProfileSheet.tsx';
import { Podium } from './Podium.tsx';
import { HeaderBackdrop, StageEdge, StageSwitch, StageTabs, StageTiles } from './Stage.tsx';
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
  type ProfileTarget,
  type Category,
  type HerdSize,
} from './scoreboard-model.ts';
import { useSummary } from './useSummary.ts';

const PODIUM = 3;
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
  const [badgesOpen, setBadgesOpen] = useState(false);
  const stacked = shouldStack(useWindowDimensions().fontScale);
  const [joinOpen, setJoinOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [profile, setProfile] = useState<ProfileTarget | null>(null);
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
  const kind: PortraitKind = view === 'farms' ? 'FARM' : category;
  // The farm's best place stays in view below the list, as long as the farm is on it.
  const ownBest = others && showItems ? own[0] : undefined;
  // Large text: the first three are rows, a third of the width is too narrow for a name.
  const podium = showItems && !stacked ? list.items.slice(0, PODIUM) : [];

  // One screen, one failure message: the list's error stands for the header's too, and either retry reloads both.
  const headerError = list.status === 'ready' ? summaryError : null;
  const { reload: reloadList } = list;
  const retry = useCallback(() => {
    reloadList();
    reloadSummary();
  }, [reloadList, reloadSummary]);

  // The own farm and own animals show everything; the rest shows what its owner agreed to share.
  const openEntry = useCallback(
    (entry: BoardEntry) => {
      if (entry.cattleId && canOpenAnimal) setAqrAnimal({ id: entry.cattleId, name: entry.title });
      else if (entry.isFarm && entry.own) setFarmOpen(true);
      else if (entry.publicId) setProfile({ kind: entry.isFarm ? 'farm' : 'animal', publicId: entry.publicId, title: entry.title });
    },
    [canOpenAnimal],
  );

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

  const header = (
    <View>
      <HeaderBackdrop />
      <View style={{ gap: tokens.spacing.md, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text role="h1" accessibilityRole="header" style={{ color: art.onStage }}>
              {t('nav.scoreboard')}
            </Text>
            {summary ? (
              <Text role="label" style={{ color: art.onStageMuted }} testID="board-season">
                {month === null
                  ? t('board.subtitle', { month: monthLabel(summary.month, locale, digits), days: format.numberSafe(summary.daysLeft) })
                  : t('board.champions', { month: monthLabel(month, locale, digits) })}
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
              borderRadius: tokens.radius.full,
              borderWidth: 1,
              borderColor: filterCount > 0 ? art.gold : art.hillFront,
              backgroundColor: filterCount > 0 ? art.gold : art.stageRaised,
            }}
          >
            <FilterIcon size={18} color={filterCount > 0 ? art.ink : art.onStage} />
          </PressableSurface>
        </View>
        {summary ? <StageTiles summary={summary} badges={badges} onScore={() => setFarmOpen(true)} onBadges={() => setBadgesOpen(true)} /> : null}
      </View>
    </View>
  );

  const controls = (
    <View style={{ backgroundColor: art.stage, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, zIndex: 10 }}>
      <StageSwitch<BoardView>
        value={view}
        onChange={setView}
        tabs={[
          { key: 'mine', label: t('board.view.mine'), testID: 'board-view-mine' },
          { key: 'animals', label: t('board.view.animals'), testID: 'board-view-animals' },
          { key: 'farms', label: t('board.view.farms'), testID: 'board-view-farms' },
        ]}
      />
      {view === 'farms' ? (
        <StageTabs<HerdSize>
          label={t('board.herdSize')}
          value={herdSize}
          onChange={setPickedSize}
          tabs={HERD_SIZES.map((s) => ({ key: s, label: t(HERD_SIZE_KEYS[s]), testID: `board-size-${s}` }))}
        />
      ) : (
        <StageTabs<Category>
          label={t('board.category')}
          value={category}
          onChange={setCategory}
          tabs={CATEGORIES.map((c) => ({ key: c, label: t(CATEGORY_KEYS[c]), testID: `board-category-${c}` }))}
        />
      )}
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
      {!summary && headerError ? (
        <ErrorState kind={headerError} onRetry={reloadSummary} testID="board-summary-error" />
      ) : null}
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
  type Row = 'controls' | 'podium' | 'banner' | BoardEntry;
  const rows: Row[] = ['controls', 'podium', ...(banner ? (['banner'] as const) : []), ...(showItems ? list.items.slice(podium.length) : [])];
  const onOpen = others || canOpenAnimal ? openEntry : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-scoreboard">
      <FlatList<Row>
        testID="board-list"
        data={rows}
        keyExtractor={(row) => (typeof row === 'string' ? row : row.id)}
        stickyHeaderIndices={[1]}
        ListHeaderComponent={header}
        renderItem={({ item }) =>
          item === 'controls' ? (
            controls
          ) : item === 'podium' ? (
            podium.length > 0 ? (
              // A new list brings its winners on stage again.
              <Podium key={`${view}-${category}-${herdSize}-${area}-${month}`} entries={podium} kind={kind} markOwn={others} onOpen={onOpen} />
            ) : (
              <View style={{ backgroundColor: art.stage }}>
                <StageEdge />
              </View>
            )
          ) : (
            <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}>
              {item === 'banner' ? banner : <BoardRow entry={item} kind={kind} markOwn={others} onOpen={onOpen} />}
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
      {ownBest ? <OwnPlaceBar entry={ownBest} kind={kind} onOpen={onOpen} /> : null}

      {summary ? (
        <>
          <BadgeSheet visible={badgesOpen} badges={badges} streakDays={summary.streakDays} onClose={() => setBadgesOpen(false)} />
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
      <ProfileSheet target={profile} onClose={() => setProfile(null)} />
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
