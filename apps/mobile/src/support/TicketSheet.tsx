/** One ticket: where it stands (timeline with the team's replies), what was written and the screenshot. */
import { ApiError } from '@rakhal/api-client';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useAuth } from '../auth/AuthProvider.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { PurchasingSheetFrame } from '../purchasing/PurchasingSheetFrame.tsx';
import { categoryKey, parseTicketDetail, statusKey, statusTone, timeline, type TicketDetail } from './support-model.ts';
import { SkeletonList } from '../components/display/Skeleton.tsx';

export interface TicketSheetProps {
  visible: boolean;
  /** Kept while closing, so the content stays through the animation. */
  ticketId: string | null;
  /** Changes on every opening: the same ticket is read again (a reply may have arrived). */
  opening: number;
  onClose: () => void;
}

type Load = { kind: 'loading' } | { kind: 'error' | 'missing' } | { kind: 'ready'; ticket: TicketDetail };

export function TicketSheet({ visible, ticketId, opening, onClose }: TicketSheetProps) {
  const { client } = useAuth();
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (ticketId === null) return;
    let cancelled = false;
    setLoad({ kind: 'loading' });
    void client
      .get<unknown>(`/feedback/${encodeURIComponent(ticketId)}`)
      .then((res) => {
        const ticket = parseTicketDetail(res.data);
        if (!cancelled) setLoad(ticket ? { kind: 'ready', ticket } : { kind: 'error' });
      })
      .catch((cause: unknown) => {
        if (!cancelled) setLoad({ kind: cause instanceof ApiError && cause.status === 404 ? 'missing' : 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [client, ticketId, opening, attempt]);

  const ticket = load.kind === 'ready' ? load.ticket : null;
  const when = (iso: string) => format.dateTimeSafe(new Date(iso));

  return (
    <PurchasingSheetFrame
      visible={visible}
      title={ticket ? ticket.code : t('support.ticket.title')}
      subtitle={ticket ? t(categoryKey(ticket.category)) : undefined}
      onClose={onClose}
      testID="support-ticket-sheet"
    >
      {load.kind === 'loading' ? (
        <View testID="support-ticket-loading">
          <SkeletonList rows={4} />
        </View>
      ) : load.kind === 'error' ? (
        <ErrorState onRetry={() => setAttempt((n) => n + 1)} testID="support-ticket-error" />
      ) : load.kind === 'missing' ? (
        <EmptyState title={t('support.ticket.missing')} testID="support-ticket-missing" />
      ) : ticket ? (
        <>
          <StatusBadge tone={statusTone(ticket.status)} label={t(statusKey(ticket.status))} testID="support-ticket-status" />

          <View testID="support-timeline">
            {timeline(ticket).map((step, i, steps) => {
              const done = step.at !== null;
              return (
                <View key={step.key} testID={`support-step-${step.key}`} style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
                  {/* Filled dot = happened, ring = still ahead; the words say the same. */}
                  <View style={{ alignItems: 'center', width: 14 }} importantForAccessibility="no-hide-descendants">
                    <View
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: 7,
                        borderWidth: 2,
                        borderColor: done ? colors.primary : colors.inputBorder,
                        backgroundColor: done ? colors.primary : 'transparent',
                        marginTop: 3,
                      }}
                    />
                    {i < steps.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: colors.border }} /> : null}
                  </View>
                  <View style={{ flex: 1, gap: 2, paddingBottom: tokens.spacing.md }}>
                    <Text role="label" color={done ? 'popoverForeground' : 'mutedForeground'}>
                      {t(step.labelKey)}
                    </Text>
                    <Text role="caption" color="mutedForeground">
                      {step.at === null ? t('support.step.pending') : when(step.at)}
                    </Text>
                    {step.reply ? (
                      <View
                        style={{
                          gap: 2,
                          marginTop: tokens.spacing.xs,
                          padding: tokens.spacing.sm,
                          borderWidth: 1,
                          borderColor: colors.border,
                          borderRadius: tokens.radius.md,
                          backgroundColor: colors.successTint,
                        }}
                      >
                        <Text role="caption" weight="semibold" color="foreground">
                          {t('support.team')}
                        </Text>
                        <Text role="body" color="foreground">
                          {step.reply}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="mutedForeground">
              {t('support.ticket.yourMessage')}
            </Text>
            <Text role="body" color="popoverForeground">
              {ticket.message}
            </Text>
          </View>

          {ticket.screenshot ? (
            <Image
              source={{ uri: ticket.screenshot.url }}
              contentFit="contain"
              accessibilityLabel={t('support.screenshot')}
              testID="support-ticket-screenshot"
              style={{
                width: '100%',
                aspectRatio:
                  ticket.screenshot.width && ticket.screenshot.height ? ticket.screenshot.width / ticket.screenshot.height : 1,
                maxHeight: 420,
                borderRadius: tokens.radius.md,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            />
          ) : null}
        </>
      ) : null}
    </PurchasingSheetFrame>
  );
}
