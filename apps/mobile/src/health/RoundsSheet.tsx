/** Protocol rounds (T4-S3): what is due first. Finished rounds are a separate server query. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { RoundSheet } from './RoundSheet.tsx';
import { byUrgency, needsAttention, parseRounds, ROUND_FILTERS, type Round, type RoundFilter } from './rounds-model.ts';

export interface RoundsSheetProps {
  visible: boolean;
  onClose: () => void;
  onChanged: () => void;
  onNotice: (message: string) => void;
}

export function RoundsSheet({ visible, onClose, onChanged, onNotice }: RoundsSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens, colors } = useTheme();
  const { client } = useAuth();

  const [filter, setFilter] = useState<RoundFilter>('needs');
  const [rounds, setRounds] = useState<Round[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const seq = useRef(0);
  const status = filter === 'finished' ? 'FINISHED' : 'RUNNING';

  const load = useCallback(async () => {
    const run = (seq.current += 1);
    setFailed(false);
    try {
      const res = await client.get<unknown>('/health/rounds', { query: { status, limit: 100 } });
      if (run === seq.current) setRounds(parseRounds(res.data));
    } catch {
      if (run === seq.current) setFailed(true);
    }
  }, [client, status]);

  useEffect(() => {
    if (!visible) return;
    setRounds(null);
    void load();
  }, [visible, load]);

  const shown =
    rounds === null
      ? []
      : filter === 'finished'
        ? rounds
        : rounds.filter((r) => needsAttention(r) === (filter === 'needs')).sort(byUrgency);

  return (
    <>
      <HealthSheetFrame visible={visible} title={t('health.rounds.title')} onClose={onClose} testID="health-rounds">
        <ChipGroup accessibilityLabel={t('health.rounds.title')}>
          {ROUND_FILTERS.map((f) => (
            <Chip key={f} label={t(`health.rounds.filter.${f}`)} selected={filter === f} onPress={() => setFilter(f)} testID={`health-rounds-filter-${f}`} />
          ))}
        </ChipGroup>
        {failed ? (
          <ErrorState kind="generic" onRetry={() => void load()} testID="health-rounds-error" />
        ) : rounds === null ? (
          <ActivityIndicator color={colors.primary} testID="health-rounds-loading" />
        ) : shown.length === 0 ? (
          <EmptyState title={t('health.rounds.empty')} testID="health-rounds-empty" />
        ) : (
          shown.map((r) => {
            const meta = t('health.rounds.meta', {
              date: format.dateSafe(Date.parse(r.startDate)),
              animals: format.numberSafe(r.animals),
              done: format.numberSafe(r.done),
              total: format.numberSafe(r.total),
            });
            const late = r.overdue > 0 ? t('health.rounds.late', { count: format.numberSafe(r.overdue) }) : null;
            const today = r.dueToday > 0 ? t('health.rounds.dueToday', { count: format.numberSafe(r.dueToday) }) : null;
            const next = !needsAttention(r) && r.nextDue ? t('health.rounds.next', { date: format.dateSafe(Date.parse(r.nextDue)) }) : null;
            return (
              <PressableSurface
                key={r.key}
                accessibilityRole="button"
                // The badges are their own nodes on Android, so the card says everything itself.
                accessibilityLabel={[r.planName, meta, late, today, next].filter(Boolean).join(', ')}
                pressedStyle="overlay"
                onPress={() => setOpen(r.key)}
                testID={`health-round-${r.key}`}
                style={{ borderRadius: tokens.radius.md }}
              >
                <Card>
                  <View style={{ gap: tokens.spacing.xs }}>
                    <Text role="label">{r.planName}</Text>
                    <Text role="caption" color="mutedForeground">
                      {meta}
                    </Text>
                    {late ? <StatusBadge tone="destructive" label={late} /> : null}
                    {today ? <StatusBadge tone="warning" label={today} /> : null}
                    {next ? (
                      <Text role="caption" color="mutedForeground">
                        {next}
                      </Text>
                    ) : null}
                  </View>
                </Card>
              </PressableSurface>
            );
          })
        )}
      </HealthSheetFrame>
      <RoundSheet
        roundKey={open}
        onClose={() => setOpen(null)}
        onChanged={() => {
          void load();
          onChanged();
        }}
        onNotice={onNotice}
      />
    </>
  );
}
