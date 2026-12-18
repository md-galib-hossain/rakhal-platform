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

/** One thin meter: nutrient name, what is left (or a tick when met), and the filled track. */
function Meter({ p, testID }: { p: NutrientProgress; testID: string }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const amount = useAmount();
  const fill = useStateColor()(p.state);
  return (
    <View style={{ minWidth: 0, gap: 4 }} testID={testID}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
        <Text role="caption" weight="semibold" numberOfLines={1} style={{ flexShrink: 1 }}>
          {t(METER_KEYS[p.nutrient])}
        </Text>
        {p.state === 'met' ? <Glyph name="check" size={16} color="success" /> : null}
      </View>
      <View
        style={{
          height: 8,
          borderRadius: tokens.radius.full,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: 'hidden',
        }}
      >
        <View style={{ width: `${Math.round(p.covered * 100)}%`, height: '100%', backgroundColor: fill }} />
      </View>
      <Text role="caption" color={p.state === 'met' ? 'foreground' : 'mutedForeground'} numberOfLines={1}>
        {p.state === 'met' ? t('feed.meterMet') : p.state === 'nodata' ? t('feed.meterNoData') : t('feed.meterLeft', { amount: amount(p.left, p.unit) })}
      </Text>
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

/** The card's nutrient block: the vital meters in two columns, and the small icon that opens every nutrient. */
export function NutrientStrip({ cow, name, onOpen, disabled }: NutrientStripProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const amount = useAmount();
  const stacked = useWindowDimensions().fontScale >= 1.3;
  const progress = nutrientProgress(cow);
  if (!progress) return null;
  const basis = stacked ? '100%' : '47%';
  const describe = (p: NutrientProgress) =>
    p.state === 'met'
      ? t('feed.meterMetA11y', { nutrient: t(METER_KEYS[p.nutrient]) })
      : p.state === 'nodata'
        ? t('feed.meterNoDataA11y', { nutrient: t(METER_KEYS[p.nutrient]) })
        : t('feed.meterA11y', { nutrient: t(METER_KEYS[p.nutrient]), pct: String(Math.round(p.covered * 100)), left: amount(p.left, p.unit) });
  return (
    <View
      testID={`feed-nutrients-${cow.cattle_id}`}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: tokens.spacing.md,
        rowGap: tokens.spacing.sm,
        padding: tokens.spacing.sm,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.muted,
      }}
    >
      {progress.map((p) => (
        <View key={p.nutrient} accessible accessibilityLabel={describe(p)} style={{ flexGrow: 1, flexBasis: basis, minWidth: 0 }}>
          <Meter p={p} testID={`feed-meter-${cow.cattle_id}-${p.nutrient}`} />
        </View>
      ))}
      <View style={{ flexGrow: 1, flexBasis: basis, minWidth: 0, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' }}>
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={t('feed.nutritionOpen', { name })}
          pressedStyle="overlay"
          onPress={onOpen}
          disabled={disabled}
          testID={`feed-nutrition-${cow.cattle_id}`}
          style={{
            minWidth: tokens.touchTarget.min,
            minHeight: tokens.touchTarget.min,
            borderRadius: tokens.radius.full,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <SparklesIcon size={20} color={colors.primary} />
        </PressableSurface>
      </View>
    </View>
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

/** One nutrient of the sheet: name, fed of need, a bar, and what is left (or why there is no figure). */
function DetailRowView({ row, testID }: { row: DetailRow; testID: string }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const amount = useAmount();
  const fill = useStateColor()(row.state);
  const name = t(DETAIL_KEYS[row.key]);
  const status =
    row.state === 'nodata'
      ? t('feed.meterNoData')
      : row.need === null
        ? t('feed.noTarget')
        : row.state === 'met'
          ? t('feed.meterMet')
          : t('feed.meterLeft', { amount: amount(row.left ?? 0, row.unit) });
  const figures = row.need === null ? amount(row.fed, row.unit) : t('feed.fedOfNeed', { fed: amount(row.fed, row.unit), need: amount(row.need, row.unit) });
  return (
    <View testID={testID} accessible accessibilityLabel={`${name}. ${figures}. ${status}`} style={{ gap: 4, paddingVertical: tokens.spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
        <Text role="label" weight="semibold" style={{ flexShrink: 1 }}>
          {name}
        </Text>
        <Text role="caption" color="mutedForeground" style={{ fontVariant: ['tabular-nums'], flexShrink: 0 }}>
          {figures}
        </Text>
      </View>
      {row.covered !== null ? (
        <View
          style={{
            height: 8,
            borderRadius: tokens.radius.full,
            backgroundColor: colors.muted,
            borderWidth: 1,
            borderColor: colors.border,
            overflow: 'hidden',
          }}
        >
          <View style={{ width: `${Math.round(row.covered * 100)}%`, height: '100%', backgroundColor: fill }} />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {row.state === 'met' ? <Glyph name="check" size={16} color="success" /> : null}
        {row.state === 'short' && row.need !== null ? <Glyph name="exclamation" size={16} color="warningText" /> : null}
        <Text role="caption" weight={row.state === 'short' ? 'semibold' : undefined} color={row.state === 'short' ? 'warningText' : 'mutedForeground'}>
          {status}
        </Text>
      </View>
    </View>
  );
}

function GroupView({ group, cattleId }: { group: DetailGroup; cattleId: string }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  return (
    <View testID={`feed-nutrition-group-${cattleId}-${group.key}`} style={{ gap: tokens.spacing.xs }}>
      <View
        style={{
          alignSelf: 'flex-start',
          paddingHorizontal: tokens.spacing.sm,
          paddingVertical: 4,
          borderRadius: tokens.radius.full,
          backgroundColor: groupTint(group.key, colors),
          borderWidth: 1,
          borderColor: colors.border,
        }}
      >
        <Text role="caption" weight="semibold">
          {t(GROUP_KEYS[group.key])}
        </Text>
      </View>
      <View style={{ borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: tokens.spacing.sm }}>
        {group.rows.map((row, i) => (
          <View key={row.key} style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.border }}>
            <DetailRowView row={row} testID={`feed-nutrition-row-${cattleId}-${row.key}`} />
          </View>
        ))}
      </View>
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
              <Text color="mutedForeground">{t('feed.nutritionHint')}</Text>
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
