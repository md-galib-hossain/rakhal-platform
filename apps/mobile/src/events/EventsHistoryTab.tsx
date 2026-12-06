import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useSafeFocusEffect, useSync } from '../offline/SyncProvider.tsx';
import { EventKindIcon } from '../cattle/CattleIcons.tsx';
import { TimelineEventDetailSheet } from '../cattle/workspace/TimelineEventDetailSheet.tsx';
import { Button } from '../components/actions/Button.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  eventTypeLabelKey,
  farmEventToTimelineItem,
  parseFarmEventsPage,
  type EventGroupKey,
  type FarmEventItem,
} from './events-model.ts';

type HistoryGroupFilter = 'ALL' | EventGroupKey;

const HISTORY_FILTERS: readonly { key: HistoryGroupFilter; labelKey: Parameters<ReturnType<typeof useLocale>['t']>[0] }[] = [
  { key: 'ALL', labelKey: 'events.group.all' },
  { key: 'REPRODUCTION', labelKey: 'events.group.reproduction' },
  { key: 'HEALTH', labelKey: 'events.group.health' },
  { key: 'GROWTH', labelKey: 'events.group.growth' },
  { key: 'MOVEMENT', labelKey: 'events.group.movement' },
  { key: 'OTHER', labelKey: 'events.group.other' },
];

export function EventsHistoryTab({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { client } = useAuth();
  const { versions: syncVersions } = useSync();
  const lastSeenEventsRef = useRef(syncVersions.events);

  const [groupFilter, setGroupFilter] = useState<HistoryGroupFilter>('ALL');
  const [items, setItems] = useState<FarmEventItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<boolean>(false);
  // Detail sheet (per-event). Stays mounted with event=null when closed.
  const [selectedEvent, setSelectedEvent] = useState<FarmEventItem | null>(null);
  // CUSTOM type id -> name, resolved once per screen lifetime.
  const [customTypeNames, setCustomTypeNames] = useState<Record<string, string>>({});
  const customTypesFetchedRef = useRef(false);

  const requestSeq = useRef(0);

  // Fetch /animal-events/custom-types once (best effort) when the loaded page
  // contains CUSTOM rows, so the sheet can title them with the real name.
  const maybeFetchCustomTypeNames = useCallback(
    async (page: FarmEventItem[]) => {
      if (customTypesFetchedRef.current) return;
      const needsNames = page.some((item) => item.type === 'CUSTOM' && item.customTypeId);
      if (!needsNames) return;
      customTypesFetchedRef.current = true;
      try {
        const res = await client.get<unknown>('/animal-events/custom-types');
        const rows = Array.isArray(res.data) ? res.data : [];
        const map: Record<string, string> = {};
        for (const row of rows) {
          if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
          const rec = row as Record<string, unknown>;
          if (typeof rec.id !== 'string' || typeof rec.name !== 'string') continue;
          map[rec.id] = rec.name;
        }
        setCustomTypeNames(map);
      } catch {
        // Stay empty: CUSTOM rows fall back to the humanized type label.
      }
    },
    [client],
  );

  const loadPage = useCallback(
    async (opts: { cursor?: string | null; append?: boolean; isRefresh?: boolean } = {}) => {
      const seq = (requestSeq.current += 1);
      if (opts.append) {
        setLoadingMore(true);
      } else if (opts.isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(false);

      try {
        const params = new URLSearchParams();
        params.set('limit', '30');
        if (groupFilter !== 'ALL') {
          params.set('group', groupFilter);
        }
        if (opts.cursor) {
          params.set('cursor', opts.cursor);
        }
        const res = await client.get<unknown>(`/animal-events?${params.toString()}`);
        if (seq !== requestSeq.current) return;
        // The API client unwraps the envelope: res.data is the flat items array,
        // res.meta is a sibling carrying endCursor / hasNextPage.
        const page = parseFarmEventsPage(res.data, res.meta);
        setItems((prev) => (opts.append ? [...prev, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
        await maybeFetchCustomTypeNames(page.items);
      } catch {
        if (seq !== requestSeq.current) return;
        if (!opts.append) {
          setError(true);
        }
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    [client, groupFilter, maybeFetchCustomTypeNames],
  );

  useEffect(() => {
    void loadPage();
  }, [loadPage, refreshSignal]);

  useSafeFocusEffect(
    useCallback(() => {
      if (syncVersions.events !== lastSeenEventsRef.current) {
        lastSeenEventsRef.current = syncVersions.events;
        void loadPage({ isRefresh: true });
      }
    }, [syncVersions.events, loadPage]),
  );

  const handleLoadMore = () => {
    if (!hasMore || !nextCursor || loadingMore) return;
    void loadPage({ cursor: nextCursor, append: true });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="events-history-tab">
      {/* Group Filter Chips */}
      <View
        style={{
          backgroundColor: colors.card,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          paddingVertical: tokens.spacing.xs,
        }}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: tokens.spacing.md,
            gap: tokens.spacing.xs,
          }}
        >
          {HISTORY_FILTERS.map((f) => {
            const active = groupFilter === f.key;
            return (
              <PressableSurface
                key={f.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                pressedStyle="overlay"
                onPress={() => setGroupFilter(f.key)}
                testID={`events-history-filter-${f.key}`}
                style={{
                  paddingHorizontal: tokens.spacing.md,
                  paddingVertical: tokens.spacing.xs,
                  minHeight: 38,
                  borderRadius: tokens.radius.full,
                  borderWidth: 1,
                  borderColor: active ? colors.primaryEdge : colors.border,
                  backgroundColor: active ? colors.successTint : colors.card,
                  justifyContent: 'center',
                }}
              >
                <Text
                  role="caption"
                  weight={active ? 'semibold' : 'regular'}
                  color={active ? 'primaryText' : 'foreground'}
                >
                  {t(f.labelKey)}
                </Text>
              </PressableSurface>
            );
          })}
        </ScrollView>
      </View>

      {error && items.length === 0 ? (
        <ErrorState
          kind="network"
          onRetry={() => void loadPage()}
          testID="events-history-error"
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.sm,
            flexGrow: 1,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadPage({ isRefresh: true })}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            loading ? (
              <View style={{ paddingVertical: tokens.spacing.xxl, alignItems: 'center' }}>
                <Text role="body" color="mutedForeground">
                  {t('events.history.loading')}
                </Text>
              </View>
            ) : (
              <EmptyState
                icon="info"
                title={t('events.history.emptyTitle')}
                description={t('events.history.emptyDesc')}
                testID="events-history-empty"
              />
            )
          }
          ListFooterComponent={
            hasMore ? (
              <View style={{ paddingTop: tokens.spacing.sm }}>
                <Button
                  label={loadingMore ? t('events.history.loading') : t('events.history.loadMore')}
                  variant="secondary"
                  size="md"
                  loading={loadingMore}
                  onPress={handleLoadMore}
                  testID="events-history-load-more"
                />
              </View>
            ) : undefined
          }
          renderItem={({ item }) => {
            const cowMeta = [item.cattleTag, item.cattleName, item.shedName]
              .filter(Boolean)
              .join(' · ');
            return (
              <PressableSurface
                accessibilityRole="button"
                pressedStyle="overlay"
                onPress={() => setSelectedEvent(item)}
                testID={`events-history-row-${item.id}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: tokens.spacing.md,
                  padding: tokens.spacing.md,
                  borderRadius: tokens.radius.lg,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  minHeight: tokens.touchTarget.primary,
                }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: tokens.radius.full,
                    backgroundColor: colors.muted,
                    borderWidth: 1,
                    borderColor: colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <EventKindIcon
                    kind={item.type}
                    group={item.group}
                    size={18}
                    color={colors.foreground}
                  />
                </View>

                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
                    <Text role="label" weight="semibold" color="foreground" style={{ flexShrink: 1 }}>
                      {t(eventTypeLabelKey(item.type))}
                    </Text>
                    {item.status === 'VOIDED' ? (
                      <StatusBadge tone="neutral" label={t('events.history.voided')} />
                    ) : null}
                  </View>
                  <Text role="caption" color="foreground">
                    {cowMeta}
                  </Text>
                  <Text role="caption" color="mutedForeground">
                    {format.dateTimeSafe(new Date(item.eventAt))}
                  </Text>
                  {item.notes ? (
                    <Text role="caption" color="mutedForeground" numberOfLines={1}>
                      {item.notes}
                    </Text>
                  ) : null}
                </View>
              </PressableSurface>
            );
          }}
        />
      )}

      <TimelineEventDetailSheet
        event={
          selectedEvent
            ? farmEventToTimelineItem(
                selectedEvent,
                selectedEvent.customTypeId
                  ? customTypeNames[selectedEvent.customTypeId] ?? null
                  : null,
              )
            : null
        }
        animalLabel={
          selectedEvent
            ? [selectedEvent.cattleTag, selectedEvent.cattleName, selectedEvent.shedName]
                .filter(Boolean)
                .join(' · ')
            : null
        }
        onOpenAnimal={
          selectedEvent
            ? () => router.push(`/cattle/${encodeURIComponent(selectedEvent.cattleId)}`)
            : undefined
        }
        onClose={() => setSelectedEvent(null)}
      />
    </View>
  );
}
