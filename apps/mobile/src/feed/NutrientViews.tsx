/**
 * Nutrient views of the feeding screen (T-20261218-claude-03).
 *  - `NutrientStrip`: on the animal's card. One thin meter for each of the five VITAL nutrients (dry matter, protein, energy,
 *    fat, fibre) showing what is left of today's need, and a small icon that opens the sheet.
 *  - `FeedNutritionSheet`: the whole profile for that animal and day, grouped as on the web (dry matter, protein, energy,
 *    fibres, minerals), loaded on open from `GET /feed/grid/cattle/:id/history` (need, fed, left per nutrient).
 * Server figures only; `nutrientProgress` / `detailGroups` compare them. A figure no fed feed carries is "No data", never
 * "0 kg". Colour is never the only signal: a tick, a word or a number sits beside it. No drop shadows (ADR-007).
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View, useWindowDimensions } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { SparklesIcon } from '../cattle/CattleIcons.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  detailGroups,
  nutrientProgress,
  type DetailGroup,
  type DetailGroupKey,
  type DetailKey,
  type DetailRow,
  type FeedCow,
  type NutrientProgress,
  type NutrientState,
  type VitalNutrient,
} from './feed-model.ts';

const METER_KEYS: Record<VitalNutrient, MessageKey> = {
  dm: 'feed.meter.dm',
  cp: 'feed.meter.cp',
  me: 'feed.meter.me',
  fat: 'feed.meter.fat',
  ndf: 'feed.meter.ndf',
};

const GROUP_KEYS: Record<DetailGroupKey, MessageKey> = {
  dm: 'feed.group.dm',
  protein: 'feed.group.protein',
  energy: 'feed.group.energy',
  fibers: 'feed.group.fibers',
  minerals: 'feed.group.minerals',
};

const DETAIL_KEYS: Record<DetailKey, MessageKey> = {
  dm: 'feed.detail.dm',
  cp: 'feed.detail.cp',
  rdp: 'feed.detail.rdp',
  rup: 'feed.detail.rup',
  me: 'feed.detail.me',
  fat: 'feed.detail.fat',
  starch: 'feed.detail.starch',
  tdn: 'feed.detail.tdn',
  ndf: 'feed.detail.ndf',
  adf: 'feed.detail.adf',
  calcium: 'feed.detail.calcium',
  phosphorus: 'feed.detail.phosphorus',
};

function useAmount() {
  const { t } = useLocale();
  const format = useFormat();
  return (value: number, unit: 'kg' | 'MJ') => `${format.number(value, { fractionDigits: 2 })} ${unit === 'MJ' ? t('feed.unitMj') : t('feed.kgUnit')}`;
}

/** Fill colour by state; "no data" and "nothing yet" stay neutral. */
function useStateColor() {
  const { colors } = useTheme();
  return (state: NutrientState): string => (state === 'met' ? colors.success : state === 'short' ? colors.warning : colors.border);
}

/** Fed / left as one two-segment bar: the filled part is what was supplied, the tinted rest is what is still missing. */
function StackedBar({ covered, state, height = 10 }: { covered: number; state: NutrientState; height?: number }) {
  const { colors, tokens } = useTheme();
  const fill = useStateColor()(state);
  const rest = state === 'met' ? colors.successTint : state === 'short' || state === 'none' ? colors.warningTint : colors.muted;
  return (
    <View
      style={{
        height,
        borderRadius: tokens.radius.full,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: rest,
        overflow: 'hidden',
        flexDirection: 'row',
      }}
    >
      <View style={{ width: `${Math.round(covered * 100)}%`, height: '100%', backgroundColor: fill }} />
    </View>
  );
}

/** The value at the end of a chart row: what is left, a tick when met, or "No data". */
function useRowValue() {
  const { t } = useLocale();
  const amount = useAmount();
  return (state: NutrientState, left: number, unit: 'kg' | 'MJ'): string =>
    state === 'met' ? t('feed.meterMet') : state === 'nodata' ? t('feed.meterNoData') : t('feed.meterLeft', { amount: amount(left, unit) });
}

/** One row of the card chart: name, the stacked bar, what is left. Stacks name over bar at large font scale. */
function ChartRow({ p, testID, large }: { p: NutrientProgress; testID: string; large: boolean }) {
  const { t } = useLocale();
  const value = useRowValue()(p.state, p.left, p.unit);
  const label = (
    <Text role="caption" weight="semibold" numberOfLines={1} style={large ? { flexShrink: 1 } : { width: 82 }}>
      {t(METER_KEYS[p.nutrient])}
    </Text>
  );
  const val = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2, minWidth: large ? undefined : 88 }}>
      {p.state === 'met' ? <Glyph name="check" size={16} color="success" /> : null}
      <Text role="caption" color={p.state === 'met' ? 'foreground' : 'mutedForeground'} numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </View>
  );
  if (large) {
    return (
      <View testID={testID} style={{ gap: 2 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          {label}
          {val}
        </View>
        <StackedBar covered={p.covered} state={p.state} />
      </View>
    );
  }
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {label}
      <View style={{ flex: 1, minWidth: 0 }}>
        <StackedBar covered={p.covered} state={p.state} />
      </View>
      {val}
    </View>
  );
}

export interface NutrientStripProps {
  cow: FeedCow;
  /** Her display name, for the screen reader. */
  name: string;
  /** Opens the nutrition sheet. */
  onOpen: () => void;
  disabled?: boolean;
}

/** One column of the strip: name, "fed/need unit", a thin bar. Fed, not "left": the bar's empty part is what is left. */
function NutrientColumn({ p, testID, first }: { p: NutrientProgress; testID: string; first: boolean }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const num = (v: number) => format.number(v, { fractionDigits: v >= 1 ? 1 : 2 });
  const fill = useStateColor()(p.state);
  return (
    <View
      testID={testID}
      style={{
        flex: 1,
        minWidth: 0,
        alignItems: 'center',
        gap: 3,
        paddingHorizontal: 2,
        borderLeftWidth: first ? 0 : 1,
        borderLeftColor: colors.border,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <Text role="caption" color="mutedForeground" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {t(METER_KEYS[p.nutrient])}
        </Text>
        {p.state === 'met' ? <Glyph name="check" size={16} color="success" /> : null}
      </View>
      <Text role="caption" weight="semibold" numberOfLines={1} style={{ fontVariant: ['tabular-nums'], fontSize: 12 }}>
        {p.state === 'nodata' ? t('feed.meterNoData') : `${num(p.fed)}/${num(p.need)}`}
      </Text>
      <View
        style={{
          alignSelf: 'stretch',
          height: 6,
          borderRadius: tokens.radius.full,
          backgroundColor: colors.border,
          overflow: 'hidden',
        }}
      >
        <View style={{ width: `${Math.round(p.covered * 100)}%`, height: '100%', backgroundColor: fill }} />
      </View>
    </View>
  );
}

/**
 * The card's nutrient block, as in the owner's reference: one tinted strip, five columns (dry matter, protein, energy,
 * fat, fibre), each "fed/need" over a thin bar (units: the sheet and the screen-reader text). Short bar = still to feed. The whole strip opens the sheet (48dp+);
 * the small sparkle at the end says so. At large font scale the columns would not fit, so it falls back to stacked rows.
 */
export function NutrientStrip({ cow, name, onOpen, disabled }: NutrientStripProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const amount = useAmount();
  const large = useWindowDimensions().fontScale >= 1.3;
  const progress = nutrientProgress(cow);
  if (!progress) return null;
  const describe = (p: NutrientProgress) =>
    p.state === 'met'
      ? t('feed.meterMetA11y', { nutrient: t(METER_KEYS[p.nutrient]) })
      : p.state === 'nodata'
        ? t('feed.meterNoDataA11y', { nutrient: t(METER_KEYS[p.nutrient]) })
        : t('feed.meterA11y', { nutrient: t(METER_KEYS[p.nutrient]), pct: String(Math.round(p.covered * 100)), left: amount(p.left, p.unit) });
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={`${t('feed.nutritionOpen', { name })}. ${progress.map(describe).join('. ')}`}
      pressedStyle="overlay"
      onPress={onOpen}
      disabled={disabled}
      testID={`feed-nutrition-${cow.cattle_id}`}
      style={{
        minHeight: tokens.touchTarget.min,
        justifyContent: 'center',
        paddingHorizontal: tokens.spacing.sm,
        paddingVertical: tokens.spacing.sm,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.muted,
      }}
    >
      {large ? (
        <View testID={`feed-nutrients-${cow.cattle_id}`} style={{ gap: 6 }}>
          {progress.map((p) => (
            <ChartRow key={p.nutrient} p={p} large testID={`feed-meter-${cow.cattle_id}-${p.nutrient}`} />
          ))}
        </View>
      ) : (
        <View testID={`feed-nutrients-${cow.cattle_id}`} style={{ flexDirection: 'row', alignItems: 'center' }}>
          {progress.map((p, i) => (
            <NutrientColumn key={p.nutrient} p={p} first={i === 0} testID={`feed-meter-${cow.cattle_id}-${p.nutrient}`} />
          ))}
        </View>
      )}
      {large ? null : (
        <View pointerEvents="none" style={{ position: 'absolute', top: 4, right: 4 }}>
          <SparklesIcon size={12} color={colors.primary} />
        </View>
      )}
    </PressableSurface>
  );
}

function groupTint(key: DetailGroupKey, colors: ReturnType<typeof useTheme>['colors']): string {
  switch (key) {
    case 'protein':
      return colors.infoTint;
    case 'energy':
      return colors.warningTint;
    case 'fibers':
      return colors.successTint;
    case 'minerals':
      return colors.accentPurpleTint;
    default:
      return colors.muted;
  }
}

/** A small pill that says where a nutrient stands: tick + Met, warning + what is left, or plain text. Never colour alone. */
function StatusPill({ row }: { row: DetailRow }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const amount = useAmount();
  const met = row.state === 'met';
  const short = row.state === 'short' && row.need !== null;
  const text =
    row.state === 'nodata'
      ? t('feed.meterNoData')
      : row.need === null
        ? t('feed.noTarget')
        : met
          ? t('feed.meterMet')
          : t('feed.meterLeft', { amount: amount(row.left ?? 0, row.unit) });
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: tokens.spacing.sm,
        paddingVertical: 3,
        borderRadius: tokens.radius.full,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: met ? colors.successTint : short ? colors.warningTint : colors.muted,
        flexShrink: 0,
      }}
    >
      {met ? <Glyph name="check" size={16} color="success" /> : null}
      {short ? <Glyph name="exclamation" size={16} color="warningText" /> : null}
      <Text role="caption" weight="semibold" color={short ? 'warningText' : met ? 'foreground' : 'mutedForeground'} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

/** One nutrient of the sheet: name and status pill, the stacked bar, and "fed of need" under it. */
function DetailRowView({ row, testID }: { row: DetailRow; testID: string }) {
  const { tokens } = useTheme();
  const { t } = useLocale();
  const amount = useAmount();
  const name = t(DETAIL_KEYS[row.key]);
  const figures = row.need === null ? amount(row.fed, row.unit) : t('feed.fedOfNeed', { fed: amount(row.fed, row.unit), need: amount(row.need, row.unit) });
  const status =
    row.state === 'nodata'
      ? t('feed.meterNoData')
      : row.need === null
        ? t('feed.noTarget')
        : row.state === 'met'
          ? t('feed.meterMet')
          : t('feed.meterLeft', { amount: amount(row.left ?? 0, row.unit) });
  return (
    <View testID={testID} accessible accessibilityLabel={`${name}. ${figures}. ${status}`} style={{ gap: 6, paddingVertical: tokens.spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
        <Text role="label" weight="semibold" style={{ flexShrink: 1 }}>
          {name}
        </Text>
        <StatusPill row={row} />
      </View>
      {row.covered !== null ? <StackedBar covered={row.covered} state={row.state} /> : null}
      <Text role="caption" color="mutedForeground" style={{ fontVariant: ['tabular-nums'] }}>
        {figures}
      </Text>
    </View>
  );
}

/** A group card: a tinted header band with the group name and how many of its targets are met, then its rows. */
function GroupView({ group, cattleId }: { group: DetailGroup; cattleId: string }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const targets = group.rows.filter((r) => r.need !== null);
  const met = targets.filter((r) => r.state === 'met').length;
  return (
    <View
      testID={`feed-nutrition-group-${cattleId}-${group.key}`}
      style={{ borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: 'hidden' }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: tokens.spacing.md,
          paddingVertical: tokens.spacing.sm,
          backgroundColor: groupTint(group.key, colors),
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
      >
        <Text role="label" weight="semibold">
          {t(GROUP_KEYS[group.key])}
        </Text>
        {targets.length > 0 ? (
          <Text role="caption" color="mutedForeground">
            {t('feed.groupMet', { met: String(met), total: String(targets.length) })}
          </Text>
        ) : null}
      </View>
      <View style={{ paddingHorizontal: tokens.spacing.md }}>
        {group.rows.map((row, i) => (
          <View key={row.key} style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.border }}>
            <DetailRowView row={row} testID={`feed-nutrition-row-${cattleId}-${row.key}`} />
          </View>
        ))}
      </View>
    </View>
  );
}

/** Top of the sheet: how many of today's targets are covered, as a segmented bar plus words. */
function SummaryCard({ groups }: { groups: DetailGroup[] }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const targets = groups.flatMap((g) => g.rows).filter((r) => r.need !== null);
  const met = targets.filter((r) => r.state === 'met').length;
  if (targets.length === 0) return null;
  return (
    <View
      testID="feed-nutrition-summary"
      style={{ gap: tokens.spacing.xs, padding: tokens.spacing.md, borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.muted }}
    >
      <Text role="title" weight="semibold">
        {t('feed.sheetSummary', { met: String(met), total: String(targets.length) })}
      </Text>
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {targets.map((r) => (
          <View
            key={r.key}
            style={{
              flex: 1,
              height: 8,
              borderRadius: tokens.radius.full,
              backgroundColor: r.state === 'met' ? colors.success : r.state === 'short' ? colors.warning : colors.border,
            }}
          />
        ))}
      </View>
      <Text role="caption" color="mutedForeground">
        {t('feed.nutritionHint')}
      </Text>
    </View>
  );
}

export interface FeedNutritionSheetProps {
  cow: FeedCow | null;
  /** Farm day `YYYY-MM-DD` the screen shows. */
  date: string;
  onClose: () => void;
}

type Load = 'loading' | 'ready' | 'error';

/** The animal's whole profile for the day: every nutrient, need / fed / left, grouped. Loaded on open (online-only). */
export function FeedNutritionSheet({ cow, date, onClose }: FeedNutritionSheetProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const { client } = useAuth();
  const [load, setLoad] = useState<Load>('loading');
  const [groups, setGroups] = useState<DetailGroup[] | null>(null);
  const cattleId = cow?.cattle_id ?? null;
  // The grid row changes when feeding is saved: refetch so the sheet never shows a stale day.
  const fedKg = cow?.confirmed_offered_kg ?? null;

  const fetchDetail = useCallback(async () => {
    if (!cattleId) return;
    setLoad('loading');
    try {
      const res = await client.get<unknown>(`/feed/grid/cattle/${encodeURIComponent(cattleId)}/history?date=${encodeURIComponent(date)}`);
      setGroups(detailGroups(res.data));
      setLoad('ready');
    } catch {
      setLoad('error');
    }
  }, [client, cattleId, date]);

  useEffect(() => {
    setGroups(null);
    void fetchDetail();
  }, [fetchDetail, fedKg]);

  const name = cow ? (cow.name ?? cow.tag_number) : '';
  return (
    <SheetModal visible={cow !== null} onRequestClose={onClose} testID="feed-nutrition-sheet" scrollable={false} heightFraction={0.88}>
      {cow === null ? null : (
        <View style={{ flexShrink: 1, gap: tokens.spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: tokens.radius.full,
                backgroundColor: colors.successTint,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <SparklesIcon size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <SheetTitle>{t('feed.nutritionTitle')}</SheetTitle>
              <Text role="caption" color="mutedForeground" numberOfLines={1}>
                {cow.name ? `${name} · ${cow.tag_number}` : name}
              </Text>
            </View>
          </View>

          {load === 'loading' ? (
            <View style={{ paddingVertical: tokens.spacing.lg }} testID="feed-nutrition-loading">
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : load === 'error' ? (
            <View style={{ gap: tokens.spacing.sm }} testID="feed-nutrition-error">
              <Text color="mutedForeground">{t('feed.nutritionLoadFailed')}</Text>
              <Button label={t('common.retry')} variant="secondary" onPress={() => void fetchDetail()} testID="feed-nutrition-retry" />
            </View>
          ) : groups === null ? (
            <Text color="mutedForeground" testID="feed-nutrition-empty">
              {t('feed.nutritionNoData')}
            </Text>
          ) : (
            <ScrollView style={{ flexShrink: 1, flexGrow: 0 }} contentContainerStyle={{ gap: tokens.spacing.md, paddingBottom: tokens.spacing.sm }} testID="feed-nutrition-list">
              <SummaryCard groups={groups} />
              {groups.map((g) => (
                <GroupView key={g.key} group={g} cattleId={cow.cattle_id} />
              ))}
            </ScrollView>
          )}
        </View>
      )}
    </SheetModal>
  );
}
