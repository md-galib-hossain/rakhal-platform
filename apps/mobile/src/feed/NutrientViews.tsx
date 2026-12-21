/**
 * Nutrient views of the feeding screen (T-20261218-claude-03).
 *  - `NutrientStrip`: on the animal's card. One thin meter for each of the five VITAL nutrients (dry matter, protein, energy,
 *    fat, fibre) showing what is left of today's need, and a small icon that opens the sheet.
 *  - `FeedNutritionSheet`: the whole profile for that animal and day, grouped as on the web (dry matter, protein, energy,
 *    fibres, minerals), loaded on open from `GET /feed/grid/cattle/:id/history` (need, fed, left per nutrient).
 * Server figures only; `nutrientProgress` / `detailGroups` compare them. A figure no fed feed carries is "No data", never
 * "0 kg". Colour is never the only signal: a tick, a word or a number sits beside it. No drop shadows (ADR-007).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, View, useWindowDimensions } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { AnimatedBar } from '../components/motion/AnimatedBar.tsx';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { CompletionMark } from '../components/motion/CompletionMark.tsx';
import { MOTION_MS } from '../components/motion/motion-math.ts';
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
  surplusOf,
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

/** Fill colour by state: met is the brand colour, short is amber; "no data" and "nothing yet" stay neutral. */
function useStateColor() {
  const { colors } = useTheme();
  return (state: NutrientState): string => (state === 'met' ? colors.primary : state === 'short' ? colors.warning : colors.border);
}

/** Fed / left as one two-segment bar: the filled part is what was supplied, the rest is what is still missing. It grows when `covered` changes. */
function StackedBar({ covered, state, fromZero = false, height = 10 }: { covered: number; state: NutrientState; fromZero?: boolean; height?: number }) {
  const { colors, tokens } = useTheme();
  const fill = useStateColor()(state);
  const rest = state === 'short' || state === 'none' ? colors.warningTint : colors.muted;
  return (
    <AnimatedBar
      fraction={covered}
      fillColor={fill}
      fromZero={fromZero}
      trackStyle={{ height, borderRadius: tokens.radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: rest }}
    />
  );
}

/** "Over" text shared by the card chart and the sheet: "+0.4 kg over". */
function useOverText() {
  const { t } = useLocale();
  const amount = useAmount();
  return (over: number, unit: 'kg' | 'MJ') => t('feed.metOver', { amount: amount(over, unit) });
}

/**
 * Where a nutrient stands, as quiet text (no pill): a ring-and-tick mark and "100%" (or "+0.4 kg over") when met, an
 * exclamation and "1.2 kg left" in amber when short, plain grey text otherwise. The "left" figure counts to its new value.
 * `fromZero`: the container is opening now (sheet), so the mark and the count run from the start.
 */
function StateNote({
  state,
  need,
  fed,
  left,
  unit,
  fromZero = false,
  testID,
}: {
  state: NutrientState;
  need: number | null;
  fed: number;
  left: number;
  unit: 'kg' | 'MJ';
  fromZero?: boolean;
  testID?: string;
}) {
  const { t } = useLocale();
  const format = useFormat();
  const amount = useAmount();
  const overText = useOverText();
  const metAtMount = useRef(state === 'met').current;
  const over = surplusOf(fed, need);
  const leftText = (n: number) => t('feed.meterLeft', { amount: amount(n, unit) });
  if (state === 'nodata') {
    return (
      <Text role="caption" color="mutedForeground" numberOfLines={1} testID={testID}>
        {t('feed.meterNoData')}
      </Text>
    );
  }
  if (need === null) {
    return (
      <Text role="caption" color="mutedForeground" numberOfLines={1} testID={testID}>
        {t('feed.noTarget')}
      </Text>
    );
  }
  if (state === 'met') {
    return (
      <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 }}>
        <CompletionMark settled={!fromZero && metAtMount} delayMs={MOTION_MS} />
        <AnimatedNumber
          role="caption"
          weight="semibold"
          numberOfLines={1}
          value={over}
          digits={2}
          fromZero={fromZero}
          format={(n) => (n > 0 ? overText(n, unit) : `${format.number(100)}%`)}
        />
      </View>
    );
  }
  const short = state === 'short';
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 }}>
      {short ? <Glyph name="exclamation" size={16} color="warningEdge" /> : null}
      <AnimatedNumber
        role="caption"
        weight={short ? 'semibold' : undefined}
        color={short ? 'warningText' : 'mutedForeground'}
        numberOfLines={1}
        value={left}
        digits={2}
        fromZero={fromZero}
        format={leftText}
      />
    </View>
  );
}

/** One row of the card chart: name, the stacked bar, where it stands. Stacks name over bar at large font scale. */
function ChartRow({ p, testID, large }: { p: NutrientProgress; testID: string; large: boolean }) {
  const { t } = useLocale();
  const label = (
    <Text role="caption" weight="semibold" numberOfLines={1} style={large ? { flexShrink: 1 } : { width: 82 }}>
      {t(METER_KEYS[p.nutrient])}
    </Text>
  );
  const val = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', minWidth: large ? undefined : 88 }}>
      <StateNote state={p.state} need={p.need} fed={p.fed} left={p.left} unit={p.unit} />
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

/** One column of the strip: name, "fed/need", a thin bar. Fed, not "left": the bar's empty part is what is left. Starts settled (a card scrolling in does not animate); a saved feeding makes the number count and the bar grow. */
function NutrientColumn({ p, testID, first }: { p: NutrientProgress; testID: string; first: boolean }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const digits = p.fed >= 1 ? 1 : 2;
  const needText = format.number(p.need, { fractionDigits: p.need >= 1 ? 1 : 2 });
  const fill = useStateColor()(p.state);
  const metAtMount = useRef(p.state === 'met').current;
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
      <Text role="caption" color="mutedForeground" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {t(METER_KEYS[p.nutrient])}
      </Text>
      {p.state === 'nodata' ? (
        <Text role="caption" weight="semibold" numberOfLines={1} style={{ fontSize: 12 }}>
          {t('feed.meterNoData')}
        </Text>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, maxWidth: '100%' }}>
          <AnimatedNumber
            role="caption"
            weight="semibold"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            style={{ fontSize: 12, flexShrink: 1 }}
            value={p.fed}
            digits={digits}
            format={(n) => `${format.number(n, { fractionDigits: digits })}/${needText}`}
          />
        </View>
      )}
      <View style={{ alignSelf: 'stretch' }}>
        <AnimatedBar
          fraction={p.covered}
          fillColor={fill}
          trackStyle={{ height: 6, borderRadius: tokens.radius.full, backgroundColor: colors.border }}
        />
        {/* Met: the completion mark sits on the end of the full bar (no layout change, so the figures keep their width). */}
        {p.state === 'met' ? (
          <View pointerEvents="none" style={{ position: 'absolute', right: 0, top: -6 }}>
            <CompletionMark size={18} fill={colors.muted} settled={metAtMount} delayMs={MOTION_MS} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The card's nutrient block, as in the owner's reference: one tinted strip, five columns (dry matter, protein, energy,
 * fat, fibre), each "fed/need" over a thin bar (units: the sheet and the screen-reader text). Short bar = still to feed. The whole strip opens the sheet (48dp+);
 * no icon. At large font scale the columns would not fit, so it falls back to stacked rows.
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

/** One nutrient of the sheet: name and where it stands (quiet text, no pill), the bar, and "fed of need" under it. All of it moves when the day changes. */
function DetailRowView({ row, testID }: { row: DetailRow; testID: string }) {
  const { tokens } = useTheme();
  const { t } = useLocale();
  const amount = useAmount();
  const overText = useOverText();
  const name = t(DETAIL_KEYS[row.key]);
  const over = surplusOf(row.fed, row.need);
  const figures = row.need === null ? amount(row.fed, row.unit) : t('feed.fedOfNeed', { fed: amount(row.fed, row.unit), need: amount(row.need, row.unit) });
  const status =
    row.state === 'nodata'
      ? t('feed.meterNoData')
      : row.need === null
        ? t('feed.noTarget')
        : row.state === 'met'
          ? over > 0
            ? `${t('feed.meterMet')}, ${overText(over, row.unit)}` // the screen reader gets what the eye sees: "+0.2 kg over"
            : t('feed.meterMet')
          : t('feed.meterLeft', { amount: amount(row.left ?? 0, row.unit) });
  const figureText = (n: number) =>
    row.need === null ? amount(n, row.unit) : t('feed.fedOfNeed', { fed: amount(n, row.unit), need: amount(row.need, row.unit) });
  return (
    <View testID={testID} accessible accessibilityLabel={`${name}. ${figures}. ${status}`} style={{ gap: 6, paddingVertical: tokens.spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
        <Text role="label" weight="semibold" style={{ flexShrink: 1 }}>
          {name}
        </Text>
        <StateNote state={row.state} need={row.need} fed={row.fed} left={row.left ?? 0} unit={row.unit} fromZero />
      </View>
      {row.covered !== null ? <StackedBar covered={row.covered} state={row.state} fromZero /> : null}
      <AnimatedNumber role="caption" color="mutedForeground" value={row.fed} digits={2} fromZero format={figureText} />
    </View>
  );
}

/** A group card: a tinted header band with the group name and how many of its targets are met, then its rows. */
function GroupView({ group, cattleId }: { group: DetailGroup; cattleId: string }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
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
        {/* flex: 1, not content width: Bangla semibold renders wider than Android measured, the last word wraps to a second line and the card (overflow hidden) crops it ("শুষ্ক" for "শুষ্ক পদার্থ"). See LESSONS 2026-12-18. */}
        <Text role="label" weight="semibold" style={{ flex: 1 }}>
          {t(GROUP_KEYS[group.key])}
        </Text>
        {targets.length > 0 ? (
          <AnimatedNumber
            role="caption"
            color="mutedForeground"
            value={met}
            digits={0}
            fromZero
            format={(n) => t('feed.groupMet', { met: format.number(n), total: format.number(targets.length) })}
          />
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
  const format = useFormat();
  const targets = groups.flatMap((g) => g.rows).filter((r) => r.need !== null);
  const met = targets.filter((r) => r.state === 'met').length;
  if (targets.length === 0) return null;
  return (
    <View
      testID="feed-nutrition-summary"
      style={{ gap: tokens.spacing.xs, padding: tokens.spacing.md, borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.muted }}
    >
      <AnimatedNumber
        role="title"
        weight="semibold"
        value={met}
        digits={0}
        fromZero
        format={(n) => t('feed.sheetSummary', { met: format.number(n), total: format.number(targets.length) })}
      />
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {targets.map((r) => (
          <View
            key={r.key}
            style={{
              flex: 1,
              height: 8,
              borderRadius: tokens.radius.full,
              backgroundColor: r.state === 'met' ? colors.primary : r.state === 'short' ? colors.warning : colors.border,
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

  const fetchDetail = useCallback(async (silent = false) => {
    if (!cattleId) return;
    if (!silent) setLoad('loading');
    try {
      const res = await client.get<unknown>(`/feed/grid/cattle/${encodeURIComponent(cattleId)}/history?date=${encodeURIComponent(date)}`);
      setGroups(detailGroups(res.data));
      setLoad('ready');
    } catch {
      setLoad('error');
    }
  }, [client, cattleId, date]);

  // A different animal or day starts clean (rows count up from 0). A saved feeding refetches silently, so the rows stay
  // mounted and their bars grow and numbers count from the old figure to the new one.
  useEffect(() => {
    setGroups(null);
    void fetchDetail();
  }, [fetchDetail]);
  const firstFed = useRef(fedKg);
  useEffect(() => {
    if (firstFed.current === fedKg) return;
    firstFed.current = fedKg;
    void fetchDetail(true);
  }, [fedKg, fetchDetail]);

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
