/**
 * "Medicine work": courses (one application of a plan, the server's "round") and steps that belong to no course,
 * grouped Late / Today / Later. Finished courses are a filter. A course opens straight into its sheet.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import { NetworkError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { CourseSheet } from './CourseSheet.tsx';
import { appendNew, farmDaysBetween } from './health-model.ts';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { OPEN_STATUSES, bucketOf, isDue, parseLooseStep, parseRounds, type Bucket, type LooseStep, type Round } from './rounds-model.ts';
import { StepSheet, type StepTarget } from './StepSheet.tsx';
import type { TabView } from './tab-view.ts';

const LOOSE_PAGES = 5;
const BUCKETS: readonly Bucket[] = ['late', 'today', 'later'];
const FILTERS = ['running', 'finished'] as const;
type Filter = (typeof FILTERS)[number];

type Item =
  | { key: string; header: Bucket | 'finished' }
  | { key: string; round: Round }
  | { key: string; step: LooseStep; state: 'overdue' | 'today' | 'upcoming' };

function looseState(step: LooseStep, now: number): 'overdue' | 'today' | 'upcoming' {
  const passed = farmDaysBetween(step.dueDate, now);
  if (step.status === 'OVERDUE' || passed > 0) return 'overdue';
  return passed === 0 ? 'today' : 'upcoming';
}

const BUCKET_OF_STATE = { overdue: 'late', today: 'today', upcoming: 'later' } as const;

export function useWorkTab({ active, onChanged, notice }: { active: boolean; onChanged: () => void; notice: (message: string) => void }): TabView {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client, permissions } = useAuth();

  const [filter, setFilter] = useState<Filter>('running');
  const [filterOpen, setFilterOpen] = useState(false);
  const [rounds, setRounds] = useState<Round[] | null>(null);
  const [loose, setLoose] = useState<LooseStep[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState<'network' | 'generic' | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [course, setCourse] = useState<string | null>(null);
  const [step, setStep] = useState<StepTarget | null>(null);
  const seq = useRef(0);
  // The cursor already asked for. A ref: the list calls `loadMore` again before the state below has rendered.
  const asked = useRef<string | null>(null);

  const canRecord = can(permissions, 'healthcare.log-treatment');
  const canManage = can(permissions, 'healthcare.update');

  const fetchRounds = useCallback(
    async (cursor: string | null) => {
      const query = filter === 'finished' ? { status: 'FINISHED' } : { status: 'RUNNING', sort: 'urgency' };
      const res = await client.get<unknown>('/health/rounds', { query: { ...query, limit: 50, ...(cursor ? { cursor } : {}) } });
      const meta = (res.meta ?? {}) as { hasNextPage?: boolean; endCursor?: string | null };
      return { rounds: parseRounds(res.data), next: meta.hasNextPage && meta.endCursor ? meta.endCursor : null };
    },
    [client, filter],
  );

  const fetchLoose = useCallback(async (): Promise<LooseStep[]> => {
    if (filter === 'finished') return [];
    const found: LooseStep[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < LOOSE_PAGES; page += 1) {
      const res: { data: unknown; meta?: unknown } = await client.get<unknown>('/health/tasks', {
        query: { noPlan: 'true', statuses: OPEN_STATUSES, sortBy: 'due', sortOrder: 'asc', limit: 100, ...(cursor ? { cursor } : {}) },
      });
      if (Array.isArray(res.data)) found.push(...res.data.map(parseLooseStep));
      const meta = (res.meta ?? {}) as { hasNextPage?: boolean; endCursor?: string | null };
      cursor = meta.hasNextPage ? (meta.endCursor ?? null) : null;
      if (!cursor) break;
    }
    return found;
  }, [client, filter]);

  const load = useCallback(async () => {
    const run = (seq.current += 1);
    setFailed(null);
    setMoreFailed(false);
    asked.current = null;
    try {
      const [page, steps] = await Promise.all([fetchRounds(null), fetchLoose()]);
      if (run !== seq.current) return;
      asked.current = null;
      setRounds(page.rounds);
      setNext(page.next);
      setLoose(steps);
    } catch (error) {
      // A failed reload keeps what is on screen; only a first load shows the error.
      if (run === seq.current) setFailed(error instanceof NetworkError ? 'network' : 'generic');
    } finally {
      if (run === seq.current) {
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, [fetchRounds, fetchLoose]);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const loadMore = async () => {
    if (!next || asked.current === next || refreshing) return;
    asked.current = next;
    const run = seq.current;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const page = await fetchRounds(next);
      if (run !== seq.current) return;
      setRounds((prev) => appendNew(prev ?? [], page.rounds, (r) => r.key));
      setNext(page.next);
    } catch {
      if (run === seq.current) {
        asked.current = null;
        setMoreFailed(true);
      }
    } finally {
      if (run === seq.current) setLoadingMore(false);
    }
  };

  const changed = () => {
    void load();
    onChanged();
  };

  const pick = (value: Filter) => {
    setFilterOpen(false);
    if (value === filter) return;
    setRounds(null);
    setLoose([]);
    setNext(null);
    setFilter(value);
  };

  const now = Date.now();
  let items: Item[] = [];
  if (rounds && filter === 'finished') items = rounds.length ? [{ key: 'h-finished', header: 'finished' }, ...rounds.map((r) => ({ key: r.key, round: r }))] : [];
  else if (rounds) {
    const steps = loose.map((s) => ({ key: s.id, step: s, state: looseState(s, now) }));
    items = BUCKETS.flatMap((bucket) => {
      const rows: Item[] = [
        ...rounds.filter((r) => bucketOf(r) === bucket).map((r) => ({ key: r.key, round: r })),
        ...steps.filter((s) => BUCKET_OF_STATE[s.state] === bucket),
      ];
      return rows.length ? [{ key: `h-${bucket}`, header: bucket }, ...rows] : [];
    });
  }

  const courseCard = (r: Round) => {
    const meta = t('health.rounds.meta', {
      date: format.dateSafe(Date.parse(r.startDate)),
      animals: format.numberSafe(r.animals),
      done: format.numberSafe(r.done),
      total: format.numberSafe(r.total),
    });
    const late = r.overdue > 0 ? t('health.rounds.late', { count: format.numberSafe(r.overdue) }) : null;
    const today = r.dueToday > 0 ? t('health.rounds.dueToday', { count: format.numberSafe(r.dueToday) }) : null;
    const nextDue = !late && !today && r.nextDue ? t('health.rounds.next', { date: format.dateSafe(Date.parse(r.nextDue)) }) : null;
    return (
      <PressableSurface
        accessibilityRole="button"
        // The badges are their own nodes on Android, so the card says everything itself.
        accessibilityLabel={[r.planName, meta, late, today, nextDue].filter(Boolean).join(', ')}
        pressedStyle="overlay"
        onPress={() => setCourse(r.key)}
        testID={`health-round-${r.key}`}
        style={{ borderRadius: tokens.radius.md }}
      >
        <Card>
          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" weight="semibold">
              {r.planName}
            </Text>
            <Text role="caption" color="mutedForeground">
              {meta}
            </Text>
            {late ? <StatusBadge tone="destructive" label={late} /> : null}
            {today ? <StatusBadge tone="warning" label={today} /> : null}
            {nextDue ? (
              <Text role="caption" color="mutedForeground">
                {nextDue}
              </Text>
            ) : null}
          </View>
        </Card>
      </PressableSurface>
    );
  };

  const stepCard = (item: LooseStep, state: 'overdue' | 'today' | 'upcoming') => {
    const date = format.dateSafe(Date.parse(item.dueDate));
    const label = t(`health.round.state.${state}`);
    const card = (
      <Card>
        <View style={{ gap: tokens.spacing.xs }}>
          <Text role="label" weight="semibold">
            {item.title}
          </Text>
          <Text role="caption" color="mutedForeground">
            {`${item.animal} · ${date}`}
          </Text>
          <StatusBadge tone={state === 'overdue' ? 'destructive' : state === 'today' ? 'warning' : 'info'} label={label} />
        </View>
      </Card>
    );
    return (canRecord && isDue(state)) || canManage ? (
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={[item.title, item.animal, date, label].join(', ')}
        pressedStyle="overlay"
        onPress={() => setStep({ planId: null, animal: item.animal, cell: { taskId: item.id, state, title: item.title, dueDate: item.dueDate } })}
        testID={`health-loose-${item.id}`}
        style={{ borderRadius: tokens.radius.md }}
      >
        {card}
      </PressableSurface>
    ) : (
      <View accessible testID={`health-loose-${item.id}`}>
        {card}
      </View>
    );
  };

  let empty: ReactNode = null;
  if (rounds === null) {
    empty = failed ? (
      <ErrorState kind={failed} message={failed === 'network' ? t('health.work.offline') : undefined} onRetry={changed} testID="health-work-error" />
    ) : (
      <View style={{ paddingHorizontal: tokens.spacing.md }} testID="health-work-loading">
        <SkeletonList rows={4} variant="card" />
      </View>
    );
  } else if (items.length === 0) {
    empty = <EmptyState title={t(filter === 'finished' ? 'health.work.emptyFinished' : 'health.work.empty')} testID="health-work-empty" />;
  }

  const body = (
    <FlatList
      testID="health-work-list"
      data={items}
      keyExtractor={(item) => item.key}
      renderItem={({ item }) => (
        <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}>
          {'header' in item ? (
            <Text role="label" weight="semibold" color={item.header === 'late' ? 'destructiveText' : 'foreground'} accessibilityRole="header">
              {t(item.header === 'finished' ? 'health.work.filter.finished' : `health.work.${item.header}`)}
            </Text>
          ) : 'round' in item ? (
            courseCard(item.round)
          ) : (
            stepCard(item.step, item.state)
          )}
        </View>
      )}
      ListFooterComponent={
        empty ? (
          <>{empty}</>
        ) : loadingMore ? (
          <ActivityIndicator color={colors.primary} testID="health-work-loading-more" accessibilityLabel={t('a11y.loading')} />
        ) : moreFailed ? (
          <View style={{ alignItems: 'center', gap: tokens.spacing.xs, padding: tokens.spacing.md }}>
            <Text role="caption" color="destructiveText">
              {t('health.work.loadMoreFailed')}
            </Text>
            <Button label={t('common.retry')} variant="secondary" fullWidth={false} onPress={() => void loadMore()} testID="health-work-more-retry" />
          </View>
        ) : undefined
      }
      ListFooterComponentStyle={{ flexGrow: 1 }}
      onEndReached={() => {
        if (!moreFailed) void loadMore();
      }}
      onEndReachedThreshold={0.6}
      contentContainerStyle={{ paddingTop: tokens.spacing.md, paddingBottom: tokens.spacing.md, flexGrow: 1 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            changed();
          }}
          tintColor={colors.primary}
        />
      }
    />
  );

  const sheets = (
    <>
      <HealthSheetFrame visible={filterOpen} title={t('health.work.filter.open')} onClose={() => setFilterOpen(false)} testID="health-work-filters">
        <ChipGroup accessibilityLabel={t('health.work.filter.label')}>
          {FILTERS.map((value) => (
            <Chip key={value} label={t(`health.work.filter.${value}`)} selected={filter === value} onPress={() => pick(value)} testID={`health-work-filter-${value}`} />
          ))}
        </ChipGroup>
      </HealthSheetFrame>
      <CourseSheet roundKey={course} onClose={() => setCourse(null)} onChanged={changed} onNotice={notice} />
      <StepSheet
        target={step}
        canRecord={canRecord}
        canManage={canManage}
        onClose={() => setStep(null)}
        onDone={(message) => {
          setStep(null);
          notice(message);
          changed();
        }}
      />
    </>
  );

  return {
    toolbar: {
      actions: [
        {
          icon: 'filter',
          label: t('health.work.filter.open'),
          testID: 'health-work-filter',
          onPress: () => setFilterOpen(true),
          active: filter === 'finished',
        },
      ],
    },
    body,
    sheets,
  };
}
