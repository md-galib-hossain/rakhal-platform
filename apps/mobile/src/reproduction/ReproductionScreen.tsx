/**
 * Reproduction (More > Reproduction): the web `/reproduction` page in the mobile list-page format. The four KPI tiles
 * scroll away; one sticky block holds the title, the view chips (Needs attention / Cows / Calving forecast) and the
 * view's own filter chips. Rows are compact cards. A record button opens the animal's existing event form
 * (`/cattle/[id]?record=KEY`), so there is one place that records events. Online only. Gated by `reproduction.read`.
 * The Protocols view lives in `ProtocolsView.tsx`. ADR-007: no shadows.
 */
import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge, type StatusBadgeProps } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { FilterChips, type FilterChipOption } from '../components/forms/FilterChips.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  ACTION_GROUPS,
  COW_FILTERS,
  DAYS_OPEN_DANGER,
  DAYS_OPEN_WARN,
  GROUP_ACTIONS,
  daysFromToday,
  type ActionGroup,
  type ActionRow,
  type AnimalRef,
  type CowFilter,
  type CowRow,
  type ForecastRow,
  type ReproRecordKey,
  type ReproStatus,
} from './reproduction-model.ts';
import { ProtocolsView } from './ProtocolsView.tsx';
import { INSTANCE_TABS, STATUS_KEY, type InstanceTab } from './protocol-model.ts';
import { useReproductionScreen } from './useReproductionScreen.ts';

type ReproView = 'attention' | 'cows' | 'forecast' | 'protocols';

const FOG_HEIGHT = 16;

type Row =
  | { kind: 'controls'; key: string }
  | { kind: 'action'; key: string; row: ActionRow }
  | { kind: 'cow'; key: string; row: CowRow }
  | { kind: 'forecast'; key: string; row: ForecastRow }
  | { kind: 'state'; key: string }
  | { kind: 'protocols'; key: string };

const GROUP_LABEL: Record<ActionGroup, MessageKey> = {
  readyForAi: 'repro.group.readyForAi',
  inHeat: 'repro.group.inHeat',
  pregnancyCheck: 'repro.group.pregnancyCheck',
  calving: 'repro.group.calving',
  dryOff: 'repro.group.dryOff',
};

const FILTER_LABEL: Record<CowFilter, MessageKey> = {
  all: 'repro.filter.all',
  OPEN: 'repro.status.open',
  BRED_AWAITING_CONFIRMATION: 'repro.status.bred',
  PREGNANT: 'repro.status.pregnant',
};

const STATUS_LABEL: Record<ReproStatus, MessageKey> = {
  NOT_ELIGIBLE: 'repro.status.notEligible',
  POSTPARTUM_WAITING: 'repro.status.postpartum',
  OPEN: 'repro.status.open',
  BRED_AWAITING_CONFIRMATION: 'repro.status.bred',
  PREGNANT: 'repro.status.pregnant',
};

const ACTION_LABEL: Record<ReproRecordKey, MessageKey> = {
  HEAT: 'repro.action.returnToHeat',
  SERVICE: 'repro.action.recordAi',
  PREG_CHECK: 'repro.action.recordCheck',
  CALVING: 'repro.action.recordCalving',
  DRY_OFF: 'repro.action.recordDryOff',
};

/**
 * The chips the user picked. The root `<Slot />` unmounts this screen when an animal is opened, so they live outside
 * the component to survive Back.
 */
const remembered: { view: ReproView; group: ActionGroup | null; filter: CowFilter } = {
  view: 'attention',
  group: null,
  filter: 'all',
};

export function forgetReproductionChips() {
  Object.assign(remembered, { view: 'attention', group: null, filter: 'all' });
}

export function ReproductionScreen() {
  return (
    <PermissionGate permission="reproduction.read">
      <ReproductionContent />
    </PermissionGate>
  );
}

function openAnimal(cattleId: string, record?: ReproRecordKey) {
  router.push({ pathname: '/cattle/[id]', params: record ? { id: cattleId, record } : { id: cattleId } });
}

/** "Today" / "Days left: 3" / "Days overdue: 3" for a whole-day distance. */
function useDueText() {
  const { t } = useLocale();
  const format = useFormat();
  return (days: number) => {
    if (days === 0) return t('repro.due.today');
    return days > 0
      ? t('repro.due.in', { days: format.numberSafe(days) })
      : t('repro.due.overdue', { days: format.numberSafe(-days) });
  };
}

function useDateText() {
  const format = useFormat();
  return (iso: string) => format.dateSafe(new Date(iso));
}

interface AnimalCardProps {
  animal: AnimalRef;
  badge?: StatusBadgeProps;
  /** Fact lines under the name. */
  lines: { text: string; alert?: boolean }[];
  actions?: { key: ReproRecordKey; label: string }[];
  testID: string;
}

/** One animal row: the top part opens the animal, the buttons (kept outside it) open the event form. */
function AnimalCard({ animal, badge, lines, actions = [], testID }: AnimalCardProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const title = animal.name ?? animal.tag ?? t('repro.unnamed');
  const tag = animal.name && animal.tag ? animal.tag : null;
  const label = [title, tag, badge?.label, ...lines.map((l) => l.text)].filter(Boolean).join(', ');
  const { fontScale } = useWindowDimensions();
  // One button sits beside the facts to keep rows short; two, or large text, go on their own line.
  const beside = actions.length === 1 && fontScale < 1.3;

  return (
    <View
      testID={testID}
      style={{
        flexDirection: beside ? 'row' : 'column',
        alignItems: beside ? 'center' : 'stretch',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: tokens.radius.md,
        backgroundColor: colors.card,
      }}
    >
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={label}
        pressedStyle="overlay"
        onPress={() => openAnimal(animal.cattleId)}
        testID={`${testID}-open`}
        style={{
          flex: beside ? 1 : undefined,
          gap: 2,
          minHeight: tokens.touchTarget.min,
          paddingHorizontal: tokens.spacing.md,
          paddingVertical: tokens.spacing.sm,
          borderRadius: tokens.radius.md,
        }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <Text role="body" weight="semibold" color="foreground" style={{ flexShrink: 1 }}>
            {tag ? `${title} · ${tag}` : title}
          </Text>
          {badge ? <StatusBadge {...badge} /> : null}
        </View>
        {lines.map((line) => (
          <Text key={line.text} role="caption" color={line.alert ? 'destructiveText' : 'mutedForeground'}>
            {line.text}
          </Text>
        ))}
      </PressableSurface>
      {actions.length > 0 ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: tokens.spacing.xs,
            paddingRight: tokens.spacing.sm,
            paddingLeft: beside ? 0 : tokens.spacing.sm,
            paddingBottom: beside ? 0 : tokens.spacing.sm,
          }}
        >
          {actions.map((action, i) => (
            <Button
              key={action.key}
              label={action.label}
              variant={i === actions.length - 1 ? 'primary' : 'secondary'}
              size="md"
              fullWidth={false}
              onPress={() => openAnimal(animal.cattleId, action.key)}
              testID={`${testID}-${action.key}`}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ActionCard({ row }: { row: ActionRow }) {
  const { t } = useLocale();
  const format = useFormat();
  const { permissions } = useAuth();
  const dueText = useDueText();
  const dateText = useDateText();

  const lines: AnimalCardProps['lines'] = [];
  let badge: StatusBadgeProps | undefined;
  if (row.group === 'readyForAi' && row.days !== null) {
    lines.push({ text: t('repro.fact.daysOpen', { days: format.numberSafe(row.days) }) });
  }
  if (row.group === 'inHeat' && row.date) lines.push({ text: t('repro.fact.heatSeen', { date: dateText(row.date) }) });
  if (row.group === 'pregnancyCheck') {
    if (row.date) lines.push({ text: t('repro.fact.aiOn', { date: dateText(row.date) }) });
    if (row.recheck) badge = { tone: 'info', label: t('repro.badge.recheck') };
  }
  if (row.group === 'calving') {
    if (row.date) lines.push({ text: t('repro.fact.expectedCalving', { date: dateText(row.date) }) });
    if (row.days !== null) {
      badge = { tone: row.days < 0 ? 'destructive' : row.days <= 2 ? 'warning' : 'neutral', label: dueText(row.days) };
    }
  }
  if (row.group === 'dryOff' && row.date) lines.push({ text: t('repro.fact.dryOffTarget', { date: dateText(row.date) }) });

  return (
    <AnimalCard
      animal={row}
      badge={badge}
      lines={lines}
      actions={GROUP_ACTIONS[row.group]
        .filter((a) => can(permissions, a.permission))
        .map((a) => ({ key: a.key, label: t(ACTION_LABEL[a.key]) }))}
      testID={`repro-action-${row.cattleId}`}
    />
  );
}

function statusBadge(status: ReproStatus, label: string): StatusBadgeProps {
  if (status === 'PREGNANT') return { herdState: 'pregnant', label };
  if (status === 'OPEN') return { tone: 'warning', label };
  if (status === 'BRED_AWAITING_CONFIRMATION') return { herdState: 'insemination', label };
  return { tone: 'neutral', label };
}

function CowCard({ row }: { row: CowRow }) {
  const { t } = useLocale();
  const format = useFormat();
  const dueText = useDueText();
  const dateText = useDateText();

  const lines: AnimalCardProps['lines'] = [];
  if (row.status === 'PREGNANT') {
    if (row.daysPregnant !== null) {
      lines.push({ text: t('repro.fact.daysPregnant', { days: format.numberSafe(row.daysPregnant) }) });
    }
    if (row.expectedCalvingDate) {
      const left = daysFromToday(row.expectedCalvingDate);
      const expected = t('repro.fact.expectedCalving', { date: dateText(row.expectedCalvingDate) });
      lines.push({ text: left === null ? expected : `${expected} · ${dueText(left)}`, alert: left !== null && left < 0 });
    }
  } else {
    if (row.daysOpen !== null) {
      lines.push({
        text: t('repro.fact.daysOpen', { days: format.numberSafe(row.daysOpen) }),
        alert: row.status === 'OPEN' && row.daysOpen >= DAYS_OPEN_DANGER,
      });
      if (row.status === 'OPEN' && row.daysOpen >= DAYS_OPEN_WARN) lines.push({ text: t('repro.fact.openTooLong'), alert: true });
    }
    if (row.lastAiDate) lines.push({ text: t('repro.fact.aiOn', { date: dateText(row.lastAiDate) }) });
    if (row.status === 'BRED_AWAITING_CONFIRMATION') {
      lines.push({ text: t(row.pregnancyChecked ? 'repro.fact.checkDone' : 'repro.fact.checkPending') });
    }
  }

  return (
    <AnimalCard
      animal={row}
      badge={row.status ? statusBadge(row.status, t(STATUS_LABEL[row.status])) : undefined}
      lines={lines}
      testID={`repro-cow-${row.cattleId}`}
    />
  );
}

function ForecastCard({ row }: { row: ForecastRow }) {
  const { t } = useLocale();
  const dueText = useDueText();
  const dateText = useDateText();
  return (
    <AnimalCard
      animal={row}
      badge={
        row.daysLeft === null
          ? undefined
          : { tone: row.daysLeft < 0 ? 'destructive' : row.daysLeft <= 7 ? 'warning' : 'neutral', label: dueText(row.daysLeft) }
      }
      lines={row.date ? [{ text: t('repro.fact.expectedCalving', { date: dateText(row.date) }) }] : []}
      testID={`repro-forecast-${row.cattleId}`}
    />
  );
}

function KpiTile({ label, value, suffix, testID }: { label: string; value: number | null; suffix: (n: string) => string; testID: string }) {
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const { fontScale } = useWindowDimensions();
  const show = (n: number) => suffix(format.numberSafe(n));
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${label}, ${value === null ? '–' : show(value)}`}
      style={{
        width: fontScale >= 1.3 ? '100%' : '48%',
        flexGrow: 1,
        minHeight: 64,
        padding: tokens.spacing.sm,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      <Text role="caption" color="mutedForeground" style={{ fontWeight: '600' }}>
        {label}
      </Text>
      {value === null ? (
        <Text role="title" color="foreground" style={{ fontWeight: '800' }} testID={`${testID}-value`}>
          –
        </Text>
      ) : (
        <AnimatedNumber
          role="title"
          color="foreground"
          style={{ fontWeight: '800' }}
          value={value}
          digits={0}
          format={show}
          fromZero
          testID={`${testID}-value`}
        />
      )}
    </View>
  );
}

function ReproductionContent() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();

  const [view, setView] = useState<ReproView>(remembered.view);
  const [pickedGroup, setPickedGroup] = useState<ActionGroup | null>(remembered.group);
  const [filter, setFilter] = useState<CowFilter>(remembered.filter);
  Object.assign(remembered, { view, group: pickedGroup, filter });
  const data = useReproductionScreen(filter);
  const [pulls, setPulls] = useState(0);
  const [protocolTab, setProtocolTab] = useState<InstanceTab>('active');
  const { dashboard } = data;

  // Until the user picks one, show the first group that has work.
  const group = pickedGroup ?? ACTION_GROUPS.find((g) => (dashboard?.actions[g].length ?? 0) > 0) ?? 'readyForAi';
  const attentionTotal = dashboard ? ACTION_GROUPS.reduce((n, g) => n + dashboard.actions[g].length, 0) : 0;
  const status = view === 'cows' ? data.cowsStatus : data.dashboardStatus;

  const rows = useMemo<Row[]>(() => {
    let body: Row[] = [];
    if (view === 'protocols') {
      body = [{ kind: 'protocols', key: 'protocols' }];
    } else if (view === 'cows') {
      body = data.cowsStatus === 'ready' ? data.cows.map((row): Row => ({ kind: 'cow', key: `c-${row.cattleId}`, row })) : [];
    } else if (dashboard) {
      body =
        view === 'attention'
          ? dashboard.actions[group].map((row, i): Row => ({ kind: 'action', key: `a-${row.cattleId}-${i}`, row }))
          : dashboard.forecast.map((row, i): Row => ({ kind: 'forecast', key: `f-${row.cattleId}-${i}`, row }));
    }
    return [{ kind: 'controls', key: 'controls' }, ...(body.length > 0 ? body : [{ kind: 'state', key: 'state' } as const])];
  }, [view, group, dashboard, data.cows, data.cowsStatus]);

  const views: FilterChipOption<ReproView>[] = [
    {
      key: 'attention',
      label: t('repro.view.attention'),
      count:
        attentionTotal > 0
          ? `${format.numberSafe(attentionTotal)}${ACTION_GROUPS.some((g) => dashboard?.capped[g]) ? '+' : ''}`
          : undefined,
      testID: 'repro-view-attention',
    },
    { key: 'cows', label: t('repro.view.cows'), testID: 'repro-view-cows' },
    { key: 'forecast', label: t('repro.view.forecast'), testID: 'repro-view-forecast' },
    { key: 'protocols', label: t('repro.view.protocols'), testID: 'repro-view-protocols' },
  ];

  const controls = (
    <View
      testID="repro-sticky-controls"
      style={{
        backgroundColor: colors.card,
        gap: tokens.spacing.sm,
        paddingHorizontal: tokens.spacing.md,
        paddingTop: tokens.spacing.xs,
        paddingBottom: tokens.spacing.sm,
      }}
    >
      <Text role="title" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
        {t('nav.reproduction')}
      </Text>
      <FilterChips options={views} selected={view} onSelect={setView} accessibilityLabel={t('repro.view.label')} testID="repro-views" />
      {view === 'attention' ? (
        <FilterChips
          options={ACTION_GROUPS.map((g) => ({
            key: g,
            label: t(GROUP_LABEL[g]),
            count: dashboard ? `${format.numberSafe(dashboard.actions[g].length)}${dashboard.capped[g] ? '+' : ''}` : undefined,
            testID: `repro-group-${g}`,
          }))}
          selected={group}
          onSelect={setPickedGroup}
          accessibilityLabel={t('repro.group.label')}
        />
      ) : null}
      {view === 'protocols' ? (
        <FilterChips
          options={INSTANCE_TABS.map((key) => ({
            key,
            label: t(key === 'active' ? 'repro.proto.tab.active' : `repro.proto.tab.${STATUS_KEY[key]}`),
            testID: `proto-tab-${key}`,
          }))}
          selected={protocolTab}
          onSelect={setProtocolTab}
          accessibilityLabel={t('repro.filter.label')}
        />
      ) : null}
      {view === 'cows' ? (
        <FilterChips
          options={COW_FILTERS.map((f) => ({ key: f, label: t(FILTER_LABEL[f]), testID: `repro-filter-${f}` }))}
          selected={filter}
          onSelect={setFilter}
          accessibilityLabel={t('repro.filter.label')}
        />
      ) : null}
      {/* Soft fog under the sticky block (ADR-007: a gradient, never a shadow). */}
      <View pointerEvents="none" style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT, zIndex: 10 }}>
        <Svg width="100%" height={FOG_HEIGHT}>
          <Defs>
            <LinearGradient id="reproStickyFog" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={FOG_HEIGHT} fill="url(#reproStickyFog)" />
        </Svg>
      </View>
    </View>
  );

  const kpis = dashboard?.kpis;
  const percent = (n: string) => `${n}%`;
  const listHeader = (
    <View
      testID="repro-kpis"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: tokens.spacing.xs + 2,
        paddingHorizontal: tokens.spacing.md,
        paddingTop: tokens.spacing.sm,
        paddingBottom: tokens.spacing.xs,
      }}
    >
      <KpiTile testID="repro-kpi-heat" label={t('repro.kpi.heatDetection')} value={kpis?.heatDetectionRate ?? null} suffix={percent} />
      <KpiTile testID="repro-kpi-conception" label={t('repro.kpi.conception')} value={kpis?.conceptionRate ?? null} suffix={percent} />
      <KpiTile testID="repro-kpi-pregnancy" label={t('repro.kpi.pregnancy')} value={kpis?.pregnancyRate ?? null} suffix={percent} />
      <KpiTile
        testID="repro-kpi-interval"
        label={t('repro.kpi.calvingInterval')}
        value={kpis?.calvingInterval ?? null}
        suffix={(n) => t('repro.kpi.days', { days: n })}
      />
    </View>
  );

  let empty: ReactNode;
  if (status === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="repro-loading">
        <SkeletonList rows={6} />
      </View>
    );
  } else if (status === 'error') {
    empty = <ErrorState kind="network" onRetry={data.retry} testID="repro-error" />;
  } else {
    empty = <EmptyState testID="repro-empty" title={t(`repro.empty.${view}`)} />;
  }

  const footer =
    view === 'cows' && (data.loadingMore || data.moreFailed) ? (
      <View style={{ padding: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}>
        {data.loadingMore ? (
          <ActivityIndicator color={colors.primary} testID="repro-loading-more" accessibilityLabel={t('inventory.loading')} />
        ) : (
          <>
            <Text role="caption" color="destructiveText">
              {t('repro.loadMoreFailed')}
            </Text>
            <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={data.loadMore} testID="repro-more-retry" />
          </>
        )}
      </View>
    ) : undefined;

  const renderRow = ({ item }: { item: Row }) => {
    if (item.kind === 'controls') return controls;
    if (item.kind === 'state') return <>{empty}</>;
    return (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.xs + 2 }}>
        {item.kind === 'protocols' ? (
          <ProtocolsView tab={protocolTab} refreshKey={pulls} />
        ) : item.kind === 'action' ? (
          <ActionCard row={item.row} />
        ) : item.kind === 'cow' ? (
          <CowCard row={item.row} />
        ) : (
          <ForecastCard row={item.row} />
        )}
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-reproduction">
      <FlatList<Row>
        testID="repro-list"
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        ListHeaderComponent={listHeader}
        stickyHeaderIndices={[1]}
        ListFooterComponent={footer}
        onEndReached={() => {
          if (view === 'cows' && data.hasMore && !data.moreFailed) data.loadMore();
        }}
        onEndReachedThreshold={0.6}
        initialNumToRender={12}
        windowSize={9}
        contentContainerStyle={{ paddingBottom: tokens.spacing.md, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={() => {
          setPulls((n) => n + 1);
          void data.refresh();
        }} tintColor={colors.primary} />}
      />
    </View>
  );
}
