/**
 * OverviewTab: Tab 1 of the Animal Workspace.
 * Cards:
 * 1. Reproduction Card with horizontally scrollable reproduction timeline, last service, calvings count, +Heat / +AI buttons
 * 2. Milk Card with Today, 7d avg, week total, 7-day area/line trend chart, +Log milk button
 * 3. Health Card with Healthy/Sick badge, open cases count, active withdrawals, +Report sickness button
 * 4. Growth Card with Weight, 30d delta, BCS, +Weigh button
 * 5. Recent Events Card with 5 recent events, author badge, and "See all" button
 * 6. Tasks Card with open cow tasks and tap-to-open TaskDetailSheet
 * 7. At a Glance Card with key identity facts
 * Strictly zero drop shadows (ADR-007 compliant).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { Button } from '../../components/actions/Button.tsx';
import { MilkTrendChart } from '../../components/charts/MilkTrendChart.tsx';
import { Card } from '../../components/display/Card.tsx';
import { StatusBadge } from '../../components/display/StatusBadge.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius, type ColorTokens } from '../../theme/tokens.ts';
import {
  buildReproductionTimeline,
  calvingsShown,
  feedIntakeSummary,
  milkFigures,
  overviewCards,
  parseLocalDayMs,
  todayIso,
  userInitials,
  weightTrend,
  type CattleDetail,
  type CowTaskItem,
  type ReproTimelineNode,
  type TaskPriority,
} from '../cattle-detail-model.ts';
import { lactationBadge, reproBadge } from '../cattle-model.ts';
import {
  CalendarClockIcon,
  CheckCircleIcon,
  EventKindIcon,
  HeartPulseIcon,
  MilkIcon,
  ScaleIcon,
  SparklesIcon,
} from '../CattleIcons.tsx';
import { ReproEventDetailSheet, ReproEventIcon, reproEventShortLabel } from './ReproEventDetailSheet.tsx';
import {
  formatTaskDueLabel,
  TASK_CATEGORY_KEY,
  TASK_PRIORITY_KEY,
  TASK_STATUS_KEY,
  TaskDetailSheet,
  taskStatusTone,
} from './TaskDetailSheet.tsx';

export interface OverviewTabProps {
  detail: CattleDetail;
  onRecordEvent: (type?: string) => void;
  onSeeAllTimeline: () => void;
  onLogMilk: () => void;
  onRefreshTasks?: () => void;
  onInnerScrollActiveChange?: (active: boolean) => void;
  testID?: string;
}

function priorityAccentColor(priority: TaskPriority, colors: ColorTokens): string {
  switch (priority) {
    case 'HIGH':
      return colors.destructive;
    case 'MEDIUM':
      return colors.warning;
    case 'LOW':
    default:
      return colors.primary;
  }
}

function taskPriorityTone(priority: TaskPriority): 'success' | 'warning' | 'destructive' {
  switch (priority) {
    case 'HIGH':
      return 'destructive';
    case 'MEDIUM':
      return 'warning';
    case 'LOW':
    default:
      return 'success';
  }
}

function normalizeLactationStage(stage?: string | null): string | null {
  if (!stage) return null;
  const s = stage.trim().toUpperCase();
  if (s === 'LATE' || s === 'LATE_LACTATION') return 'LATE';
  if (s === 'MID' || s === 'MID_LACTATION') return 'MID';
  if (s === 'EARLY' || s === 'EARLY_LACTATION') return 'EARLY';
  if (s === 'FRESH') return 'FRESH';
  if (s === 'DRY_PERIOD' || s === 'DRY') return 'DRY_PERIOD';
  return s;
}

export function OverviewTab({
  detail,
  onRecordEvent,
  onSeeAllTimeline,
  onLogMilk,
  onRefreshTasks,
  onInnerScrollActiveChange,
  testID = 'tab-overview',
}: OverviewTabProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const today = todayIso();

  const handleScrollTouchStart = () => {
    onInnerScrollActiveChange?.(true);
  };
  const handleScrollTouchEnd = () => {
    onInnerScrollActiveChange?.(false);
  };
  const handleScrollBeginDrag = () => {
    onInnerScrollActiveChange?.(true);
  };
  const handleScrollEndDrag = () => {
    onInnerScrollActiveChange?.(false);
  };
  const handleMomentumScrollBegin = () => {
    onInnerScrollActiveChange?.(true);
  };
  const handleMomentumScrollEnd = () => {
    onInnerScrollActiveChange?.(false);
  };

  const isFemale = detail.gender === 'FEMALE';
  const isPregnant = detail.reproductiveStatus === 'PREGNANT';
  const applies = overviewCards(detail);

  // Normalized badges for predictable placement
  const reproBadgeSpec = reproBadge(detail.reproductiveStatus);
  const reproText = reproBadgeSpec ? (reproBadgeSpec.labelKey ? t(reproBadgeSpec.labelKey) : reproBadgeSpec.raw) : null;
  const reproTone: 'success' | 'warning' | 'destructive' | 'info' | 'neutral' =
    reproBadgeSpec && 'tone' in reproBadgeSpec
      ? reproBadgeSpec.tone
      : isPregnant
        ? 'success'
        : reproBadgeSpec && 'herdState' in reproBadgeSpec && reproBadgeSpec.herdState === 'insemination'
          ? 'info'
          : 'neutral';

  const normalizedStage = normalizeLactationStage(detail.lactationStage);
  const lactationBadgeSpec = lactationBadge(normalizedStage);
  const lactationText = lactationBadgeSpec ? (lactationBadgeSpec.labelKey ? t(lactationBadgeSpec.labelKey) : lactationBadgeSpec.raw) : null;

  // 1. Reproduction Data & Horizontal Timeline
  const repro = detail.reproduction;
  const reproNodes = useMemo(
    () =>
      isFemale
        ? buildReproductionTimeline({
            today,
            dim: detail.dim ?? repro?.dim ?? null,
            lastBreeding: repro?.lastBreeding ?? null,
            expectedCalvingDate: repro?.expectedCalvingDate ?? null,
            pregnant: isPregnant,
            events: detail.timelineEvents ?? [],
          })
        : [],
    [isFemale, today, detail.dim, repro?.dim, repro?.lastBreeding, repro?.expectedCalvingDate, isPregnant, detail.timelineEvents],
  );

  const REPRO_NODE_WIDTH = 88;
  const reproScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const reproScrollWidthRef = useRef(0);
  const lastAutoScrollKeyRef = useRef<string | null>(null);
  const [selectedReproNode, setSelectedReproNode] = useState<ReproTimelineNode | null>(null);

  const focusIndex = useMemo(() => {
    if (reproNodes.length === 0) return 0;
    for (let i = reproNodes.length - 1; i >= 0; i--) {
      if (reproNodes[i]?.kind === 'event') return i;
    }
    const nextMilestone = reproNodes.findIndex((n) => n.kind === 'milestone' && n.date >= today);
    return nextMilestone >= 0 ? nextMilestone : reproNodes.length - 1;
  }, [reproNodes, today]);

  const maybeAutoScrollRepro = useCallback(() => {
    const width = reproScrollWidthRef.current;
    if (width <= 0 || reproNodes.length === 0) return;
    const key = `${detail.id}:${reproNodes.length}`;
    if (lastAutoScrollKeyRef.current === key) return;
    lastAutoScrollKeyRef.current = key;
    const targetX = Math.max(0, focusIndex * REPRO_NODE_WIDTH - width / 2 + REPRO_NODE_WIDTH / 2);
    reproScrollRef.current?.scrollTo({ x: targetX, animated: false });
  }, [detail.id, focusIndex, reproNodes.length]);

  useEffect(() => {
    maybeAutoScrollRepro();
  }, [maybeAutoScrollRepro]);

  const calvings = calvingsShown(repro?.totalCalvings, detail.dim ?? repro?.dim ?? null);
  const lastServiceFormatted = repro?.lastBreeding ? format.dateSafe(Date.parse(repro.lastBreeding)) : null;

  // 2. Milk Figures & 7-Day Trend
  const milkData = milkFigures(detail.overview?.recent_milk_records ?? [], today);
  const avgYield = detail.avgDailyYield7d ?? (milkData.weekTotal > 0 ? milkData.weekTotal / 7 : null);

  // 3. Health Summary
  const health = detail.health;
  const openCasesCount = health?.activeCases?.length ?? 0;
  const isSick = openCasesCount > 0 || detail.healthStatus === 'SICK';
  const withdrawals = health?.activeWithdrawals ?? [];

  // 4. Growth & Weight
  const weightData = weightTrend(detail.overview?.weight_history ?? [], today);
  const lastWeightVal = detail.lastWeightKg ?? detail.overview?.last_weight_kg;
  const bcsVal = detail.overview?.bcs_records?.[detail.overview.bcs_records.length - 1]?.score;

  // 5. Recent Events (up to 5)
  const recentEvents = (detail.timelineEvents ?? []).slice(0, 5);

  // 6. Tasks
  const cowTasks = detail.tasks ?? [];
  const [selectedTask, setSelectedTask] = useState<CowTaskItem | null>(null);

  return (
    <View testID={testID} style={{ gap: 16, paddingHorizontal: 16, paddingVertical: 12 }}>
      {/* 1. Reproduction Card */}
      {applies.reproduction ? (
        <Card testID="card-reproduction" style={{ minHeight: 210 }}>
          <View style={{ gap: 12 }}>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
                paddingBottom: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 140 }}>
                <SparklesIcon size={18} color={colors.accentPurple} />
                <Text role="title" style={{ fontWeight: '700' }} numberOfLines={1}>
                  {t('cattle.workspace.overview.reproTitle')}
                </Text>
              </View>
              {reproText ? (
                <View style={{ flexShrink: 0 }}>
                  <StatusBadge tone={reproTone} label={reproText} testID="badge-repro-status" />
                </View>
              ) : null}
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              {lastServiceFormatted ? (
                <Text role="caption" style={{ color: colors.mutedForeground }}>
                  {t('cattle.workspace.overview.lastService', { date: lastServiceFormatted })}
                </Text>
              ) : null}
              {calvings > 0 ? (
                <Text role="caption" style={{ color: colors.mutedForeground }}>
                  {t('cattle.workspace.overview.calvingsCount', { count: format.numberSafe(calvings) })}
                </Text>
              ) : null}
            </View>

            {/* Horizontal Scrollable Reproduction Timeline or Predictable Placeholder */}
            {reproNodes.length > 0 ? (
              <View testID="repro-phase-pipeline" style={{ paddingVertical: 4, gap: 4 }}>
                <ScrollView
                  ref={reproScrollRef}
                  testID="repro-timeline-scroll"
                  horizontal
                  nestedScrollEnabled
                  showsHorizontalScrollIndicator={false}
                  bounces={false}
                  overScrollMode="never"
                  onTouchStart={handleScrollTouchStart}
                  onTouchEnd={handleScrollTouchEnd}
                  onTouchCancel={handleScrollTouchEnd}
                  onScrollBeginDrag={handleScrollBeginDrag}
                  onScrollEndDrag={handleScrollEndDrag}
                  onMomentumScrollBegin={handleMomentumScrollBegin}
                  onMomentumScrollEnd={handleMomentumScrollEnd}
                  onLayout={(e: LayoutChangeEvent) => {
                    reproScrollWidthRef.current = e.nativeEvent.layout.width;
                    maybeAutoScrollRepro();
                  }}
                  contentContainerStyle={{
                    minWidth: '100%',
                    paddingHorizontal: 4,
                  }}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'flex-start',
                      position: 'relative',
                      paddingVertical: 4,
                    }}
                  >
                    {/* Continuous horizontal track line */}
                    {reproNodes.length > 1 ? (
                      <View
                        style={{
                          position: 'absolute',
                          top: 23,
                          left: REPRO_NODE_WIDTH / 2,
                          right: REPRO_NODE_WIDTH / 2,
                          height: 2,
                          backgroundColor: colors.border,
                          zIndex: 0,
                        }}
                      />
                    ) : null}
                    {reproNodes.map((node) => {
                      const isEvent = node.kind === 'event';
                      const isRecorded = isEvent || node.marker.recorded;
                      const label = isEvent
                        ? reproEventShortLabel(node.event.type, t)
                        : t(`cattle.workspace.overview.phase.${node.phaseKey}`);
                      const formattedDate = format.dateSafe(parseLocalDayMs(node.date));

                      return (
                        <PressableSurface
                          key={node.id}
                          testID={`repro-node-${node.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={`${label}, ${formattedDate}`}
                          pressedStyle="overlay"
                          onPress={() => setSelectedReproNode(node)}
                          style={{
                            width: REPRO_NODE_WIDTH,
                            minWidth: 72,
                            minHeight: 48,
                            alignItems: 'center',
                            paddingVertical: 4,
                            paddingHorizontal: 4,
                            borderRadius: radius.md,
                            zIndex: 1,
                          }}
                        >
                          <View
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: radius.full,
                              backgroundColor: isEvent ? colors.primary : colors.card,
                              borderWidth: 2,
                              borderColor: colors.primary,
                              borderStyle: isRecorded ? 'solid' : 'dashed',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {isEvent ? (
                              <ReproEventIcon type={node.event.type} size={14} color={colors.primaryForeground} />
                            ) : node.marker.recorded ? (
                              <CheckCircleIcon size={14} color={colors.primary} />
                            ) : (
                              <View
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: radius.full,
                                  backgroundColor: colors.mutedForeground,
                                }}
                              />
                            )}
                          </View>
                          <Text
                            role="caption"
                            weight="semibold"
                            color={isRecorded ? 'foreground' : 'mutedForeground'}
                            style={{ marginTop: 4, textAlign: 'center' }}
                          >
                            {label}
                          </Text>
                          <Text
                            role="caption"
                            color="mutedForeground"
                            style={{ textAlign: 'center' }}
                          >
                            {formattedDate}
                          </Text>
                        </PressableSurface>
                      );
                    })}
                  </View>
                </ScrollView>
              </View>
            ) : (
              <View
                style={{
                  minHeight: 62,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingVertical: 10,
                  paddingHorizontal: 16,
                  borderRadius: radius.md,
                  backgroundColor: colors.muted,
                  gap: 2,
                }}
              >
                <Text role="caption" style={{ fontWeight: '600', color: colors.foreground }}>
                  {t('cattle.workspace.overview.noBreedingYet')}
                </Text>
                <Text role="caption" style={{ color: colors.mutedForeground, textAlign: 'center' }}>
                  {t('cattle.workspace.overview.recordHeatOrService')}
                </Text>
              </View>
            )}

            {/* Quick action buttons */}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <View style={{ flex: 1 }}>
                <Button
                  variant="secondary"
                  size="md"
                  label={t('cattle.workspace.overview.addHeat')}
                  onPress={() => onRecordEvent('HEAT')}
                  testID="btn-add-heat"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  variant="secondary"
                  size="md"
                  label={t('cattle.workspace.overview.addService')}
                  onPress={() => onRecordEvent('SERVICE')}
                  testID="btn-add-service"
                />
              </View>
            </View>
          </View>
        </Card>
      ) : null}

      {/* 2. Milk Production Card */}
      {applies.milk ? (
        <Card testID="card-milk" style={{ minHeight: 180 }}>
          <View style={{ gap: 12 }}>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
                paddingBottom: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
                <MilkIcon size={18} color={colors.info} />
                <Text role="title" style={{ fontWeight: '700' }} numberOfLines={1}>
                  {t('cattle.workspace.overview.milkTitle')}
                </Text>
              </View>
              <Button
                variant="ghost"
                size="md"
                label={t('cattle.workspace.overview.logMilk')}
                onPress={onLogMilk}
                testID="btn-log-milk"
              />
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <View>
                <Text role="caption" style={{ color: colors.mutedForeground }}>
                  {t('cattle.workspace.overview.todayYield')}
                </Text>
                <Text role="h1" style={{ fontWeight: '700' }}>
                  {milkData.today != null
                    ? `${format.numberSafe(milkData.today, { fractionDigits: 1 })} ${t('cattle.unit.litre')}`
                    : '0.0 L'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text role="caption" style={{ color: colors.mutedForeground }}>
                  {t('cattle.workspace.overview.avg7')}
                </Text>
                <Text role="h2" style={{ fontWeight: '600' }}>
                  {avgYield != null
                    ? `${format.numberSafe(avgYield, { fractionDigits: 1 })} ${t('cattle.unit.litre')}`
                    : '—'}
                </Text>
              </View>
            </View>

            <MilkTrendChart
              days={milkData.days}
              avgYield={avgYield}
              avgLabel={t('cattle.workspace.overview.avg7')}
              unitLabel={t('cattle.unit.litre')}
              emptyText={t('cattle.workspace.overview.milkChartEmpty')}
              height={140}
              testID="milk-trend-chart"
            />

            <Text role="caption" style={{ color: colors.mutedForeground }}>
              {t('cattle.workspace.overview.weekTotal', {
                value: format.numberSafe(milkData.weekTotal, { fractionDigits: 1 }),
              })}
            </Text>

            {(() => {
              const feedSummary = feedIntakeSummary(detail.feedIntakeTrend, today);
              if (!feedSummary.hasData) return null;
              const todayStr =
                feedSummary.todayDmKg !== null
                  ? t('cattle.workspace.overview.feedDmKg', {
                      value: format.numberSafe(feedSummary.todayDmKg, { fractionDigits: 1 }),
                    })
                  : '—';
              const avgStr =
                feedSummary.avg7dDmKg !== null
                  ? t('cattle.workspace.overview.feedDmKg', {
                      value: format.numberSafe(feedSummary.avg7dDmKg, { fractionDigits: 1 }),
                    })
                  : '—';
              return (
                <View
                  testID="milk-card-feed-summary"
                  style={{
                    backgroundColor: colors.muted,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: radius.sm,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                  }}
                >
                  <Text role="caption" weight="semibold" color="mutedForeground" style={{ fontVariant: ['tabular-nums'] }}>
                    {t('cattle.workspace.overview.feedDmSummary', { today: todayStr, avg: avgStr })}
                  </Text>
                </View>
              );
            })()}
          </View>
        </Card>
      ) : null}

      {/* 3. Health Card */}
      <Card testID="card-health" style={{ minHeight: 180 }}>
        <View style={{ gap: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              paddingBottom: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
              <HeartPulseIcon size={18} color={isSick ? colors.destructiveText : colors.primaryText} />
              <Text role="title" style={{ fontWeight: '700' }} numberOfLines={1}>
                {t('cattle.workspace.overview.healthTitle')}
              </Text>
            </View>
            <StatusBadge
              tone={isSick ? 'destructive' : 'success'}
              label={isSick ? t('cattle.workspace.overview.sick') : t('cattle.workspace.overview.healthy')}
              testID="health-status-badge"
            />
          </View>

          {openCasesCount > 0 ? (
            <Text role="body" style={{ color: colors.destructiveText, fontWeight: '600' }}>
              {t('cattle.workspace.overview.openCases', { count: format.numberSafe(openCasesCount) })}
            </Text>
          ) : null}

          {/* Active Withdrawal Alerts */}
          {withdrawals.map((w) => (
            <View
              key={w.id}
              testID={`withdrawal-alert-${w.kind}`}
              style={{
                padding: 10,
                borderRadius: radius.md,
                backgroundColor: colors.warningTint,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Text role="caption" style={{ color: colors.warningText, fontWeight: '600' }}>
                {t('cattle.workspace.overview.activeWithdrawal', {
                  kind: w.kind === 'milk' ? t('cattle.workspace.tabs.feeding') : t('cattle.detail.section.basics'),
                  days: format.numberSafe(w.daysLeft),
                  date: format.dateSafe(Date.parse(w.until)),
                })}
              </Text>
            </View>
          ))}

          {/* Predictable healthy all-clear status row */}
          {openCasesCount === 0 && withdrawals.length === 0 ? (
            <View
              style={{
                minHeight: 52,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: radius.md,
                backgroundColor: colors.muted,
              }}
            >
              <CheckCircleIcon size={18} color={colors.primaryText} />
              <View style={{ flex: 1 }}>
                <Text role="caption" style={{ fontWeight: '600', color: colors.foreground }}>
                  {t('cattle.workspace.overview.allClear')}
                </Text>
                <Text role="caption" style={{ color: colors.mutedForeground, fontSize: 11 }}>
                  {t('cattle.workspace.overview.noActiveCases')}
                </Text>
              </View>
            </View>
          ) : null}

          <Button
            variant="secondary"
            size="md"
            label={t('cattle.workspace.overview.reportSickness')}
            onPress={() => onRecordEvent('ILLNESS')}
            testID="btn-report-sickness"
          />
        </View>
      </Card>

      {/* 4. Growth & Weight Card */}
      <Card testID="card-growth" style={{ minHeight: 145 }}>
        <View style={{ gap: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              paddingBottom: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
              <ScaleIcon size={18} color={colors.accentTeal} />
              <Text role="title" style={{ fontWeight: '700' }} numberOfLines={1}>
                {t('cattle.workspace.overview.growthTitle')}
              </Text>
            </View>
            <Button
              variant="secondary"
              size="md"
              label={t('cattle.workspace.overview.weigh')}
              onPress={() => onRecordEvent('WEIGHT')}
              testID="btn-weigh"
            />
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 }}>
            <View style={{ flex: 1 }}>
              <Text role="caption" style={{ color: colors.mutedForeground }}>
                {t('cattle.workspace.overview.weight')}
              </Text>
              <Text role="h2" style={{ fontWeight: '700', marginTop: 2 }}>
                {lastWeightVal != null ? `${format.numberSafe(lastWeightVal)} ${t('cattle.unit.kg')}` : '—'}
              </Text>
            </View>

            <View style={{ flex: 1 }}>
              <Text role="caption" style={{ color: colors.mutedForeground }}>
                {t('cattle.workspace.overview.weightChange')}
              </Text>
              <Text
                role="h2"
                testID="weight-change-value"
                color={
                  weightData.delta30 == null || weightData.delta30 === 0
                    ? 'mutedForeground'
                    : weightData.delta30 > 0
                      ? 'primaryText'
                      : 'destructiveText'
                }
                style={{ fontWeight: '700', marginTop: 2 }}
              >
                {weightData.delta30 == null
                  ? '—'
                  : weightData.delta30 === 0
                    ? `${format.numberSafe(0)} ${t('cattle.unit.kg')}`
                    : `${weightData.delta30 > 0 ? '↑' : '↓'} ${format.numberSafe(Math.abs(weightData.delta30))} ${t('cattle.unit.kg')}`}
              </Text>
            </View>

            <View style={{ flex: 1 }}>
              <Text role="caption" style={{ color: colors.mutedForeground }}>
                {t('cattle.workspace.overview.bcs')}
              </Text>
              <Text role="h2" style={{ fontWeight: '700', marginTop: 2 }}>
                {bcsVal != null ? format.numberSafe(bcsVal, { fractionDigits: 1 }) : '—'}
              </Text>
            </View>
          </View>
        </View>
      </Card>

      {/* 5. Recent Events Card */}
      <Card testID="card-recent-events" style={{ height: 345 }}>
        <View
          style={{ flex: 1, gap: 10 }}
          onTouchStart={recentEvents.length > 0 ? handleScrollTouchStart : undefined}
          onTouchEnd={recentEvents.length > 0 ? handleScrollTouchEnd : undefined}
          onTouchCancel={recentEvents.length > 0 ? handleScrollTouchEnd : undefined}
        >
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              paddingBottom: 8,
            }}
          >
            <Text role="title" style={{ fontWeight: '700', flexShrink: 1 }}>
              {t('cattle.workspace.overview.recentTitle')}
            </Text>
            {recentEvents.length > 0 ? (
              <Button
                variant="ghost"
                size="md"
                label={t('cattle.workspace.overview.seeAll')}
                onPress={onSeeAllTimeline}
                testID="btn-see-all-events"
              />
            ) : null}
          </View>

          {recentEvents.length === 0 ? (
            <View
              style={{
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                paddingVertical: 8,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: radius.full,
                  backgroundColor: colors.muted,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <SparklesIcon size={18} color={colors.mutedForeground} />
              </View>
              <Text role="body" style={{ color: colors.foreground, fontWeight: '600' }}>
                {t('cattle.workspace.overview.noEvents')}
              </Text>
              <Text role="caption" style={{ color: colors.mutedForeground }}>
                {t('cattle.workspace.overview.noEventsHint')}
              </Text>
            </View>
          ) : (
            <ScrollView
              nestedScrollEnabled
              overScrollMode="never"
              bounces={false}
              showsVerticalScrollIndicator
              onTouchStart={handleScrollTouchStart}
              onTouchEnd={handleScrollTouchEnd}
              onTouchCancel={handleScrollTouchEnd}
              onScrollBeginDrag={handleScrollBeginDrag}
              onScrollEndDrag={handleScrollEndDrag}
              onMomentumScrollBegin={handleMomentumScrollBegin}
              onMomentumScrollEnd={handleMomentumScrollEnd}
              style={{ flex: 1 }}
              contentContainerStyle={{ gap: 8, paddingRight: 4 }}
            >
              {recentEvents.map((event) => (
                <View
                  key={event.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingVertical: 8,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <View
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: radius.full,
                      backgroundColor: colors.muted,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <EventKindIcon kind={event.type} size={16} color={colors.foreground} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text role="body" style={{ fontWeight: '600' }} numberOfLines={1}>
                      {event.title || event.type}
                    </Text>
                    <Text role="caption" style={{ color: colors.mutedForeground }}>
                      {format.dateTimeSafe(Date.parse(event.eventAt))}
                    </Text>
                  </View>
                  {event.recordedByName ? (
                    <View
                      style={{
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                        borderRadius: radius.sm,
                        backgroundColor: colors.muted,
                      }}
                    >
                      <Text role="caption" style={{ color: colors.mutedForeground, fontSize: 10 }}>
                        {event.recordedByName}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </Card>

      {/* 6. Tasks Card */}
      <Card testID="card-tasks">
        <View style={{ gap: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              paddingBottom: 10,
            }}
          >
            <CalendarClockIcon size={18} color={colors.warningText} />
            <Text role="title" style={{ fontWeight: '700' }}>
              {t('cattle.workspace.overview.tasksTitle')}
            </Text>
          </View>

          {cowTasks.length === 0 ? (
            <View
              style={{
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                paddingVertical: 16,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: radius.full,
                  backgroundColor: colors.muted,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CalendarClockIcon size={18} color={colors.mutedForeground} />
              </View>
              <Text role="body" style={{ color: colors.foreground, fontWeight: '600' }}>
                {t('cattle.workspace.overview.noTasks')}
              </Text>
              <Text role="caption" style={{ color: colors.mutedForeground, textAlign: 'center' }}>
                {t('cattle.workspace.overview.noTasksHint')}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {cowTasks.map((task) => {
                const dueInfo = formatTaskDueLabel(task, t, format, today);
                const categoryLabel = t(TASK_CATEGORY_KEY[task.category]);
                const metaLine = task.reference ? `${categoryLabel} · ${task.reference}` : categoryLabel;
                return (
                  <PressableSurface
                    key={task.id}
                    testID={`task-card-${task.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${task.name}, ${dueInfo.combined}`}
                    pressedStyle="overlay"
                    onPress={() => setSelectedTask(task)}
                    style={{
                      position: 'relative',
                      minHeight: 48,
                      borderRadius: radius.md,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                      overflow: 'hidden',
                    }}
                  >
                    <View
                      style={{
                        position: 'absolute',
                        left: 0,
                        top: 0,
                        bottom: 0,
                        width: 4,
                        backgroundColor: priorityAccentColor(task.priority, colors),
                      }}
                    />
                    <View style={{ paddingVertical: 12, paddingRight: 12, paddingLeft: 16, gap: 8 }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 8,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                          <Text role="caption" color="mutedForeground" numberOfLines={1}>
                            {metaLine}
                          </Text>
                          <Text role="body" weight="semibold" numberOfLines={2}>
                            {task.name}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                          {task.displayStatus !== 'overdue' &&
                          task.displayStatus !== 'pending' &&
                          !dueInfo.isOverdue ? (
                            <StatusBadge
                              tone={taskStatusTone(task.displayStatus)}
                              label={t(TASK_STATUS_KEY[task.displayStatus])}
                              testID={`task-status-${task.id}`}
                            />
                          ) : null}
                          <StatusBadge
                            tone={taskPriorityTone(task.priority)}
                            label={t(TASK_PRIORITY_KEY[task.priority])}
                            testID={`task-priority-${task.id}`}
                          />
                        </View>
                      </View>

                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 8,
                          borderTopWidth: 1,
                          borderTopColor: colors.border,
                          paddingTop: 8,
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                          <CalendarClockIcon
                            size={14}
                            color={dueInfo.isOverdue ? colors.destructiveText : colors.mutedForeground}
                          />
                          <Text
                            role="caption"
                            weight="semibold"
                            color={dueInfo.isOverdue ? 'destructiveText' : 'foreground'}
                          >
                            {dueInfo.combined}
                          </Text>
                        </View>

                        {task.assignedTo ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                            <View
                              style={{
                                width: 22,
                                height: 22,
                                borderRadius: radius.full,
                                backgroundColor: colors.muted,
                                borderWidth: 1,
                                borderColor: colors.border,
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <Text role="caption" weight="semibold" style={{ fontSize: 10 }}>
                                {userInitials(task.assignedTo.name)}
                              </Text>
                            </View>
                            <Text role="caption" weight="semibold" numberOfLines={1}>
                              {task.assignedTo.name}
                            </Text>
                          </View>
                        ) : (
                          <Text role="caption" color="mutedForeground">
                            {t('cattle.workspace.tasks.unassigned')}
                          </Text>
                        )}
                      </View>
                    </View>
                  </PressableSurface>
                );
              })}
            </View>
          )}
        </View>
      </Card>

      {/* 7. At a Glance Card */}
      <Card testID="card-at-a-glance">
        <View style={{ gap: 10 }}>
          <View style={{ borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 10 }}>
            <Text role="title" style={{ fontWeight: '700' }}>
              {t('cattle.workspace.overview.glanceTitle')}
            </Text>
          </View>
          <View style={{ gap: 4 }}>
            {lactationText ? (
              <GlanceRow
                label={t('cattle.workspace.overview.glance.lactationStage')}
                value={lactationText}
                colors={colors}
              />
            ) : null}
            <GlanceRow
              label={t('cattle.workspace.overview.glance.lactation')}
              value={detail.reproduction?.currentLactation ? format.numberSafe(detail.reproduction.currentLactation) : '—'}
              colors={colors}
            />
            {reproText ? (
              <GlanceRow
                label={t('cattle.workspace.overview.glance.reproduction')}
                value={reproText}
                colors={colors}
              />
            ) : null}
            <GlanceRow
              label={t('cattle.workspace.overview.glance.breed')}
              value={detail.breedName ?? '—'}
              colors={colors}
            />
            <GlanceRow
              label={t('cattle.workspace.overview.glance.shed')}
              value={detail.shedName ?? '—'}
              colors={colors}
            />
            <GlanceRow
              label={t('cattle.workspace.overview.glance.source')}
              value={detail.sourceType ?? '—'}
              colors={colors}
            />
            <GlanceRow
              label={t('cattle.workspace.overview.glance.dob')}
              value={detail.dateOfBirth ? format.dateSafe(Date.parse(detail.dateOfBirth)) : '—'}
              colors={colors}
              isLast
            />
          </View>
        </View>
      </Card>

      <ReproEventDetailSheet
        node={selectedReproNode}
        onClose={() => setSelectedReproNode(null)}
        onRecordEvent={onRecordEvent}
      />

      <TaskDetailSheet
        task={selectedTask}
        onClose={() => setSelectedTask(null)}
        onTaskUpdated={onRefreshTasks}
      />
    </View>
  );
}

function GlanceRow({
  label,
  value,
  colors,
  isLast = false,
}: {
  label: string;
  value: string;
  colors: ColorTokens;
  isLast?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 8,
        borderBottomWidth: isLast ? 0 : 1,
        borderBottomColor: colors.border,
      }}
    >
      <Text role="body" style={{ color: colors.mutedForeground }}>
        {label}
      </Text>
      <Text role="body" style={{ fontWeight: '600' }}>
        {value}
      </Text>
    </View>
  );
}
