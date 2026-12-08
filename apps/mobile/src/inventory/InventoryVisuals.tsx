/**
 * Inventory visual primitives (T-20261206-galib-06): the web-anatomy pieces the owner asked for —
 * a milk-can fill illustration (liquid level = current volume, the web `MilkBottleGauge` motif),
 * the milk "Statistics" panel (the web `milk-stats-card.tsx` rows), section headings, key/value
 * body rows, stat tiles and the bottom stat strip (the web nested "Stock" pill / green
 * "remaining straws" row).
 *
 * ADR-007: nothing here draws a shadow — every surface separates by a 1px border + a fill that
 * differs from its parent (page `background`, containers `card`, inner tiles `muted`, tint washes).
 * All colours are token values resolved from `useTheme()`; the combinations used are already
 * listed in `contrastPairs` (tokens.ts is not in this claim's paths, so nothing new is introduced).
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { ClipPath, Defs, Path, Rect } from 'react-native-svg';
import { MilkIcon } from '../assets/icons/MilkIcon.tsx';
import { Glyph, type GlyphName } from '../components/internal/Glyph.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { statusStyle, type StatusTone } from '../components/display/status-style.ts';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing } from '../theme/tokens.ts';
import { stockBadge, type MilkTankRow, type StockValue } from './inventory-model.ts';

/** Tone → wash fill + mark colour, identical to `status-style.ts` (keeps badges and strips in sync). */
const STRIP: Record<StatusTone, { fill: 'successTint' | 'warningTint' | 'destructiveTint' | 'infoTint' | 'muted'; mark: 'primaryText' | 'warningText' | 'destructiveText' | 'infoText' | 'mutedForeground' }> = {
  success: { fill: 'successTint', mark: 'primaryText' },
  warning: { fill: 'warningTint', mark: 'warningText' },
  destructive: { fill: 'destructiveTint', mark: 'destructiveText' },
  info: { fill: 'infoTint', mark: 'infoText' },
  neutral: { fill: 'muted', mark: 'mutedForeground' },
};

/* ------------------------------------------------------------------ stock badge (card top-right) */

/**
 * One glyph per stock value (owner sample, T-20261208-galib-04): In stock = check,
 * Low stock = alert (exclamation), Out of stock = x (close). `StatusBadge` picks its mark by
 * TONE, and the destructive tone is hard-mapped to exclamation there — the x belongs to stock
 * specifically, so the badge resolves its own glyph here while reusing `statusStyle()` fills
 * and mark colours, keeping badge and strip tones in lockstep.
 */
const STOCK_GLYPH: Record<StockValue, GlyphName> = {
  adequate: 'check',
  low: 'exclamation',
  out: 'close',
};

/**
 * Stock-status word + glyph for the top-right of a list card. Same metrics, tokens and colour
 * rules as `StatusBadge` (word always `foreground` on the tint, mark decorative, radius.md so a
 * wrapped Bangla word still reads as a badge). `maxWidth` keeps a long "Out of stock" at 200%
 * font scale from crushing the name column — the word wraps inside the badge instead.
 * No stock status → renders nothing (never a neutral placeholder badge).
 */
export function StockBadge({ status, testID }: { status: StockValue | null; testID?: string }) {
  const { t } = useLocale();
  const { colors } = useTheme();
  if (!status) return null;
  const badge = stockBadge(status);
  if (!badge) return null;
  const label = t(badge.labelKey);
  const look = statusStyle({ tone: badge.tone });
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={{
        alignSelf: 'flex-start',
        flexShrink: 0,
        maxWidth: '45%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        minHeight: 28,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: radius.md,
        backgroundColor: colors[look.fill],
        ...(look.border ? { borderWidth: 1, borderColor: colors[look.border] } : null),
      }}
    >
      <Glyph name={STOCK_GLYPH[status]} size={16} color={look.markColor} />
      <Text role="label" color="foreground" style={{ flexShrink: 1 }}>
        {label}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ milk can (hero visual) */

let canId = 0;

/**
 * Stylised milk can (web `MilkBottleGauge` counterpart): body outline in `inputBorder`, inner
 * wash in `muted`, liquid clipped to the can and rising with `fillPct`. The exact same figure is
 * always stated in text next to it (colour/level never alone).
 */
export function MilkCanFill({
  fillPct,
  liquidColor,
  testID,
  width = 104,
  height = 128,
}: {
  fillPct: number;
  liquidColor: string;
  testID: string;
  width?: number;
  height?: number;
}) {
  const { colors } = useTheme();
  const pct = Math.min(100, Math.max(0, fillPct));
  // Can drawn in a 100x124 viewBox: neck 12..30, body 30..116.
  const bodyTop = 34;
  const bodyBottom = 114;
  const inner = bodyBottom - bodyTop;
  const liquidTop = bodyBottom - (pct / 100) * inner;
  const id = `milkcan-${(canId += 1)}`;
  const bodyPath =
    'M34 12 L66 12 L66 20 C66 26 74 26 78 32 L78 104 C78 112 70 116 62 116 L38 116 C30 116 22 112 22 104 L22 32 C26 26 34 26 34 20 Z';
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width, height }}
    >
      <Svg viewBox="0 0 100 128" width="100%" height="100%">
        <Defs>
          <ClipPath id={id}>
            <Path d={bodyPath} />
          </ClipPath>
        </Defs>
        {/* Can body wash + outline */}
        <Path d={bodyPath} fill={colors.muted} stroke={colors.inputBorder} strokeWidth={2.5} />
        {/* Lid cap */}
        <Rect x={30} y={6} width={40} height={8} rx={4} fill={colors.card} stroke={colors.inputBorder} strokeWidth={2.5} />
        {/* Liquid fill up to the volume level */}
        {pct > 0 ? (
          <Rect
            x={16}
            y={liquidTop}
            width={68}
            height={bodyBottom - liquidTop + 6}
            fill={liquidColor}
            clipPath={`url(#${id})`}
          />
        ) : null}
        {/* Re-stroke outline over the liquid for a crisp edge */}
        <Path d={bodyPath} fill="none" stroke={colors.inputBorder} strokeWidth={2.5} />
      </Svg>
    </View>
  );
}

/* ------------------------------------------------------------------ semen physical-storage visuals */

/**
 * LN2 dewar (the Semen hero visual, T-20261208-galib-05): the owner asked the card to read as the
 * PHYSICAL model, so the vessel itself carries the numbers —
 *   · body fill from the bottom = straw occupancy (strawInStock / strawCapacity),
 *   · horizontal shelf lines = the canisters inside it (`canisterCount`, capped at 10 lines),
 *   · the slim tube on the left = the LN2 sight gauge (`ln2Pct`), ticked at 25 / 50 / 75 %.
 * Flat, outline-only, NO shadow (ADR-007). Purely decorative: `accessibilityElementsHidden`, and
 * every figure it draws is also written as text in the card, so colour/level is never the only
 * signal. `ln2Pct === null` (not recorded) draws an EMPTY gauge with a dash, never a guessed level.
 */
export function SemenDewarVisual({
  occupancyPct,
  ln2Pct,
  liquidColor,
  canisterCount = 0,
  testID,
  width = 92,
  height = 120,
}: {
  occupancyPct: number;
  ln2Pct: number | null;
  liquidColor: string;
  canisterCount?: number;
  testID: string;
  width?: number;
  height?: number;
}) {
  const { colors } = useTheme();
  const fill = Math.min(100, Math.max(0, occupancyPct));
  // Dewar drawn in a 100x128 viewBox: body 24..76 wide, 26..122 tall; sight glass 12..20 wide.
  const bodyTop = 26;
  const bodyBottom = 122;
  const bodyPath = 'M24 26 L76 26 L76 112 C76 118 70 122 64 122 L36 122 C30 122 24 118 24 112 Z';
  const inner = bodyBottom - bodyTop;
  const liquidTop = bodyBottom - (fill / 100) * inner;
  const shelves = Math.min(10, Math.max(0, Math.floor(canisterCount)));
  const gaugeTop = 32;
  const gaugeBottom = 116;
  const gaugeInner = gaugeBottom - gaugeTop;
  const ln2 = ln2Pct === null ? null : Math.min(100, Math.max(0, ln2Pct));
  const ln2Top = ln2 === null ? gaugeBottom : gaugeBottom - (ln2 / 100) * gaugeInner;
  const id = `dewar-${(canId += 1)}`;
  return (
    <View testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width, height }}>
      <Svg viewBox="0 0 100 128" width="100%" height="100%">
        <Defs>
          <ClipPath id={id}>
            <Path d={bodyPath} />
          </ClipPath>
        </Defs>
        {/* Lid + neck */}
        <Rect x={36} y={8} width={28} height={9} rx={4} fill={colors.card} stroke={colors.inputBorder} strokeWidth={2.5} />
        <Rect x={44} y={17} width={12} height={9} fill={colors.card} stroke={colors.inputBorder} strokeWidth={2.5} />
        {/* Body wash, then the straw occupancy rising from the bottom */}
        <Path d={bodyPath} fill={colors.muted} stroke="none" />
        {fill > 0 ? <Rect x={24} y={liquidTop} width={52} height={bodyBottom - liquidTop} fill={liquidColor} clipPath={`url(#${id})`} /> : null}
        {/* Canister shelves: one line per canister boundary (up to 10) */}
        {Array.from({ length: Math.max(0, shelves - 1) }, (_, i) => {
          const y = bodyTop + ((i + 1) / shelves) * inner;
          return <Rect key={`shelf-${i}`} x={24} y={y} width={52} height={1.5} fill={colors.inputBorder} clipPath={`url(#${id})`} />;
        })}
        {/* Re-stroke the outline over the fill so the vessel edge stays crisp */}
        <Path d={bodyPath} fill="none" stroke={colors.inputBorder} strokeWidth={2.5} />
        {/* LN2 sight gauge: outline, ticks, level */}
        <Rect x={12} y={gaugeTop} width={9} height={gaugeInner} rx={4.5} fill={colors.card} stroke={colors.inputBorder} strokeWidth={2} />
        {ln2 === null ? null : (
          <Rect x={13.5} y={ln2Top} width={6} height={gaugeBottom - ln2Top} rx={3} fill={colors.accentTeal} />
        )}
        {[25, 50, 75].map((tick) => (
          <Rect key={`tick-${tick}`} x={21} y={gaugeBottom - (tick / 100) * gaugeInner} width={4} height={1.5} fill={colors.inputBorder} />
        ))}
      </Svg>
    </View>
  );
}

/** Canister mark for the placement chip: a rack with three straws in it. */
export function CanisterMark({ size = 14, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={7} width={18} height={14} rx={3} stroke={color} strokeWidth={2} />
      <Rect x={7} y={3} width={10} height={4} rx={2} stroke={color} strokeWidth={2} />
      <Rect x={8} y={11} width={2} height={7} rx={1} fill={color} />
      <Rect x={11} y={11} width={2} height={7} rx={1} fill={color} />
      <Rect x={14} y={11} width={2} height={7} rx={1} fill={color} />
    </Svg>
  );
}

/** Goblet mark for the placement chip: the conical goblet a straw rack holds. */
export function GobletMark({ size = 14, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 4h14l-2 10a5 5 0 01-5 4 5 5 0 01-5-4L5 4z" stroke={color} strokeWidth={2} strokeLinejoin="round" />
      <Rect x={11} y={18} width={2} height={3} fill={color} />
    </Svg>
  );
}

/**
 * Straw count mark (T-20261208-galib-05): up to 5 straw strokes so the magnitude reads at a glance.
 * Decorative: the exact number is always the text next to it.
 */
export function StrawMark({ count, color }: { count: number; color: string }) {
  const strokes = Math.min(5, Math.max(1, Math.ceil(count / 10)));
  const gap = 5;
  const width = strokes * 3 + (strokes - 1) * (gap - 3);
  return (
    <Svg width={Math.max(12, width)} height={16} viewBox={`0 0 ${Math.max(12, width)} 16`} fill="none">
      {Array.from({ length: strokes }, (_, i) => (
        <Rect key={i} x={i * gap + 1} y={2} width={3} height={12} rx={1.5} fill={color} />
      ))}
    </Svg>
  );
}

/**
 * Cold (LN2) mark (T-20261208-galib-05): a six-spoke asterisk (vertical stroke + X) for the LN2
 * sight row on the tank card. Decorative — the row always carries the word "LN2" and the % number.
 * At 200% font scale the size is fixed (14dp) so the row stays on one line; the label wraps, the
 * bar collapses and the number keeps its place.
 */
export function ColdMark({ size = 14, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={11} y={2} width={2} height={20} rx={1} fill={color} />
      <Path d="M5 7.5 L19 16.5" stroke={color} strokeWidth={2} strokeLinecap="round" />
      <Path d="M19 7.5 L5 16.5" stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

/* ------------------------------------------------------------------ stats panel */

function StatIcon({ tone, testID }: { tone: 'info' | 'warning' | 'success'; testID: string }) {
  const { colors } = useTheme();
  const look = STRIP[tone];
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 34,
        height: 34,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors[look.mark],
        backgroundColor: colors[look.fill],
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <MilkIcon size={18} color={colors[look.mark]} />
    </View>
  );
}

function StatsRow({
  icon,
  label,
  value,
  large = false,
  testID,
}: {
  icon: 'info' | 'warning' | 'success' | null;
  label: string;
  value: string;
  large?: boolean;
  testID: string;
}) {
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      {icon ? <StatIcon tone={icon} testID={`${testID}-icon`} /> : null}
      <Text role={large ? 'title' : 'label'} color="mutedForeground" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text role={large ? 'h1' : 'title'} weight="semibold" color="foreground">
        {value}
      </Text>
    </View>
  );
}

export interface MilkTotals {
  totalL: number;
  sellableL: number;
  withholdingL: number;
  tankCount: number;
}

/** Pure so node tests can pin it: sums the active tank rows exactly like web `milk-stats-card.tsx`. */
export function computeMilkTotals(tanks: readonly MilkTankRow[]): MilkTotals {
  let sellableL = 0;
  let withholdingL = 0;
  for (const tank of tanks) {
    if (tank.tankType === 'SELLABLE') sellableL += tank.currentVolumeL;
    else withholdingL += tank.currentVolumeL;
  }
  return {
    totalL: sellableL + withholdingL,
    sellableL,
    withholdingL,
    tankCount: tanks.length,
  };
}

/**
 * "Statistics" container (web `milk-stats-card.tsx`): total current volume + sellable / withheld
 * rows with icons + a tanks line. Derived from the loaded tank rows only — no new routes.
 */
export function MilkStatsPanel({ totals }: { totals: MilkTotals }) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors } = useTheme();
  const litre = t('inventory.unit.litre');
  return (
    <View
      testID="inventory-milk-stats"
      style={{
        marginBottom: spacing.md,
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        padding: spacing.md,
        gap: spacing.md,
      }}
    >
      <Text role="title" weight="semibold" color="foreground">
        {t('inventory.milk.statsTitle')}
      </Text>
      <View
        style={{
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.md,
          padding: spacing.md,
          gap: spacing.md,
        }}
      >
        <StatsRow
          icon="success"
          label={t('inventory.milk.totalStock')}
          value={`${format.numberSafe(Math.round(totals.totalL))} ${litre}`}
          large
          testID="inventory-milk-stat-total"
        />
        <StatsRow
          icon="info"
          label={t('inventory.milkType.sellable')}
          value={`${format.numberSafe(Math.round(totals.sellableL))} ${litre}`}
          testID="inventory-milk-stat-sellable"
        />
        <StatsRow
          icon="warning"
          label={t('inventory.milkType.withholding')}
          value={`${format.numberSafe(Math.round(totals.withholdingL))} ${litre}`}
          testID="inventory-milk-stat-withholding"
        />
      </View>
      <Text role="caption" color="mutedForeground">
        {t('inventory.milk.tanksCount', { count: format.numberSafe(totals.tankCount) })}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ card anatomy pieces */

/** Section heading above a semen list block: tinted icon square + title + count word + optional action. */
export function SectionHeading({
  title,
  countText,
  icon,
  testID,
  action,
}: {
  title: string;
  countText: string | null;
  icon: ReactNode;
  testID: string;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          width: 30,
          height: 30,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.primaryEdge,
          backgroundColor: colors.successTint,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon}
      </View>
      <Text role="title" weight="semibold" color="foreground" style={{ flex: 1 }}>
        {title}
      </Text>
      {countText ? (
        <Text role="label" weight="semibold" color="mutedForeground" style={{ flexShrink: 0 }}>
          {countText}
        </Text>
      ) : null}
      {action ?? null}
    </View>
  );
}

/** Key/value body row (web "info rows"): muted label left, bold value right, both wrap. */
export function KVRow({ label, value, testID }: { label: string; value: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingVertical: spacing.xs,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      }}
    >
      <Text role="label" color="mutedForeground" style={{ flexShrink: 1 }}>
        {label}
      </Text>
      <Text role="label" weight="semibold" color="foreground" style={{ flexShrink: 1, textAlign: 'right' }}>
        {value}
      </Text>
    </View>
  );
}

/** Small square tile (web "InfoTile"): label above value, on the `muted` fill. */
export function StatTile({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        gap: 2,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.muted,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs + 2,
      }}
    >
      <Text role="caption" color="mutedForeground" numberOfLines={1}>
        {label}
      </Text>
      <Text role="label" weight="semibold" color="foreground" numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

/** Bottom stat strip (web nested "Stock" pill / green "remaining straws" row). `mark` carries a
 * decorative icon (e.g. `StrawMark`) so a magnitude glyph can lead the value; the number next to
 * it stays the only figure (colour/shape never alone). */
export function StatStrip({
  label,
  value,
  unit,
  tone,
  badge,
  mark,
  testID,
}: {
  label: string;
  value: string;
  unit: string | null;
  tone: StatusTone;
  badge: { word: string; tone: StatusTone } | null;
  mark?: ReactNode;
  testID: string;
}) {
  const { colors } = useTheme();
  const look = STRIP[tone];
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors[look.fill],
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        minHeight: 44,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text role="label" color="foreground" numberOfLines={1}>
          {label}
        </Text>
        {badge ? (
          <View style={{ paddingTop: 2 }}>
            <StatusBadge label={badge.word} tone={badge.tone} testID={`${testID}-badge`} />
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs, flexShrink: 0 }}>
        {mark ?? null}
        <Text role="h1" weight="semibold" color={look.mark}>
          {value}
        </Text>
        {unit ? (
          <Text role="caption" color="foreground">
            {unit}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Corner badge (T-20261207-galib-01): replaces the rotated diagonal ribbon — the owner found the
 * rotated band "didnt match with the shape properly", and a flush rotated-clip inside a rounded
 * corner is not reliably achievable in RN. This anchors a clean, bordered word-badge to the same
 * corner with the same radius token, no gaps, no overlap (the card gives its title row room).
 * Same successTint/primaryEdge pair as StatusBadge — colour never alone: the band carried the
 * word "Primary", so does this.
 */
export function CornerBadge({ label, testID }: { label: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: spacing.xs + 2,
        right: spacing.xs + 2,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.primaryEdge,
        backgroundColor: colors.successTint,
        paddingHorizontal: spacing.sm,
        paddingVertical: 3,
      }}
    >
      <Text role="caption" weight="semibold" color="primaryText">
        {label}
      </Text>
    </View>
  );
}
