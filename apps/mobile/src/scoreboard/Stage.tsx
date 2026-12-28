/**
 * The Scoreboard stage: an evening pasture that carries the header, the tabs and the podium, and ends in hills where the
 * list begins. Always dark green, in both themes, like a picture; text on it uses the `boardArt.onStage` colours.
 */
import type { ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { boardArt as art } from '../theme/mobile-only.ts';
import { radius, spacing, touchTarget } from '../theme/tokens.ts';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { BadgeArt, CupArt, FlameArt } from './BoardArt.tsx';
import { badgeShelf, changeText, points, type Badge, type Summary } from './scoreboard-model.ts';
import { useBoardText } from './useBoardText.ts';

const FILL = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

const DUSK = 96;

/** Behind the header: night green easing into the stage colour. The fill is a plain view, so it follows the content height. */
export function HeaderBackdrop() {
  return (
    <View pointerEvents="none" style={[FILL, { backgroundColor: art.stage }]}>
      <Svg width="100%" height={DUSK}>
        <Defs>
          <LinearGradient id="stageHeader" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={art.stageTop} />
            <Stop offset="1" stopColor={art.stage} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={DUSK} fill="url(#stageHeader)" />
      </Svg>
    </View>
  );
}

/** A round icon button in the header; gold when `on`. */
export function HeaderButton({
  label,
  on = false,
  disabled,
  onPress,
  testID,
  children,
}: {
  label: string;
  on?: boolean;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
  children: ReactNode;
}) {
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={label}
      pressedStyle="overlay"
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        width: touchTarget.min,
        height: touchTarget.min,
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: on ? art.gold : art.hillFront,
        backgroundColor: on ? art.gold : art.stageRaised,
      }}
    >
      {children}
    </PressableSurface>
  );
}

const RAYS = [-62, -40, -20, 0, 20, 40, 62];
const SPARKS = [
  [40, 40, 2], [78, 110, 1.4], [26, 170, 1.8], [118, 26, 1.5], [282, 30, 1.6], [330, 96, 2], [372, 44, 1.5], [384, 168, 1.8], [140, 70, 1.2], [262, 78, 1.2],
] as const;

/** Behind the podium: light rays from the winner's place. */
export function PodiumBackdrop() {
  return (
    <View pointerEvents="none" style={[FILL, { backgroundColor: art.stage }]}>
      <Svg width="100%" height="100%" viewBox="0 0 400 320" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <RadialGradient id="stageGlow" cx="200" cy="110" r="210" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={art.stageGlow} />
            <Stop offset="1" stopColor={art.stage} />
          </RadialGradient>
          <LinearGradient id="ray" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={art.gold} stopOpacity={0} />
            <Stop offset="1" stopColor={art.gold} stopOpacity={0.2} />
          </LinearGradient>
        </Defs>
        <Rect width={400} height={320} fill="url(#stageGlow)" />
        {RAYS.map((d) => (
          <Path key={d} d="M200 110 178 -190h44Z" fill="url(#ray)" transform={`rotate(${d} 200 110)`} />
        ))}
        {SPARKS.map(([x, y, r]) => (
          <Circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={art.gold} opacity={0.75} />
        ))}
      </Svg>
    </View>
  );
}

const EDGE = 36;

/** Hills: the end of the stage, the last one in the colour of the list below. */
export function StageEdge() {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" style={{ height: EDGE, backgroundColor: 'transparent' }}>
      <Svg width="100%" height={EDGE} viewBox="0 0 400 36" preserveAspectRatio="none">
        <Path d="M0 14C60 0 120 2 190 14S330 22 400 6v30H0Z" fill={art.hillBack} />
        <Path d="M0 22c70-14 130-10 200 0s140 6 200-8v22H0Z" fill={art.hillFront} />
        <Path d="M0 32c80-12 150-10 220-3s130 3 180-5v13H0Z" fill={colors.card} />
      </Svg>
    </View>
  );
}

/** Farm score, streak and badges, side by side; under each other at large text sizes. */
export function StageTiles({
  summary,
  badges,
  onScore,
  onBadges,
}: {
  summary: Summary;
  badges: Badge[] | null;
  onScore: () => void;
  onBadges: () => void;
}) {
  const { t } = useBoardText();
  const format = useFormat();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  const n = (value: number) => points(value, format);
  const locked =
    summary.score === null
      ? t('board.farmLocked', { needed: n(summary.minLoggedDays), window: n(summary.windowDays), logged: n(summary.loggedDays) })
      : null;
  const shelf = badgeShelf(badges ?? []);
  const earned = shelf.filter((b) => b.earned.length > 0).length;
  const tiles = [
    {
      key: 'board-farm-score',
      icon: <CupArt size={26} />,
      value: summary.score === null ? '—' : n(summary.score),
      caption: t('board.farmScore'),
      label: [
        t('board.farmScore'),
        summary.score === null ? t('aqr.noScore') : t('aqr.partPoints', { points: n(summary.score), max: n(100) }),
        locked ?? changeText(summary.score, summary.previousScore, t, format),
      ],
      hint: t('board.farmHint'),
      onPress: onScore,
    },
    {
      key: 'board-streak',
      icon: <FlameArt size={26} />,
      value: format.numberSafe(summary.streakDays),
      caption: t('board.streakShort'),
      label: [t('board.streak'), t('board.streakDays', { count: format.numberSafe(summary.streakDays) })],
      hint: t('board.badgesOpen'),
      onPress: onBadges,
    },
    {
      key: 'board-badges',
      icon: <BadgeArt code={shelf[0]!.code} earned={earned > 0} size={24} />,
      value: badges === null ? '—' : `${format.numberSafe(earned)}/${format.numberSafe(shelf.length)}`,
      caption: t('board.badges'),
      label: [t('board.badges'), badges === null ? null : t('aqr.partPoints', { points: format.numberSafe(earned), max: format.numberSafe(shelf.length) })],
      hint: t('board.badgesOpen'),
      onPress: onBadges,
    },
  ];
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: stacked ? 'column' : 'row', gap: spacing.sm }}>
        {tiles.map((tile) => (
          <PressableSurface
            key={tile.key}
            accessibilityRole="button"
            accessibilityLabel={tile.label.filter(Boolean).join(', ')}
            accessibilityHint={tile.hint}
            pressedStyle="overlay"
            onPress={tile.onPress}
            testID={tile.key}
            style={{
              ...(stacked ? null : { flex: 1 }),
              minHeight: touchTarget.primary,
              paddingHorizontal: spacing.sm,
              paddingVertical: spacing.sm,
              borderRadius: radius.lg,
              borderWidth: 1,
              borderColor: art.hillFront,
              backgroundColor: art.stageRaised,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              {tile.icon}
              <Text role="title" weight="semibold" style={{ color: art.gold, flexShrink: 1 }}>
                {tile.value}
              </Text>
            </View>
            <Text role="caption" style={{ color: art.onStage }}>
              {tile.caption}
            </Text>
          </PressableSurface>
        ))}
      </View>
      {locked ? <Text role="caption" style={{ color: art.onStageMuted }}>{locked}</Text> : null}
    </View>
  );
}

export interface StageTab<K extends string> {
  key: K;
  label: string;
  testID: string;
}

/** The three lists, as one gold-marked switch. */
export function StageSwitch<K extends string>({ tabs, value, onChange }: { tabs: readonly StageTab<K>[]; value: K; onChange: (key: K) => void }) {
  const stacked = shouldStack(useWindowDimensions().fontScale);
  return (
    <View style={{ flexDirection: stacked ? 'column' : 'row', padding: 3, borderRadius: radius.lg, backgroundColor: art.stageTop }}>
      {tabs.map((tab) => {
        const on = tab.key === value;
        return (
          <PressableSurface
            key={tab.key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            pressedStyle="overlay"
            onPress={() => onChange(tab.key)}
            testID={tab.testID}
            style={{
              ...(stacked ? null : { flex: 1 }),
              minHeight: touchTarget.min,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: spacing.xs,
              borderRadius: radius.md,
              backgroundColor: on ? art.gold : 'transparent',
            }}
          >
            <Text role="label" weight={on ? 'semibold' : undefined} style={{ color: on ? art.ink : art.onStage, textAlign: 'center', width: '100%' }}>
              {tab.label}
            </Text>
          </PressableSurface>
        );
      })}
    </View>
  );
}

/** Animal types or herd sizes: plain words, the chosen one underlined in gold. */
export function StageTabs<K extends string>({ tabs, value, onChange, label }: { tabs: readonly StageTab<K>[]; value: K; onChange: (key: K) => void; label: string }) {
  return (
    <View accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: spacing.sm }}>
      {tabs.map((tab) => {
        const on = tab.key === value;
        return (
          <PressableSurface
            key={tab.key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            pressedStyle="overlay"
            onPress={() => onChange(tab.key)}
            testID={tab.testID}
            style={{ minHeight: touchTarget.min, minWidth: touchTarget.min, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.sm, borderRadius: radius.md }}
          >
            <Text role="label" weight={on ? 'semibold' : undefined} style={{ color: on ? art.gold : art.onStageMuted }}>
              {tab.label}
            </Text>
            <View style={{ height: 3, width: 24, marginTop: 4, borderRadius: 2, backgroundColor: on ? art.gold : 'transparent' }} />
          </PressableSurface>
        );
      })}
    </View>
  );
}
