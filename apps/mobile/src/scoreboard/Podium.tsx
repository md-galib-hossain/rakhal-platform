/**
 * The first three places on the stage: second, first, third, each in a garland with a crown, a cowbell with the place
 * number and a hanging banner. Large text sizes use rows instead (see ScoreboardScreen), so a name never gets squeezed.
 */
import { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { useReduceMotion } from '../components/internal/useReduceMotion.ts';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { boardArt as art } from '../theme/mobile-only.ts';
import { radius, spacing } from '../theme/tokens.ts';
import { ChangeArrow, CowbellMedal, Crown, Garland, YouTag, type Metal, type PortraitKind } from './BoardArt.tsx';
import { PodiumBackdrop, StageEdge } from './Stage.tsx';
import { canOpen, metalOf, type BoardEntry } from './scoreboard-model.ts';
import { useEntryText } from './useEntryText.ts';

export interface PodiumProps {
  entries: readonly BoardEntry[];
  kind: PortraitKind;
  markOwn: boolean;
  onOpen?: (entry: BoardEntry) => void;
}

const RISE = 36;
/** Second and third hang lower than first. Set from the top, so a long name lengthens a banner and never lifts a place. */
const STEP = { second: 44, third: 58 };

export function Podium({ entries, kind, markOwn, onOpen }: PodiumProps) {
  const [first, second, third] = entries;
  return (
    <View testID="board-podium">
      <PodiumBackdrop />
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingTop: spacing.sm }}>
        {[second, first, third].map((entry, i) =>
          entry ? (
            <Place key={entry.id} entry={entry} centre={i === 1} drop={i === 1 ? 0 : i === 0 ? STEP.second : STEP.third} delay={i === 1 ? 240 : i === 0 ? 120 : 0} kind={kind} markOwn={markOwn} onOpen={onOpen} />
          ) : entries.length === 2 ? (
            <View key={i} style={{ flex: 1 }} />
          ) : null,
        )}
      </View>
      <StageEdge />
    </View>
  );
}

function Place({
  entry,
  centre,
  drop,
  delay,
  kind,
  markOwn,
  onOpen,
}: { entry: BoardEntry; centre: boolean; drop: number; delay: number } & Omit<PodiumProps, 'entries'>) {
  const { t, rank, score, change, facts, label, hint } = useEntryText(entry, markOwn);
  const format = useFormat();
  const reduce = useReduceMotion();
  const rise = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) {
      rise.setValue(1);
      return;
    }
    const run = Animated.timing(rise, { toValue: 1, duration: 420, delay, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [rise, delay, reduce]);

  const metal: Metal = metalOf(entry.rank) ?? 3;
  const m = art.metals[metal];
  const size = centre ? 124 : 96;
  const bell = centre ? 42 : 36;
  const own = markOwn && entry.own;
  const body = (
    <>
      <View style={{ alignItems: 'center', marginBottom: -bell * 0.62, zIndex: 2 }}>
        <View style={{ marginBottom: centre ? -16 : -13, zIndex: 2 }}>
          <Crown metal={metal} width={centre ? 58 : 40} />
        </View>
        <Garland metal={metal} kind={kind} seed={entry.publicId ?? entry.title} size={size} />
        <View style={{ marginTop: -bell * 0.62 }}>
          <CowbellMedal metal={metal} label={rank} size={bell} />
        </View>
      </View>
      <View style={{ alignSelf: 'stretch', marginHorizontal: spacing.xs }}>
        <View
          style={{
            alignItems: 'center',
            paddingTop: bell * 0.62 + spacing.xs,
            paddingHorizontal: spacing.xs,
            paddingBottom: centre ? spacing.md : spacing.xs,
            borderTopWidth: 3,
            borderLeftWidth: 1.5,
            borderRightWidth: 1.5,
            borderColor: m.mid,
            backgroundColor: m.banner,
          }}
        >
          <Text role="label" weight="semibold" style={{ color: art.onStage, textAlign: 'center', width: '100%' }}>
            {entry.title}
          </Text>
          {facts.map((fact) => (
            <Text key={fact} role="caption" style={{ color: art.onStage, textAlign: 'center', width: '100%' }}>
              {fact}
            </Text>
          ))}
          <Text role={centre ? 'h1' : 'h2'} style={{ color: art.gold, textAlign: 'center', width: '100%', fontVariant: ['tabular-nums'] }}>
            {score}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
            {entry.change ? <ChangeArrow up={entry.change > 0} color={entry.change > 0 ? art.up : art.down} /> : null}
            <Text role="caption" style={{ color: art.onStage, flexShrink: 1, textAlign: 'center' }}>
              {entry.change ? format.numberSafe(Math.abs(entry.change)) : change}
            </Text>
          </View>
          {own ? (
            <View style={{ marginTop: 4 }}>
              <YouTag label={t('board.you')} />
            </View>
          ) : null}
        </View>
        <Svg width="100%" height={18} viewBox="0 0 100 18" preserveAspectRatio="none">
          <Path d="M0 0h100v17L50 5 0 17Z" fill={m.banner} />
          <Path d="M.7 0v16L50 4.500 99.300 16V0" stroke={m.mid} strokeWidth={1.500} fill="none" />
        </Svg>
      </View>
    </>
  );
  const testID = `board-row-${entry.id}`;
  return (
    <Animated.View
      style={{
        flex: centre ? 1.15 : 1,
        maxWidth: 180,
        marginTop: drop,
        opacity: rise.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
        transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [RISE, 0] }) }],
      }}
    >
      {onOpen && canOpen(entry) ? (
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={hint}
          pressedStyle="overlay"
          onPress={() => onOpen(entry)}
          testID={testID}
          style={{ alignItems: 'center', borderRadius: radius.lg }}
        >
          {body}
        </PressableSurface>
      ) : (
        <View accessible accessibilityLabel={label} testID={testID} style={{ alignItems: 'center' }}>
          {body}
        </View>
      )}
    </Animated.View>
  );
}
