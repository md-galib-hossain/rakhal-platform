/**
 * Help & feedback (T-20261231-galib-07), reached from More: the user's own tickets, newest first, and the way to send
 * one. A hidden tab, so the app header and bottom bar come from the tab shell. Online only. Any farm member may use it.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { usePagedList } from '../formulator/usePagedList.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { SendFeedbackSheet } from './SendFeedbackSheet.tsx';
import { PAGE_SIZE, categoryKey, parseTicketPage, statusKey, statusTone, type Ticket } from './support-model.ts';
import { TicketSheet } from './TicketSheet.tsx';

export interface SupportScreenProps {
  /** From `/support?ticket=<id>` (a notification). */
  ticketId?: string;
}

export function SupportScreen({ ticketId }: SupportScreenProps) {
  const { farmId } = useAuth();
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();

  // The farm is in the token, not the query: it is a dependency so a farm switch reloads the list.
  const buildQuery = useCallback((cursor: string | null) => ({ limit: PAGE_SIZE, cursor }), [farmId]);
  const list = usePagedList({ path: '/feedback', buildQuery, parse: parseTicketPage });
  const { refresh } = list;

  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState<{ id: string | null; visible: boolean; opening: number }>({
    id: null,
    visible: false,
    opening: 0,
  });
  const show = useCallback((id: string) => setOpen((o) => ({ id, visible: true, opening: o.opening + 1 })), []);

  useEffect(() => {
    if (!ticketId) return;
    setSending(false);
    show(ticketId);
    refresh();
    // Used once: the same notification tapped again must open the ticket again.
    router.setParams({ ticket: undefined });
  }, [ticketId, show]);

  // A tab stays mounted, so coming back reads the statuses again. Not past page one: it would drop the loaded pages.
  const loaded = useRef(0);
  loaded.current = list.items.length;
  useFocusEffect(
    useCallback(() => {
      if (loaded.current > 0 && loaded.current <= PAGE_SIZE) refresh();
    }, [refresh]),
  );

  // A fast fling calls this again before React renders: one request per loaded set of rows.
  const asked = useRef<Ticket[] | null>(null);
  const loadOnScroll = () => {
    if (list.status !== 'ready' || !list.hasMore || list.moreFailed || list.refreshing) return;
    if (asked.current === list.items) return;
    asked.current = list.items;
    list.loadMore();
  };

  const empty =
    list.status === 'loading' ? (
      <SkeletonList rows={4} />
    ) : list.status === 'error' ? (
      <ErrorState onRetry={list.reload} testID="support-error" />
    ) : (
      <EmptyState title={t('support.empty')} description={t('support.emptyHint')} testID="support-empty" />
    );

  const footer =
    list.status === 'ready' && (list.loadingMore || list.moreFailed) ? (
      <View style={{ paddingVertical: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}>
        {list.loadingMore ? (
          <ActivityIndicator color={colors.primary} accessibilityLabel={t('a11y.loading')} testID="support-loading-more" />
        ) : (
          <>
            <Text role="caption" color="destructiveText">
              {t('support.moreFailed')}
            </Text>
            <Button
              label={t('common.retry')}
              variant="secondary"
              size="md"
              fullWidth={false}
              onPress={list.loadMore}
              testID="support-more-retry"
            />
          </>
        )}
      </View>
    ) : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-support">
      <FlatList
        testID="support-list"
        data={list.items}
        keyExtractor={(ticket) => ticket.id}
        contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.sm, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={refresh} tintColor={colors.primary} />}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        onEndReached={loadOnScroll}
        onEndReachedThreshold={0.6}
        renderItem={({ item }) => {
          const category = t(categoryKey(item.category));
          const status = t(statusKey(item.status));
          const date = format.dateSafe(new Date(item.createdAt));
          return (
            <PressableSurface
              accessibilityRole="button"
              accessibilityLabel={`${item.code}, ${category}, ${status}, ${date}`}
              pressedStyle="overlay"
              onPress={() => show(item.id)}
              testID={`support-ticket-${item.id}`}
              style={{
                gap: tokens.spacing.xs,
                padding: tokens.spacing.md,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: tokens.radius.lg,
                backgroundColor: colors.card,
              }}
            >
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.sm }}>
                <Text role="label" color="foreground" style={{ flexGrow: 1 }}>
                  {item.code}
                </Text>
                <StatusBadge tone={statusTone(item.status)} label={status} singleLine />
              </View>
              <Text role="body" color="foreground" numberOfLines={2}>
                {item.message}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
                <Text role="caption" color="mutedForeground" style={{ flexGrow: 1, flexShrink: 1 }}>
                  {category}
                </Text>
                <Text role="caption" color="mutedForeground">
                  {date}
                </Text>
              </View>
            </PressableSurface>
          );
        }}
      />

      <View style={{ padding: tokens.spacing.md, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Button label={t('support.send.title')} onPress={() => setSending(true)} testID="support-send" />
      </View>

      <SendFeedbackSheet
        visible={sending}
        onClose={() => setSending(false)}
        onSent={refresh}
        onTrack={(id) => {
          setSending(false);
          show(id);
        }}
      />
      <TicketSheet
        visible={open.visible}
        ticketId={open.id}
        opening={open.opening}
        onClose={() => {
          setOpen((o) => ({ ...o, visible: false }));
          // The ticket just read may have moved on since the list was loaded.
          if (loaded.current <= PAGE_SIZE) refresh();
        }}
      />
    </View>
  );
}
