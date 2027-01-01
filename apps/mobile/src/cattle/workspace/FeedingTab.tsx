/**
 * FeedingTab: Tab 3 of the Animal Workspace.
 * Daily actionable info first, deep nutrition targets below:
 * 1. Dry Matter Intake (DMI) Card (Expected vs Actual DMI + delta_pct)
 * 2. Assigned Ration Card (concentration name, cost/day, match_level badge)
 * 3. Feeding Program Card (active plan, via badge, conflict warning, lines)
 * 4. Nutrition Targets Card:
 *    - Single clear Manual switch in the header (no duplicate Calculated badge)
 *    - 3-stat Hero Summary (Dry matter, Crude protein, Energy ME)
 *    - Progressive disclosure for the full 16-nutrient profile ("View all 16 nutrients")
 *    - Inline Manual Override Editor (core 3 targets + note, collapsible 9 secondary nutrients,
 *      live derived preview, Save / Cancel — no modal)
 *    - Collapsible "How this is calculated" & "Override history"
 * Strictly ADR-007 compliant (zero drop shadows, 1px borders, >= 48dp touch targets).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Switch, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { Button } from '../../components/actions/Button.tsx';
import { FeedIntakeTrendChart } from '../../components/charts/FeedIntakeTrendChart.tsx';
import { Card } from '../../components/display/Card.tsx';
import { StatusBadge, type StatusTone } from '../../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../../components/feedback/ConfirmSheet.tsx';
import { useOptionalToast } from '../../components/feedback/Toast.tsx';
import { TextField } from '../../components/forms/TextField.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import { useFormat } from '../../i18n/useFormat.ts';
import { can } from '../../permissions/can.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius, spacing } from '../../theme/tokens.ts';
import {
  milkFigures,
  parseRequirementOverrideHistory,
  todayIso,
  type CattleDetail,
  type FeedRequirementBreakdown,
  type FeedRequirementProfile,
  type RequirementOverrideRow,
} from '../cattle-detail-model.ts';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  ClockIcon,
  RotateCcwIcon,
  SparklesIcon,
  WheatIcon,
} from '../CattleIcons.tsx';
import {
  asField,
  diffPct,
  fmtNutrient,
  formatChangePct,
  formDefaults,
  INPUT_ROWS,
  parseFormNumbers,
  PROFILE_SECTIONS,
  validateOverrideForm,
  type DerivedRow,
  type EditableKey,
  type InputRow,
  type ProfileFormValues,
} from './requirement-profile.ts';
import { SkeletonList } from '../../components/display/Skeleton.tsx';

export interface FeedingTabProps {
  detail: CattleDetail;
  onRefreshFeeding?: () => void;
  testID?: string;
}

const MATCH_LEVEL_KEYS: Record<'INDIVIDUAL' | 'GROUP' | 'HERD', MessageKey> = {
  INDIVIDUAL: 'cattle.workspace.feeding.matchLevel.individual',
  GROUP: 'cattle.workspace.feeding.matchLevel.group',
  HERD: 'cattle.workspace.feeding.matchLevel.herd',
};

const END_REASON_KEYS: Record<'REPLACED' | 'TURNED_OFF', MessageKey> = {
  REPLACED: 'cattle.workspace.feeding.history.end.replaced',
  TURNED_OFF: 'cattle.workspace.feeding.history.end.turnedOff',
};

const BREAKDOWN_PART_KEYS: Record<string, MessageKey> = {
  lactation: 'cattle.workspace.feeding.breakdown.part.lactation',
  pregnancy: 'cattle.workspace.feeding.breakdown.part.pregnancy',
  heiferGrowth: 'cattle.workspace.feeding.breakdown.part.heiferGrowth',
  bcsAdjustment: 'cattle.workspace.feeding.breakdown.part.bcsAdjustment',
  maintenance: 'cattle.workspace.feeding.breakdown.part.maintenance',
  milk: 'cattle.workspace.feeding.breakdown.part.milk',
};

const CORE_FORM_KEYS = new Set<EditableKey>(['dmKg', 'cpKg', 'meMj']);
const CORE_INPUT_ROWS: InputRow[] = [
  INPUT_ROWS.find((r) => r.formKey === 'dmKg')!,
  INPUT_ROWS.find((r) => r.formKey === 'cpKg')!,
  INPUT_ROWS.find((r) => r.formKey === 'meMj')!,
];
const SECONDARY_INPUT_ROWS: InputRow[] = INPUT_ROWS.filter((r) => !CORE_FORM_KEYS.has(r.formKey));
const DERIVED_ROWS: DerivedRow[] = PROFILE_SECTIONS.flatMap((s) => s.rows).filter(
  (r): r is DerivedRow => r.kind === 'derived',
);

function formatIsoDate(format: ReturnType<typeof useFormat>, iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? format.dateSafe(ms) : iso.slice(0, 10);
}

function matchLevelTone(level: 'INDIVIDUAL' | 'GROUP' | 'HERD' | null | undefined): StatusTone {
  if (level === 'INDIVIDUAL') return 'success';
  if (level === 'GROUP') return 'info';
  return 'neutral';
}

export function FeedingTab({ detail, onRefreshFeeding, testID = 'tab-feeding' }: FeedingTabProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { client, permissions } = useAuth();
  const toast = useOptionalToast();

  const canUpdateFeed = can(permissions, 'feed.update');

  const reqDetail = detail.feedRequirementDetail;
  const isManual = reqDetail?.resolved.source === 'MANUAL';
  const calculated = reqDetail?.calculated ?? detail.feedRequirement ?? null;
  const manualProfile = isManual ? reqDetail?.resolved.requirements ?? null : null;
  const activeProfile = manualProfile ?? calculated;
  const activeRow = reqDetail?.active ?? null;
  const manualInfo = reqDetail?.resolved.manual ?? null;

  const [editorOpen, setEditorOpen] = useState(false);
  const [confirmOffOpen, setConfirmOffOpen] = useState(false);
  const [turningOff, setTurningOff] = useState(false);

  const [fullProfileOpen, setFullProfileOpen] = useState(false);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [historyRows, setHistoryRows] = useState<RequirementOverrideRow[] | null>(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(false);
    try {
      const res = await client.get<unknown>(
        `/feed/cattle/${encodeURIComponent(detail.id)}/requirement-overrides?limit=10`,
      );
      setHistoryRows(parseRequirementOverrideHistory(res.data));
    } catch {
      setHistoryError(true);
    } finally {
      setHistoryLoading(false);
    }
  }, [client, detail.id]);

  const handleToggleHistory = () => {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next && historyRows === null && !historyLoading) {
      void loadHistory();
    }
  };

  const handleSwitchChange = (checked: boolean) => {
    if (checked) {
      setEditorOpen(true);
    } else if (isManual) {
      setConfirmOffOpen(true);
    } else {
      setEditorOpen(false);
    }
  };

  const handleConfirmTurnOff = async () => {
    setTurningOff(true);
    try {
      await client.delete(`/feed/cattle/${encodeURIComponent(detail.id)}/requirement-override`);
      toast?.show({ message: t('cattle.workspace.feeding.turnedOffToast') });
      setConfirmOffOpen(false);
      setEditorOpen(false);
      setHistoryRows(null);
      onRefreshFeeding?.();
    } catch {
      toast?.show({ message: t('cattle.workspace.feeding.genericError'), tone: 'error' });
    } finally {
      setTurningOff(false);
    }
  };

  const program = detail.feedProgram ?? null;
  const ration = detail.resolvedRation ?? null;
  const dmi = detail.dmiComparison ?? null;
  const milkData = useMemo(
    () => milkFigures(detail.overview?.recent_milk_records ?? [], todayIso()),
    [detail.overview?.recent_milk_records],
  );

  return (
    <View testID={testID} style={{ gap: 16, paddingHorizontal: 16, paddingVertical: 12 }}>
      {/* Section 1: Today's Intake (DMI) Card */}
      <Card testID="card-dmi">
        <View style={{ gap: 12 }}>
          <Text role="title" style={{ fontWeight: '700' }}>
            {t('cattle.workspace.feeding.dmi.title')}
          </Text>

          {!dmi ? (
            <Text role="body" color="mutedForeground">
              {t('cattle.workspace.feeding.dmi.empty')}
            </Text>
          ) : (
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View
                testID="tile-dmi-expected"
                style={{
                  flex: 1,
                  padding: 12,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                  gap: 4,
                }}
              >
                <Text role="caption" color="mutedForeground">
                  {t('cattle.workspace.feeding.dmi.expected')}
                </Text>
                <Text role="title" style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                  {t('cattle.workspace.feeding.dmi.kgValue', { value: dmi.expected_dmi_kg.toFixed(1) })}
                </Text>
              </View>

              <View
                testID="tile-dmi-actual"
                style={{
                  flex: 1,
                  padding: 12,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                  gap: 4,
                }}
              >
                <Text role="caption" color="mutedForeground">
                  {t('cattle.workspace.feeding.dmi.actual')}
                </Text>
                <Text role="title" style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                  {dmi.actual_dmi_kg != null
                    ? t('cattle.workspace.feeding.dmi.kgValue', { value: dmi.actual_dmi_kg.toFixed(1) })
                    : '—'}
                </Text>
                {dmi.delta_pct != null ? (
                  <Text
                    testID="text-dmi-delta"
                    role="caption"
                    color={Math.abs(dmi.delta_pct) > 10 ? 'destructive' : 'mutedForeground'}
                    style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}
                  >
                    {formatChangePct(dmi.delta_pct)}
                  </Text>
                ) : null}
              </View>
            </View>
          )}
        </View>
      </Card>

      {/* Section 1b: 7-Day Feed Intake Trend Card */}
      <Card testID="card-feed-intake-trend">
        <View style={{ gap: 12 }}>
          <Text role="title" style={{ fontWeight: '700' }}>
            {t('cattle.workspace.feeding.trend.title')}
          </Text>
          <FeedIntakeTrendChart
            trend={detail.feedIntakeTrend}
            milkDays={milkData.days}
            hasMilkData={milkData.hasData}
            testID="feed-intake-trend-chart"
          />
        </View>
      </Card>

      {/* Section 2: Assigned Ration Card */}
      <Card testID="card-assigned-ration">
        <View style={{ gap: 12 }}>
          <Text role="title" style={{ fontWeight: '700' }}>
            {t('cattle.workspace.feeding.ration.title')}
          </Text>

          {!ration?.concentration ? (
            <Text role="body" color="mutedForeground">
              {t('cattle.workspace.feeding.ration.empty')}
            </Text>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text role="body" style={{ fontWeight: '700' }}>
                  {ration.concentration.name}
                </Text>
                <Text role="caption" color="mutedForeground" style={{ fontVariant: ['tabular-nums'] }}>
                  {t('cattle.workspace.feeding.ration.costPerDay', {
                    value: ration.concentration.total_cost_tk.toFixed(2),
                  })}
                </Text>
              </View>
              {ration.match_level ? (
                <StatusBadge
                  testID="badge-ration-match"
                  tone={matchLevelTone(ration.match_level)}
                  label={t(MATCH_LEVEL_KEYS[ration.match_level])}
                />
              ) : null}
            </View>
          )}
        </View>
      </Card>

      {/* Section 3: Feeding Program Card */}
      <Card testID="card-feeding-program">
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <WheatIcon size={18} color={colors.accentTeal} />
            <Text role="title" style={{ fontWeight: '700' }}>
              {t('cattle.workspace.feeding.program.title')}
            </Text>
          </View>

          {!program ? (
            <Text role="body" color="mutedForeground">
              {t('cattle.workspace.feeding.program.empty')}
            </Text>
          ) : (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text role="body" style={{ fontWeight: '700', flex: 1 }}>
                  {program.plan_name}
                </Text>
                <StatusBadge
                  testID="badge-program-via"
                  tone={matchLevelTone(program.via)}
                  label={t(MATCH_LEVEL_KEYS[program.via])}
                />
              </View>

              {program.conflict ? (
                <View
                  style={{
                    padding: 8,
                    borderRadius: radius.sm,
                    borderWidth: 1,
                    borderColor: colors.warningEdge,
                    backgroundColor: colors.warningTint,
                  }}
                >
                  <Text role="caption" color="warningText" style={{ fontWeight: '600' }}>
                    {t('cattle.workspace.feeding.program.conflict')}
                  </Text>
                </View>
              ) : null}

              <View
                style={{
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  overflow: 'hidden',
                }}
              >
                {program.lines.map((line, idx) => (
                  <View
                    key={line.line_id}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      borderBottomWidth: idx === program.lines.length - 1 ? 0 : 1,
                      borderBottomColor: colors.border,
                    }}
                  >
                    <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                      <Text role="body" style={{ fontWeight: '500' }}>
                        {line.name}
                      </Text>
                      {!line.stock_ok ? (
                        <Text role="caption" color="destructive" style={{ fontWeight: '600' }}>
                          · {t('cattle.workspace.feeding.program.noStock')}
                        </Text>
                      ) : null}
                    </View>
                    <Text role="body" color="mutedForeground" style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>
                      {t('cattle.workspace.feeding.program.kgPerDay', { kg: fmtNutrient(line.kg_per_day) })}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </View>
      </Card>

      {/* Section 4: Nutrition Targets Card */}
      <Card testID="card-nutrition-requirement">
        <View style={{ gap: 14 }}>
          {/* Header: Icon + Title + Single Manual Switch */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: radius.md,
                  backgroundColor: colors.successTint,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <SparklesIcon size={16} color={colors.primary} />
              </View>
              <Text role="title" style={{ fontWeight: '700', flexShrink: 1 }}>
                {t('cattle.workspace.feeding.nutritionTitle')}
              </Text>
            </View>

            {canUpdateFeed && calculated ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  minHeight: 48,
                  paddingHorizontal: 10,
                  borderRadius: radius.full,
                  borderWidth: 1,
                  borderColor: isManual || editorOpen ? colors.warningEdge : colors.border,
                  backgroundColor: isManual || editorOpen ? colors.warningTint : colors.muted,
                }}
              >
                <Text role="label" style={{ fontWeight: '600' }}>
                  {t('cattle.workspace.feeding.mode.manual')}
                </Text>
                <Switch
                  testID="manual-override-switch"
                  accessibilityLabel={t('cattle.workspace.feeding.mode.manual')}
                  value={isManual || editorOpen}
                  onValueChange={handleSwitchChange}
                  trackColor={{ false: colors.border, true: colors.warning }}
                  thumbColor={colors.card}
                />
              </View>
            ) : null}
          </View>

          {!calculated || !activeProfile ? (
            <Text role="body" color="mutedForeground">
              {t('cattle.workspace.feeding.noRequirements')}
            </Text>
          ) : editorOpen ? (
            <InlineOverrideEditor
              cattleId={detail.id}
              calculated={calculated}
              baseRow={activeRow ?? reqDetail?.last ?? null}
              resolvedRequirements={manualProfile}
              initialNote={activeRow?.note ?? manualInfo?.note ?? null}
              onCancel={() => setEditorOpen(false)}
              onSaved={() => {
                setEditorOpen(false);
                setHistoryRows(null);
                onRefreshFeeding?.();
              }}
            />
          ) : (
            <>
              {/* Mode Status Banner */}
              {isManual ? (
                <View
                  testID="banner-manual-status"
                  style={{
                    gap: 8,
                    padding: 12,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: colors.warningEdge,
                    backgroundColor: colors.warningTint,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text role="label" style={{ fontWeight: '700', color: colors.foreground }}>
                        {t('cattle.workspace.feeding.status.manual')}
                      </Text>
                      {activeRow?.set_by_name && activeRow.effective_from ? (
                        <Text role="caption" color="foreground">
                          {t('cattle.workspace.feeding.status.manualBy', {
                            name: activeRow.set_by_name,
                            date: formatIsoDate(format, activeRow.effective_from),
                          })}
                        </Text>
                      ) : activeRow?.effective_from ? (
                        <Text role="caption" color="foreground">
                          {t('cattle.workspace.feeding.status.manualDate', {
                            date: formatIsoDate(format, activeRow.effective_from),
                          })}
                        </Text>
                      ) : null}
                      {(manualInfo?.note ?? activeRow?.note) ? (
                        <Text role="caption" color="foreground">
                          {t('cattle.workspace.feeding.status.note', {
                            note: (manualInfo?.note ?? activeRow?.note)!,
                          })}
                        </Text>
                      ) : null}
                    </View>

                    {canUpdateFeed ? (
                      <Button
                        testID="btn-edit-override"
                        variant="secondary"
                        size="md"
                        fullWidth={false}
                        label={t('cattle.workspace.feeding.edit')}
                        onPress={() => setEditorOpen(true)}
                      />
                    ) : null}
                  </View>

                  {manualInfo?.stale ? (
                    <View
                      testID="banner-stale-warning"
                      style={{
                        padding: 8,
                        borderRadius: radius.sm,
                        borderWidth: 1,
                        borderColor: colors.warningEdge,
                        backgroundColor: colors.card,
                      }}
                    >
                      <Text role="caption" color="warningText" style={{ fontWeight: '600' }}>
                        {manualInfo.animal_type_changed
                          ? t('cattle.workspace.feeding.stale.type')
                          : t('cattle.workspace.feeding.stale.drift', {
                              pct: Math.round(
                                Math.max(manualInfo.drift.dm_pct, manualInfo.drift.cp_pct, manualInfo.drift.me_pct),
                              ),
                            })}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View
                  testID="banner-calculated-status"
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.muted,
                  }}
                >
                  <Text role="caption" color="mutedForeground" style={{ fontWeight: '600' }}>
                    {t('cattle.workspace.feeding.status.calculated')}
                  </Text>
                </View>
              )}

              {/* 3-Stat Hero Summary */}
              <View testID="hero-nutrition-summary" style={{ flexDirection: 'row', gap: 8 }}>
                {(
                  [
                    {
                      id: 'dm',
                      label: t('cattle.workspace.feeding.hero.dryMatter'),
                      val: activeProfile.dm_kg,
                      calcVal: calculated.dm_kg,
                      unit: 'kg',
                    },
                    {
                      id: 'cp',
                      label: t('cattle.workspace.feeding.hero.crudeProtein'),
                      val: activeProfile.cp_kg,
                      calcVal: calculated.cp_kg,
                      unit: 'kg',
                    },
                    {
                      id: 'me',
                      label: t('cattle.workspace.feeding.hero.energy'),
                      val: activeProfile.me_mj,
                      calcVal: calculated.me_mj,
                      unit: 'MJ',
                    },
                  ] as const
                ).map((item) => {
                  const diff = isManual ? diffPct(item.val, item.calcVal) : null;
                  const change = formatChangePct(diff);
                  return (
                    <View
                      key={item.id}
                      testID={`hero-tile-${item.id}`}
                      style={{
                        flex: 1,
                        padding: 10,
                        borderRadius: radius.md,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.muted,
                        gap: 4,
                      }}
                    >
                      <Text role="caption" color="mutedForeground" numberOfLines={1}>
                        {item.label}
                      </Text>
                      <Text role="title" style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                        {fmtNutrient(item.val)}{' '}
                        <Text role="caption" color="mutedForeground" style={{ fontWeight: '600' }}>
                          {item.unit}
                        </Text>
                      </Text>
                      {change ? (
                        <Text
                          role="caption"
                          color={diff !== null && Math.abs(diff) > 20 ? 'warningText' : 'mutedForeground'}
                          style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}
                        >
                          {change}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              {/* Progressive Disclosure: View all 16 nutrients */}
              <View style={{ gap: 12 }}>
                <PressableSurface
                  testID="btn-toggle-full-profile"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: fullProfileOpen }}
                  pressedStyle="overlay"
                  onPress={() => setFullProfileOpen((o) => !o)}
                  style={{
                    minHeight: 48,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingHorizontal: 12,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                  }}
                >
                  <Text role="label" style={{ fontWeight: '600', color: colors.primary }}>
                    {t(
                      fullProfileOpen
                        ? 'cattle.workspace.feeding.profile.hideAll'
                        : 'cattle.workspace.feeding.profile.showAll',
                    )}
                  </Text>
                  {fullProfileOpen ? (
                    <ChevronUpIcon size={16} color={colors.primary} />
                  ) : (
                    <ChevronDownIcon size={16} color={colors.primary} />
                  )}
                </PressableSurface>

                {fullProfileOpen ? (
                  <View testID="section-full-profile" style={{ gap: 12 }}>
                    {PROFILE_SECTIONS.map((section) => (
                      <View key={section.key} testID={`section-nutrition-${section.key}`} style={{ gap: 6 }}>
                        <Text
                          role="caption"
                          color="mutedForeground"
                          style={{ fontWeight: '700', textTransform: 'uppercase' }}
                        >
                          {t(section.titleKey)}
                        </Text>

                        <View
                          style={{
                            borderRadius: radius.md,
                            borderWidth: 1,
                            borderColor: colors.border,
                            backgroundColor: colors.card,
                            overflow: 'hidden',
                          }}
                        >
                          {section.rows.map((row, idx) => {
                            const calcVal = calculated[row.reqKey];
                            const manualVal = manualProfile ? manualProfile[row.reqKey] : undefined;
                            const diff = isManual ? diffPct(manualVal, calcVal) : null;
                            const changeLabel = formatChangePct(diff);
                            const isLast = idx === section.rows.length - 1;

                            return (
                              <View
                                key={row.reqKey}
                                style={{
                                  paddingHorizontal: 12,
                                  paddingVertical: 10,
                                  borderBottomWidth: isLast ? 0 : 1,
                                  borderBottomColor: colors.border,
                                  gap: 4,
                                }}
                              >
                                <View
                                  style={{
                                    flexDirection: 'row',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: 8,
                                  }}
                                >
                                  <Text role="body" style={{ fontWeight: '500', flex: 1 }}>
                                    {t(row.labelKey)}
                                  </Text>

                                  <Text role="body" style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                                    {fmtNutrient(isManual ? manualVal : calcVal)} {row.unit}
                                  </Text>
                                </View>

                                {isManual ? (
                                  <View
                                    style={{
                                      flexDirection: 'row',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      gap: 8,
                                    }}
                                  >
                                    <Text role="caption" color="mutedForeground">
                                      {t('cattle.workspace.feeding.col.calculated')}: {fmtNutrient(calcVal)} {row.unit}
                                    </Text>
                                    {changeLabel ? (
                                      <StatusBadge
                                        tone={diff !== null && Math.abs(diff) > 20 ? 'warning' : 'neutral'}
                                        label={changeLabel}
                                      />
                                    ) : null}
                                  </View>
                                ) : null}
                              </View>
                            );
                          })}
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>

              {/* Collapsible "How this is calculated" (Calculated mode only) */}
              {!isManual && calculated.breakdown ? (
                <BreakdownSection
                  breakdown={calculated.breakdown}
                  open={breakdownOpen}
                  onToggle={() => setBreakdownOpen((o) => !o)}
                />
              ) : null}
            </>
          )}

          {/* Collapsible Override History */}
          <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
            <PressableSurface
              testID="btn-toggle-history"
              accessibilityRole="button"
              accessibilityState={{ expanded: historyOpen }}
              pressedStyle="overlay"
              onPress={handleToggleHistory}
              style={{
                minHeight: 48,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 8,
                borderRadius: radius.md,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ClockIcon size={16} color={colors.primary} />
                <Text role="label" style={{ fontWeight: '600' }}>
                  {t('cattle.workspace.feeding.history.toggle')}
                </Text>
              </View>
              {historyOpen ? (
                <ChevronUpIcon size={16} color={colors.mutedForeground} />
              ) : (
                <ChevronDownIcon size={16} color={colors.mutedForeground} />
              )}
            </PressableSurface>

            {historyOpen ? (
              <View testID="section-override-history" style={{ gap: 8, paddingTop: 8 }}>
                {historyLoading ? (
                  <SkeletonList rows={2} />
                ) : historyError ? (
                  <Button
                    variant="secondary"
                    size="md"
                    label={t('cattle.workspace.feeding.history.loadError')}
                    onPress={() => {
                      void loadHistory();
                    }}
                  />
                ) : !historyRows || historyRows.length === 0 ? (
                  <Text role="caption" color="mutedForeground" style={{ paddingHorizontal: 8 }}>
                    {t('cattle.workspace.feeding.history.empty')}
                  </Text>
                ) : (
                  historyRows.map((item) => (
                    <View
                      key={item.id}
                      style={{
                        padding: 10,
                        borderRadius: radius.md,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.muted,
                        gap: 4,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <Text role="caption" style={{ fontWeight: '600', flex: 1 }}>
                          {formatIsoDate(format, item.effective_from)} –{' '}
                          {item.effective_to
                            ? formatIsoDate(format, item.effective_to)
                            : t('cattle.workspace.feeding.history.now')}
                        </Text>
                        <StatusBadge
                          tone={item.effective_to ? 'neutral' : 'warning'}
                          label={
                            item.end_reason
                              ? t(END_REASON_KEYS[item.end_reason])
                              : t('cattle.workspace.feeding.history.current')
                          }
                        />
                      </View>
                      <Text role="caption" color="foreground" style={{ fontVariant: ['tabular-nums'] }}>
                        {t('cattle.workspace.feeding.status.calculatedSummary', {
                          dm: fmtNutrient(item.dm_kg),
                          cp: fmtNutrient(item.cp_kg),
                          me: fmtNutrient(item.me_mj),
                        })}
                      </Text>
                      {item.note ? (
                        <Text role="caption" color="mutedForeground">
                          {item.note}
                        </Text>
                      ) : null}
                      {item.set_by_name ? (
                        <Text role="caption" color="mutedForeground">
                          {t('cattle.workspace.feeding.history.setBy', { name: item.set_by_name })}
                        </Text>
                      ) : null}
                    </View>
                  ))
                )}
              </View>
            ) : null}
          </View>
        </View>
      </Card>

      {/* Turn Off Manual Confirmation Sheet */}
      <ConfirmSheet
        visible={confirmOffOpen}
        title={t('cattle.workspace.feeding.turnOffTitle')}
        message={t('cattle.workspace.feeding.turnOffDescription')}
        confirmLabel={t('cattle.workspace.feeding.turnOffConfirm')}
        loading={turningOff}
        onConfirm={() => {
          void handleConfirmTurnOff();
        }}
        onCancel={() => setConfirmOffOpen(false)}
      />
    </View>
  );
}

interface InlineOverrideEditorProps {
  cattleId: string;
  calculated: FeedRequirementProfile;
  baseRow: RequirementOverrideRow | null;
  resolvedRequirements: FeedRequirementProfile | null;
  initialNote?: string | null;
  onCancel: () => void;
  onSaved: () => void;
}

function InlineOverrideEditor({
  cattleId,
  calculated,
  baseRow,
  resolvedRequirements,
  initialNote,
  onCancel,
  onSaved,
}: InlineOverrideEditorProps) {
  const { client } = useAuth();
  const { t } = useLocale();
  const { colors } = useTheme();
  const toast = useOptionalToast();

  const [values, setValues] = useState<ProfileFormValues>(() =>
    formDefaults(calculated, { row: baseRow, resolved: resolvedRequirements, note: initialNote }),
  );
  const [errors, setErrors] = useState<Partial<Record<EditableKey, MessageKey>>>({});
  const [moreNutrientsOpen, setMoreNutrientsOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setValues(formDefaults(calculated, { row: baseRow, resolved: resolvedRequirements, note: initialNote }));
    setErrors({});
  }, [calculated, baseRow, resolvedRequirements, initialNote]);

  const nums = parseFormNumbers(values);

  const handleChange = (key: EditableKey, text: string) => {
    setValues((prev) => ({ ...prev, [key]: text }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleSubmit = async () => {
    const nextErrors = validateOverrideForm(values);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      const hasSecondaryError = SECONDARY_INPUT_ROWS.some((r) => nextErrors[r.formKey]);
      if (hasSecondaryError) {
        setMoreNutrientsOpen(true);
      }
      return;
    }

    setSubmitting(true);
    try {
      const parsedNums = parseFormNumbers(values);
      const trimmedNote = values.note.trim();
      await client.request('PUT', `/feed/cattle/${encodeURIComponent(cattleId)}/requirement-override`, {
        body: {
          dmKg: parsedNums.dmKg,
          cpKg: parsedNums.cpKg,
          meMj: parsedNums.meMj,
          ndfKg: parsedNums.ndfKg,
          ndfMaxKg: parsedNums.ndfMaxKg,
          adfKg: parsedNums.adfKg,
          fatKg: parsedNums.fatKg,
          tdnKg: parsedNums.tdnKg,
          calciumKg: parsedNums.calciumKg,
          phosphorusKg: parsedNums.phosphorusKg,
          rdpPct: parsedNums.rdpPct,
          rupPct: parsedNums.rupPct,
          ...(trimmedNote ? { note: trimmedNote } : {}),
        },
      });
      toast?.show({ message: t('cattle.workspace.feeding.form.savedToast') });
      onSaved();
    } catch {
      toast?.show({ message: t('cattle.workspace.feeding.genericError'), tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const renderInputRow = (row: InputRow) => {
    const label = t(row.labelKey);
    const calcVal = calculated[row.reqKey];
    const changed = calcVal != null && values[row.formKey] !== asField(calcVal);
    const errKey = errors[row.formKey];

    return (
      <View key={row.formKey} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs }}>
        <View style={{ flex: 1 }}>
          <TextField
            testID={`override-input-${row.formKey}`}
            label={label}
            unit={row.unit}
            value={values[row.formKey]}
            onChangeText={(text) => handleChange(row.formKey, text)}
            keyboardType="decimal-pad"
            inputMode="decimal"
            hint={`${t('cattle.workspace.feeding.col.calculated')}: ${fmtNutrient(calcVal)} ${row.unit}`}
            error={errKey ? t(errKey) : undefined}
            disabled={submitting}
          />
        </View>
        <PressableSurface
          testID={`override-reset-${row.formKey}`}
          accessibilityRole="button"
          accessibilityLabel={t('cattle.workspace.feeding.form.resetRow', { nutrient: label })}
          disabled={!changed || calcVal == null || submitting}
          pressedStyle="overlay"
          onPress={() => {
            if (calcVal != null) {
              handleChange(row.formKey, asField(calcVal));
            }
          }}
          style={{
            marginTop: 26,
            width: 48,
            height: 48,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.muted,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: !changed || calcVal == null || submitting ? 0.35 : 1,
          }}
        >
          <RotateCcwIcon size={16} color={colors.foreground} />
        </PressableSurface>
      </View>
    );
  };

  return (
    <View
      testID="inline-override-editor"
      style={{
        gap: spacing.md,
        padding: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.warningEdge,
        backgroundColor: colors.card,
      }}
    >
      <Text role="label" style={{ fontWeight: '700' }}>
        {t('cattle.workspace.feeding.form.title')}
      </Text>

      {/* Core 3 Targets */}
      <View style={{ gap: spacing.sm }}>
        <Text role="caption" color="mutedForeground" style={{ fontWeight: '700', textTransform: 'uppercase' }}>
          {t('cattle.workspace.feeding.form.coreTargets')}
        </Text>
        <View style={{ gap: spacing.md }}>
          {CORE_INPUT_ROWS.map(renderInputRow)}
        </View>
      </View>

      {/* Note */}
      <TextField
        testID="override-input-note"
        label={t('cattle.workspace.feeding.form.note')}
        placeholder={t('cattle.workspace.feeding.form.notePlaceholder')}
        value={values.note}
        onChangeText={(text) => setValues((prev) => ({ ...prev, note: text }))}
        maxLength={300}
        optional
        disabled={submitting}
      />

      {/* Live Derived Preview */}
      <View
        testID="inline-override-derived-preview"
        style={{
          gap: 6,
          padding: spacing.sm,
          borderRadius: radius.sm,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.muted,
        }}
      >
        <Text role="caption" color="mutedForeground" style={{ fontWeight: '700', textTransform: 'uppercase' }}>
          {t('cattle.workspace.feeding.form.derivedPreview')}
        </Text>
        {DERIVED_ROWS.map((row) => {
          const liveVal = row.live(nums, calculated);
          return (
            <View
              key={row.reqKey}
              testID={`override-derived-${row.reqKey}`}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
            >
              <Text role="caption" color="mutedForeground" style={{ flex: 1 }}>
                {t(row.labelKey)}
              </Text>
              <Text role="caption" style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                {liveVal !== null && Number.isFinite(liveVal) ? `${fmtNutrient(liveVal)} ${row.unit}` : '—'}
              </Text>
            </View>
          );
        })}
      </View>

      {/* Collapsible Secondary 9 Nutrients */}
      <View
        style={{
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: 'hidden',
        }}
      >
        <PressableSurface
          testID="btn-toggle-more-nutrients"
          accessibilityRole="button"
          accessibilityState={{ expanded: moreNutrientsOpen }}
          pressedStyle="overlay"
          onPress={() => setMoreNutrientsOpen((o) => !o)}
          style={{
            minHeight: 48,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 12,
            backgroundColor: colors.muted,
          }}
        >
          <Text role="label" style={{ fontWeight: '600', flex: 1 }}>
            {t('cattle.workspace.feeding.form.moreNutrients')}
          </Text>
          {moreNutrientsOpen ? (
            <ChevronUpIcon size={16} color={colors.mutedForeground} />
          ) : (
            <ChevronDownIcon size={16} color={colors.mutedForeground} />
          )}
        </PressableSurface>

        {moreNutrientsOpen ? (
          <View
            testID="section-more-nutrients"
            style={{
              padding: spacing.md,
              gap: spacing.md,
              borderTopWidth: 1,
              borderTopColor: colors.border,
            }}
          >
            {SECONDARY_INPUT_ROWS.map(renderInputRow)}
          </View>
        ) : null}
      </View>

      {/* Save & Cancel */}
      <View style={{ gap: spacing.sm }}>
        <Button
          testID="override-save-btn"
          variant="primary"
          size="lg"
          label={submitting ? t('cattle.workspace.feeding.form.saving') : t('cattle.workspace.feeding.form.save')}
          loading={submitting}
          onPress={() => {
            void handleSubmit();
          }}
        />
        <Button
          testID="override-cancel-btn"
          variant="secondary"
          size="md"
          label={t('common.cancel')}
          disabled={submitting}
          onPress={onCancel}
        />
      </View>
    </View>
  );
}

function BreakdownSection({
  breakdown,
  open,
  onToggle,
}: {
  breakdown: FeedRequirementBreakdown;
  open: boolean;
  onToggle: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const groups = [
    ['dm', breakdown.dm, 'kg'],
    ['me', breakdown.me, 'MJ'],
    ['cp', breakdown.cp, 'kg'],
  ] as const;

  const hasEntries = groups.some(([, parts]) => Object.keys(parts).length > 0);
  if (!hasEntries) return null;

  return (
    <View
      style={{
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
        overflow: 'hidden',
      }}
    >
      <PressableSurface
        testID="btn-toggle-breakdown"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        pressedStyle="overlay"
        onPress={onToggle}
        style={{
          minHeight: 48,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 12,
        }}
      >
        <Text role="label" style={{ fontWeight: '600' }}>
          {t('cattle.workspace.feeding.breakdown.toggle')}
        </Text>
        {open ? (
          <ChevronUpIcon size={16} color={colors.mutedForeground} />
        ) : (
          <ChevronDownIcon size={16} color={colors.mutedForeground} />
        )}
      </PressableSurface>

      {open ? (
        <View
          testID="section-breakdown-details"
          style={{ gap: spacing.sm, padding: 12, borderTopWidth: 1, borderTopColor: colors.border }}
        >
          {groups.map(([key, parts, unit]) => {
            const entries = Object.entries(parts);
            if (entries.length === 0) return null;
            return (
              <View
                key={key}
                style={{
                  gap: 6,
                  padding: 10,
                  borderRadius: radius.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                }}
              >
                <Text role="caption" style={{ fontWeight: '700' }}>
                  {t(`cattle.workspace.feeding.breakdown.group.${key}`)}
                </Text>
                {entries.map(([part, value]) => (
                  <View key={part} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <Text role="caption" color="mutedForeground">
                      {BREAKDOWN_PART_KEYS[part] ? t(BREAKDOWN_PART_KEYS[part]) : part}
                    </Text>
                    <Text role="caption" style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>
                      {fmtNutrient(value)} {unit}
                    </Text>
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
