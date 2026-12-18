/**
 * Nutrient views of the feeding screen (T-20261218-claude-03).
 *  - `NutrientStrip`: on the animal's card. One thin meter per VITAL nutrient (`CARD_NUTRIENTS`) showing how much of today's
 *    need is covered and what is left, plus a nutrition icon that opens the sheet. Replaces the single "Needs 5 kg more"
 *    pill: the card now shows where she stands on every vital nutrient, not only the worst one.
 *  - `FeedNutritionSheet`: every nutrient the server reports (dry matter, protein, energy): a progress ring, need / fed /
 *    left, and a status that is never colour alone (icon + words).
 * Server figures only (`remaining_requirement`, `confirmed_supply`); `nutrientProgress` compares them. No drop shadows
 * (ADR-007): fills and 1px borders only.
 */
import { View, useWindowDimensions } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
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
  CARD_NUTRIENTS,
  nutrientProgress,
  type FeedCow,
  type NutrientProgress,
  type NutrientState,
  type ShortNutrient,
} from './feed-model.ts';

const METER_KEYS: Record<ShortNutrient, MessageKey> = {
  dm: 'feed.meter.dm',
  cp: 'feed.meter.cp',
  me: 'feed.meter.me',
};

function useNutrientText() {
  const { t } = useLocale();
  const format = useFormat();
  const unit = (p: NutrientProgress) => (p.unit === 'MJ' ? t('feed.unitMj') : t('feed.kgUnit'));
  const amount = (value: number, p: NutrientProgress) => `${format.number(value, { fractionDigits: 1 })} ${unit(p)}`;
  const percent = (p: NutrientProgress) => format.number(Math.round(p.covered * 100));
  /** One sentence for a screen reader: the nutrient and where it stands. */
  const describe = (p: NutrientProgress) =>
    p.state === 'met'
      ? t('feed.meterMetA11y', { nutrient: t(METER_KEYS[p.nutrient]) })
      : t('feed.meterA11y', { nutrient: t(METER_KEYS[p.nutrient]), pct: percent(p), left: amount(p.left, p) });
  return { t, amount, percent, describe };
}

/** Fill colour of a meter or ring by state (never the only signal: a word and an icon sit next to it). */
function useStateColor() {
  const { colors } = useTheme();
  return (state: NutrientState): string => (state === 'met' ? colors.success : state === 'short' ? colors.warning : colors.border);
}

/** One thin meter: nutrient name, what is left (or a tick when met), and the filled track. */
function Meter({ p, testID }: { p: NutrientProgress; testID: string }) {
  const { colors, tokens } = useTheme();
  const { t, amount } = useNutrientText();
  const fill = useStateColor()(p.state);
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 4 }} testID={testID}>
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
        {p.state === 'met' ? t('feed.meterMet') : t('feed.meterLeft', { amount: amount(p.left, p) })}
      </Text>
    </View>
  );
}

export interface NutrientStripProps {
  cow: FeedCow;
  /** Her display name, for the screen reader. */
  name: string;
  onOpen: () => void;
  disabled?: boolean;
}

/** The card's nutrient row: the vital meters and the nutrition icon, all one tap target that opens the sheet. */
export function NutrientStrip({ cow, name, onOpen, disabled }: NutrientStripProps) {
  const { colors, tokens } = useTheme();
  const { t, describe } = useNutrientText();
  const stacked = useWindowDimensions().fontScale >= 1.3;
  const progress = nutrientProgress(cow);
  if (!progress) return null;
  const vital = progress.filter((p) => CARD_NUTRIENTS.includes(p.nutrient));
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={`${t('feed.nutritionOpen', { name })}. ${vital.map(describe).join('. ')}`}
      pressedStyle="overlay"
      onPress={onOpen}
      disabled={disabled}
      testID={`feed-nutrition-${cow.cattle_id}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.spacing.sm,
        minHeight: tokens.touchTarget.min,
        paddingVertical: tokens.spacing.xs,
        paddingLeft: tokens.spacing.sm,
        paddingRight: tokens.spacing.xs,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.muted,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, flexDirection: stacked ? 'column' : 'row', gap: stacked ? tokens.spacing.xs : tokens.spacing.md }}>
        {vital.map((p) => (
          <Meter key={p.nutrient} p={p} testID={`feed-meter-${cow.cattle_id}-${p.nutrient}`} />
        ))}
      </View>
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: tokens.radius.full,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <SparklesIcon size={18} color={colors.primary} />
      </View>
    </PressableSurface>
  );
}

const RING = 72;
const RING_STROKE = 8;

/** A progress ring with the covered percentage in the middle. */
function Ring({ p }: { p: NutrientProgress }) {
  const { colors } = useTheme();
  const { percent } = useNutrientText();
  const fill = useStateColor()(p.state);
  const r = (RING - RING_STROKE) / 2;
  const circumference = 2 * Math.PI * r;
  return (
    <View style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={RING} height={RING} style={{ position: 'absolute' }}>
        <Circle cx={RING / 2} cy={RING / 2} r={r} stroke={colors.muted} strokeWidth={RING_STROKE} fill="none" />
        {p.covered > 0 ? (
          <Circle
            cx={RING / 2}
            cy={RING / 2}
            r={r}
            stroke={fill}
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${circumference * p.covered} ${circumference}`}
            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
          />
        ) : null}
      </Svg>
      <Text role="label" weight="semibold" style={{ fontVariant: ['tabular-nums'] }}>
        {`${percent(p)}%`}
      </Text>
    </View>
  );
}

function Figure({ label, value, emphasis }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 72, minWidth: 0 }}>
      <Text role="caption" color="mutedForeground" numberOfLines={1}>
        {label}
      </Text>
      <Text role={emphasis ? 'title' : 'label'} weight="semibold" style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </View>
  );
}

function NutrientRow({ p, cattleId }: { p: NutrientProgress; cattleId: string }) {
  const { colors, tokens } = useTheme();
  const { t, amount, describe } = useNutrientText();
  return (
    <View
      testID={`feed-nutrition-row-${cattleId}-${p.nutrient}`}
      accessible
      accessibilityLabel={`${describe(p)}. ${t('feed.sheetNeed')} ${amount(p.need, p)}. ${t('feed.sheetFed')} ${amount(p.fed, p)}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.spacing.md,
        padding: tokens.spacing.sm,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: p.state === 'met' ? colors.success : colors.border,
        backgroundColor: colors.card,
      }}
    >
      <Ring p={p} />
      <View style={{ flex: 1, minWidth: 0, gap: tokens.spacing.xs }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.xs }}>
          <Text role="label" weight="semibold" style={{ flexShrink: 1 }}>
            {t(METER_KEYS[p.nutrient])}
          </Text>
          {p.state === 'met' ? (
            <StatusBadge tone="success" label={t('feed.meterMet')} />
          ) : p.state === 'short' ? (
            <StatusBadge tone="warning" label={t('feed.meterLeft', { amount: amount(p.left, p) })} />
          ) : (
            <StatusBadge tone="neutral" label={t('feed.nutritionNotFed')} />
          )}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
          <Figure label={t('feed.sheetNeed')} value={amount(p.need, p)} />
          <Figure label={t('feed.sheetFed')} value={amount(p.fed, p)} />
          <Figure label={t('feed.sheetLeft')} value={amount(p.left, p)} emphasis />
        </View>
      </View>
    </View>
  );
}

export interface FeedNutritionSheetProps {
  cow: FeedCow | null;
  onClose: () => void;
}

/** Everything the server says about the animal's nutrition today: one ring row per nutrient. */
export function FeedNutritionSheet({ cow, onClose }: FeedNutritionSheetProps) {
  const { colors, tokens } = useTheme();
  const { t } = useNutrientText();
  const progress = cow ? nutrientProgress(cow) : null;
  const name = cow ? (cow.name ?? cow.tag_number) : '';
  const allMet = progress !== null && progress.every((p) => p.state === 'met');
  return (
    <SheetModal visible={cow !== null} onRequestClose={onClose} testID="feed-nutrition-sheet">
      {cow === null ? null : (
        <View style={{ gap: tokens.spacing.sm }}>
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

          {progress === null ? (
            <Text color="mutedForeground" testID="feed-nutrition-empty">
              {t('feed.nutritionNoData')}
            </Text>
          ) : (
            <>
              <Text color={allMet ? 'foreground' : 'mutedForeground'} testID="feed-nutrition-summary">
                {allMet ? t('feed.nutritionAllMet') : t('feed.nutritionHint')}
              </Text>
              {progress.map((p) => (
                <NutrientRow key={p.nutrient} p={p} cattleId={cow.cattle_id} />
              ))}
            </>
          )}
        </View>
      )}
    </SheetModal>
  );
}
