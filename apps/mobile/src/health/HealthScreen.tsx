/**
 * Healthcare page (T4). Page format of Animals / Milk / Tasks: the KPI tiles (the web stat strip figures) scroll away
 * with the list; below them ONE sticky block holds the title row with "Report sickness", search + priority filter and
 * the status chips, with the soft fog under it. Offline is the header pill's job; a first load with no connection
 * says so and reporting still works (queued). ADR-007: no shadows.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { FilterIcon } from '../cattle/CattleIcons.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { TABS } from '../navigation/nav-config.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { PurchasingKpiRow, type KpiTile } from '../purchasing/PurchasingKpiRow.tsx';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { CaseDetailSheet } from './CaseDetailSheet.tsx';
import { PRIORITIES, PRIORITY_KEYS, STATUS_FILTERS, STATUS_FILTER_KEYS, type HealthPriority, type StatusFilter, canReportSickness } from './health-model.ts';
import { ReportSicknessSheet } from './ReportSicknessSheet.tsx';
import { RoundsSheet } from './RoundsSheet.tsx';
import { SickBayCard } from './SickBayCard.tsx';
import { useHealthScreen } from './useHealthScreen.ts';

const FOG_HEIGHT = 16;
const HEALTH_PERMISSION = TABS.find((tab) => tab.key === 'health')?.permission ?? 'healthcare.read';

export function HealthScreen() {
  return (
    <PermissionGate permission={HEALTH_PERMISSION}>
      <HealthContent />
    </PermissionGate>
  );
}

function HealthContent() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { permissions } = useAuth();
  const toast = useToast();

  const [status, setStatus] = useState<StatusFilter>('ALL');
  const [priority, setPriority] = useState<HealthPriority | null>(null);
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [openCase, setOpenCase] = useState<string | null>(null);
  const [roundsOpen, setRoundsOpen] = useState(false);

  const data = useHealthScreen(status, priority, search);
  const canReport = canReportSickness(permissions);
  const hasQuery = search !== '' || priority !== null || status !== 'ALL';

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const clearQuery = useCallback(() => {
    setLocalSearch('');
    setSearch('');
    setPriority(null);
    setStatus('ALL');
  }, []);

  const count = (n: number) => format.numberSafe(Math.round(n));
  const s = data.summary;
  const tiles: KpiTile[] = [
    { key: 'sick', label: t('health.kpi.sick'), value: s?.sick ?? null, format: count },
    {
      key: 'healthy',
      label: t('health.kpi.healthy'),
      value: s?.healthyPct ?? null,
      format: (n) => `${count(n)}% (${count(s?.healthy ?? 0)}/${count(s?.total ?? 0)})`,
    },
    { key: 'withheld', label: t('health.kpi.withheld'), value: s?.withheld ?? null, format: count },
    { key: 'late', label: t('health.kpi.late'), value: data.late, format: count },
    { key: 'medicine', label: t('health.kpi.medicine'), value: s?.medicineExpense ?? null, format: (n) => format.moneySafe(Math.round(n)) },
  ];

  const showItems = data.load === 'ready' && data.items.length > 0;

  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="health-sticky-controls">
      <View
        style={{
          gap: tokens.spacing.sm,
          paddingHorizontal: tokens.spacing.md,
          paddingTop: tokens.spacing.xs,
          paddingBottom: tokens.spacing.sm,
        }}
      >
        {/* Wraps so the button drops under the title at large font instead of breaking the word. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
          <Text role="title" weight="semibold" accessibilityRole="header" style={{ flexShrink: 0, maxWidth: '100%' }}>
            {t('health.list.title')}
          </Text>
          {canReport ? (
            <Button
              label={t('health.report.open')}
              leadingIcon="plus"
              variant="primary"
              size="md"
              fullWidth={false}
              onPress={() => setReportOpen(true)}
              testID="health-add"
            />
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs + 2 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <SearchField
              value={localSearch}
              onChangeText={(text) => {
                setLocalSearch(text);
                if (!text.trim()) setSearch('');
              }}
              placeholder={t('health.search')}
              testID="health-search"
            />
          </View>
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={
              priority ? t('health.filter.openWith', { priority: t(PRIORITY_KEYS[priority]) }) : t('health.filter.open')
            }
            pressedStyle="overlay"
            onPress={() => setFilterOpen(true)}
            testID="health-filter-button"
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              width: tokens.touchTarget.min,
              height: tokens.touchTarget.min,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: priority ? colors.primaryEdge : colors.border,
              backgroundColor: priority ? colors.successTint : colors.card,
            }}
          >
            <FilterIcon size={18} color={priority ? colors.primary : colors.foreground} />
          </PressableSurface>
        </View>
        <FilterChips
          options={STATUS_FILTERS.map((key) => ({ key, label: t(STATUS_FILTER_KEYS[key]), testID: `health-status-${key}` }))}
          selected={status}
          onSelect={setStatus}
          accessibilityLabel={t('health.filter.statusLabel')}
        />
      </View>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT, zIndex: 10 }}
      >
        <Svg width="100%" height={FOG_HEIGHT}>
          <Defs>
            <LinearGradient id="healthStickyFog" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={FOG_HEIGHT} fill="url(#healthStickyFog)" />
        </Svg>
      </View>
    </View>
  );

  let empty: ReactNode = null;
  if (data.load === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="health-loading">
        <SkeletonList rows={5} variant="card" />
      </View>
    );
  } else if (data.load === 'offline') {
    empty = <ErrorState kind="network" message={t('health.offline')} onRetry={data.reload} testID="health-offline" />;
  } else if (data.load === 'error') {
    empty = <ErrorState kind="generic" onRetry={data.reload} testID="health-error" />;
  } else if (data.items.length === 0) {
    empty = hasQuery ? (
      <EmptyState
        testID="health-empty-filtered"
        title={t('health.empty.filteredTitle')}
        action={{ label: t('health.empty.clear'), onPress: clearQuery, variant: 'secondary' }}
      />
    ) : (
      <EmptyState testID="health-empty" title={t('health.empty.title')} description={t('health.empty.message')} />
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-health">
      {/* The controls are list row 0 (cell 1, after the KPI header) so they stick. */}
      <FlatList
        testID="health-list"
        data={[null, ...(showItems ? data.items : [])]}
        keyExtractor={(item) => item?.id ?? 'controls'}
        renderItem={({ item }) =>
          item === null ? (
            controls
          ) : (
            <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}>
              <SickBayCard item={item} onOpen={setOpenCase} />
            </View>
          )
        }
        ListHeaderComponent={
          <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.xs }}>
            <PurchasingKpiRow tiles={tiles} testID="health-kpi" />
            <View style={{ paddingTop: tokens.spacing.sm }}>
              <Button label={t('health.rounds.title')} variant="secondary" onPress={() => setRoundsOpen(true)} testID="health-open-rounds" />
            </View>
          </View>
        }
        stickyHeaderIndices={[1]}
        ListFooterComponent={
          showItems ? (
            data.loadingMore ? (
              <ActivityIndicator color={colors.primary} testID="health-loading-more" />
            ) : data.moreFailed ? (
              <View style={{ alignItems: 'center', gap: tokens.spacing.xs, padding: tokens.spacing.md }}>
                <Text role="caption" color="destructiveText">
                  {t('health.loadMoreFailed')}
                </Text>
                <Button label={t('common.retry')} variant="secondary" fullWidth={false} onPress={data.loadMore} testID="health-more-retry" />
              </View>
            ) : undefined
          ) : (
            empty ? <>{empty}</> : undefined
          )
        }
        ListFooterComponentStyle={{ flexGrow: 1 }}
        onEndReached={() => {
          if (showItems && data.hasMore && !data.moreFailed) data.loadMore();
        }}
        onEndReachedThreshold={0.6}
        initialNumToRender={8}
        windowSize={9}
        contentContainerStyle={{ paddingBottom: tokens.spacing.md, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
      />

      <HealthSheetFrame visible={filterOpen} title={t('health.field.priority')} onClose={() => setFilterOpen(false)} testID="health-filters">
        <ChipGroup accessibilityLabel={t('health.field.priority')}>
          <Chip
            label={t('health.filter.allPriorities')}
            selected={priority === null}
            onPress={() => {
              setPriority(null);
              setFilterOpen(false);
            }}
            testID="health-priority-ALL"
          />
          {PRIORITIES.map((value) => (
            <Chip
              key={value}
              label={t(PRIORITY_KEYS[value])}
              selected={priority === value}
              onPress={() => {
                setPriority(value);
                setFilterOpen(false);
              }}
              testID={`health-priority-${value}`}
            />
          ))}
        </ChipGroup>
      </HealthSheetFrame>
      <RoundsSheet visible={roundsOpen} onClose={() => setRoundsOpen(false)} onChanged={data.refresh} onNotice={(message) => toast.show({ message, tone: 'success', bottomOffset: 90 })} />
      <CaseDetailSheet
        caseId={openCase}
        onClose={() => setOpenCase(null)}
        onChanged={data.refresh}
        onNotice={(message) => toast.show({ message, tone: 'success', bottomOffset: 90 })}
      />
      <ReportSicknessSheet
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        onQueued={(message) => {
          setReportOpen(false);
          toast.show({ message, tone: 'success', bottomOffset: 90 });
        }}
      />
    </View>
  );
}
