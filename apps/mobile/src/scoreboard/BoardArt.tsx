/**
 * Pictures of the Scoreboard, drawn in code: portraits, garlands, crowns, cowbell medals and badges. All decorative: the
 * name, place and score beside them carry the meaning, so none of them is read by a screen reader.
 */
import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Text } from '../components/primitives/Text.tsx';
import { TextScaleProvider } from '../components/primitives/TextScaleContext.tsx';
import { boardArt as art } from '../theme/mobile-only.ts';
import { radius, spacing } from '../theme/tokens.ts';
import { coatIndex, type BadgeCode, type Category } from './scoreboard-model.ts';

export type Metal = 1 | 2 | 3;
export type PortraitKind = Category | 'FARM';

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

function Head({ kind, seed }: { kind: Category; seed: string }) {
  const coat = art.coats[coatIndex(seed, art.coats.length)]!;
  const eye = kind === 'CALF' ? 3.4 : 2.7;
  return (
    <G>
      <Ellipse cx={32} cy={67} rx={23} ry={15} fill={coat.base} />
      <G transform="rotate(14 12 27)">
        <Ellipse cx={11} cy={27} rx={8.5} ry={4.6} fill={coat.patch} />
        <Ellipse cx={12} cy={27.4} rx={5} ry={2.4} fill={art.muzzle} />
      </G>
      <G transform="rotate(-14 52 27)">
        <Ellipse cx={53} cy={27} rx={8.5} ry={4.6} fill={coat.patch} />
        <Ellipse cx={52} cy={27.4} rx={5} ry={2.4} fill={art.muzzle} />
        <Rect x={52} y={28} width={6} height={8} rx={1.6} fill={art.earTag} />
      </G>
      {kind === 'COW' ? (
        <>
          <Path d="M23 19C15 18 11 11 14 4c1 6 5 8 12 10Z" fill={art.horn} />
          <Path d="M41 19c8-1 12-8 9-15-1 6-5 8-12 10Z" fill={art.horn} />
        </>
      ) : kind === 'HEIFER' ? (
        <>
          <Path d="M23 18c-4-2-5-6-3-9 1 3 3 4 6 5Z" fill={art.horn} />
          <Path d="M41 18c4-2 5-6 3-9-1 3-3 4-6 5Z" fill={art.horn} />
        </>
      ) : null}
      <Path d="M19.500 20c2-7 23-7 25 0 2 8 0 15-2 22h-21c-2-7-4-14-2-22Z" fill={coat.base} />
      <Path d="M19.500 20c1.400-5 8-6.500 10-6l-2 13c-1 5-6 5-8 2-.6-3-.6-6 0-9Z" fill={coat.patch} />
      <Path d="M44.500 20c-1.400-5-8-6.500-10-6l2 13c1 5 6 5 8 2 .6-3 .6-6 0-9Z" fill={coat.patch} />
      <Path d="M29.500 14h5l2.500 26H27Z" fill={coat.blaze} />
      <Path d="M27 14c1-4 3-5 5-5s4 1 5 5c-1.500 3-2.500 5-5 6-2.500-1-3.500-3-5-6Z" fill={coat.patch} />
      <Ellipse cx={32} cy={43} rx={13} ry={8.800} fill={art.muzzle} />
      <Ellipse cx={27} cy={41.500} rx={1.900} ry={2.400} fill={art.nostril} />
      <Ellipse cx={37} cy={41.500} rx={1.900} ry={2.400} fill={art.nostril} />
      <Path d="M27.500 47.500c2 2 7 2 9 0" stroke={art.nostril} strokeWidth={1.300} strokeLinecap="round" fill="none" />
      {[23.500, 40.500].map((x) => (
        <G key={x}>
          <Circle cx={x} cy={28.500} r={eye + 1} fill={art.shine} />
          <Circle cx={x} cy={28.500} r={eye} fill={art.eye} />
          <Circle cx={x + 0.9} cy={27.500} r={0.9} fill={art.shine} />
        </G>
      ))}
    </G>
  );
}

function Barn() {
  return (
    <G>
      <Rect x={0} y={47} width={64} height={17} fill={art.leaf} />
      <Rect x={45} y={22} width={9} height={27} rx={2} fill={art.lockedLight} />
      <Path d="M45 23a4.500 4.500 0 0 1 9 0Z" fill={art.locked} />
      <Path d="M11 28 27 15l16 13v22H11Z" fill={art.barn} />
      <Path d="M8 29.500 13 21l14-9 14 9 5 8.500-4 1-6-7-9-6-9 6-6 7Z" fill={art.roof} />
      <Rect x={20} y={34} width={14} height={16} fill={art.barnDark} />
      <Path d="M20 34h14v16H20Zm0 0 14 16m0-16L20 50" stroke={art.shine} strokeWidth={1.400} fill="none" />
      <Circle cx={27} cy={25.500} r={3} fill={art.shine} />
    </G>
  );
}

/** A round portrait. The animal is a drawing, not a photo; its coat follows the name, so rows look different. */
export function Portrait({ kind, seed, size }: { kind: PortraitKind; seed: string; size: number }) {
  return (
    <View {...HIDDEN} style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: art.sky }}>
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Path d="M0 50c12-7 22-7 32-3s22 3 32-2v19H0Z" fill={art.leaf} />
        {kind === 'FARM' ? <Barn /> : <Head kind={kind} seed={seed} />}
      </Svg>
    </View>
  );
}

const PETALS = Array.from({ length: 24 }, (_, i) => {
  const a = (i / 24) * Math.PI * 2;
  return { x: 60 + Math.cos(a) * 50, y: 60 + Math.sin(a) * 50, alt: i % 2 === 1 };
});

/** The portrait inside a flower garland, the way a prize animal is dressed. */
export function Garland({ metal, kind, seed, size }: { metal: Metal; kind: PortraitKind; seed: string; size: number }) {
  const m = art.metals[metal];
  const inner = size * 0.7;
  return (
    <View {...HIDDEN} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 120 120" style={{ position: 'absolute' }}>
        {[72, 90, 108, 252, 270, 288].map((d) => (
          <Ellipse key={d} cx={116} cy={60} rx={7} ry={3} fill={art.leaf} transform={`rotate(${d} 60 60)`} />
        ))}
        {PETALS.map((p, i) => (
          <G key={i}>
            <Circle cx={p.x} cy={p.y} r={8} fill={p.alt ? m.petalAlt : m.petal} />
            <Circle cx={p.x} cy={p.y} r={3.400} fill={p.alt ? m.petal : m.petalAlt} />
          </G>
        ))}
        <Circle cx={60} cy={60} r={45} fill={m.mid} stroke={m.deep} strokeWidth={1.500} />
      </Svg>
      <Portrait kind={kind} seed={seed} size={inner} />
    </View>
  );
}

export function Crown({ metal, width }: { metal: Metal; width: number }) {
  const m = art.metals[metal];
  return (
    <View {...HIDDEN}>
      <Svg width={width} height={width * 0.66} viewBox="0 0 60 40">
        <Defs>
          <LinearGradient id="crown" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={m.light} />
            <Stop offset="0.55" stopColor={m.mid} />
            <Stop offset="1" stopColor={m.deep} />
          </LinearGradient>
        </Defs>
        <Path d="M8 33 4 11l13 9L30 4l13 16 13-9-4 22Z" fill="url(#crown)" stroke={m.deep} strokeWidth={1.200} strokeLinejoin="round" />
        <Rect x={7} y={32} width={46} height={6} rx={2} fill={m.mid} stroke={m.deep} strokeWidth={1.200} />
        <Circle cx={4.500} cy={9.500} r={3} fill={m.light} stroke={m.deep} />
        <Circle cx={30} cy={4} r={3.200} fill={m.light} stroke={m.deep} />
        <Circle cx={55.500} cy={9.500} r={3} fill={m.light} stroke={m.deep} />
        <Circle cx={30} cy={25} r={3.400} fill={m.banner} />
        <Circle cx={18} cy={27} r={2.200} fill={art.leaf} />
        <Circle cx={42} cy={27} r={2.200} fill={art.leaf} />
      </Svg>
    </View>
  );
}

/** The place number on a cowbell. */
export function CowbellMedal({ metal, label, size }: { metal: Metal; label: string; size: number }) {
  const m = art.metals[metal];
  return (
    <View {...HIDDEN} style={{ width: size, height: size * 1.1, alignItems: 'center' }}>
      <Svg width={size} height={size * 1.1} viewBox="0 0 40 44" style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id="bell" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={m.light} />
            <Stop offset="0.6" stopColor={m.mid} />
            <Stop offset="1" stopColor={m.mid} />
          </LinearGradient>
        </Defs>
        <Path d="M14 10V6a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v4" stroke={m.deep} strokeWidth={3} fill="none" />
        <Circle cx={20} cy={39} r={4} fill={m.deep} />
        <Path d="M11 9h18c2 0 3 1 3.400 3l4 22c.3 2-.6 3-2.400 3H6c-1.800 0-2.700-1-2.400-3l4-22C8 10 9 9 11 9Z" fill="url(#bell)" stroke={m.deep} strokeWidth={1.500} />
        <Path d="M5 31h30" stroke={m.deep} strokeWidth={1.200} />
      </Svg>
      <TextScaleProvider scale={1}>
        <Text role="title" weight="semibold" style={{ color: art.ink, fontSize: size * 0.42, lineHeight: size * 0.6, marginTop: size * 0.2 }}>
          {label}
        </Text>
      </TextScaleProvider>
    </View>
  );
}

const EMBLEM: Record<BadgeCode, { color: string; path: string }> = {
  TOP_MILKER: { color: art.emblems.milk, path: 'M26 18h12v5l4 6v15a3 3 0 0 1-3 3H25a3 3 0 0 1-3-3V29l4-6Zm-2-4h16v4H24Zm8 16c-3 4-4.500 6-4.500 8a4.500 4.500 0 0 0 9 0c0-2-1.500-4-4.500-8Z' },
  MOST_IMPROVED: { color: art.emblems.growth, path: 'M32 15 46 30h-8v7H26v-7h-8ZM26 40h12v3H26Zm0 5h12v3H26Z' },
  HEALTHY_90: { color: art.emblems.health, path: 'M32 48C20 39 16 33 16 26.500a8 8 0 0 1 16-2 8 8 0 0 1 16 2C48 33 44 39 32 48Zm-2-21v4h-4v4h4v4h4v-4h4v-4h-4v-4Z' },
  HEALTHY_CALVING: { color: art.emblems.calf, path: 'M22 21c2-6 18-6 20 0l7-1c-1 5-4 7-7 7l-2 9c3 2 3 10-8 10s-11-8-8-10l-2-9c-3 0-6-2-7-7Zm5 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-8 13a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3Zm6 0a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3Z' },
  STREAK_7: { color: art.emblems.fire, path: 'M32 13c2 8 12 12 12 22a12 12 0 0 1-24 0c0-5 2-8 5-10 .5 3 2 4 3.500 4C30 23 29 18 32 13Z' },
  STREAK_30: { color: art.emblems.fire, path: 'M32 13c2 8 12 12 12 22a12 12 0 0 1-24 0c0-5 2-8 5-10 .5 3 2 4 3.500 4C30 23 29 18 32 13Z' },
  STREAK_100: { color: art.emblems.fire, path: 'M32 13c2 8 12 12 12 22a12 12 0 0 1-24 0c0-5 2-8 5-10 .5 3 2 4 3.500 4C30 23 29 18 32 13Z' },
  SEASON_TOP3: { color: art.emblems.cup, path: 'M23 16h18v3h6c0 8-3 11-7.500 12-1.300 3-3 4.500-5.500 5v5h6v4H24v-4h6v-5c-2.500-.5-4.200-2-5.500-5C20 30 17 27 17 19h6Zm-3 6c.4 3 1.400 4.500 3.400 5.500L23 22Zm24 0h-3l-.4 5.500c2-1 3-2.500 3.400-5.500Z' },
};
const BADGE_METAL: Record<BadgeCode, Metal> = {
  TOP_MILKER: 1,
  MOST_IMPROVED: 2,
  HEALTHY_90: 1,
  HEALTHY_CALVING: 2,
  STREAK_7: 3,
  STREAK_30: 2,
  STREAK_100: 1,
  SEASON_TOP3: 1,
};
const SCALLOPS = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2;
  return { x: 32 + Math.cos(a) * 25, y: 32 + Math.sin(a) * 25 };
});

/** A rosette with its own emblem; grey with a lock until it is earned. */
export function BadgeArt({ code, earned, size }: { code: BadgeCode; earned: boolean; size: number }) {
  const m = art.metals[BADGE_METAL[code]];
  const e = EMBLEM[code];
  const rim = earned ? m.mid : art.lockedLight;
  const emblem = earned ? e.color : art.locked;
  return (
    <View {...HIDDEN}>
      <Svg width={size} height={size * 1.2} viewBox="0 0 64 77">
        <Path d="M20 50 13 75l9-4 5 5 5-22Z" fill={emblem} />
        <Path d="m44 50 7 25-9-4-5 5-5-22Z" fill={emblem} />
        {SCALLOPS.map((p, i) => (
          <Circle key={i} cx={p.x} cy={p.y} r={6.500} fill={rim} />
        ))}
        <Circle cx={32} cy={32} r={25} fill={rim} stroke={earned ? m.deep : art.locked} strokeWidth={1.200} />
        <Circle cx={32} cy={32} r={21.500} fill={art.shine} />
        <Path d={e.path} fill={emblem} fillRule="evenodd" />
        {earned ? null : (
          <G>
            <Circle cx={51} cy={51} r={10} fill={art.locked} stroke={art.shine} strokeWidth={2} />
            <Rect x={46.500} y={50} width={9} height={7} rx={1.500} fill={art.shine} />
            <Path d="M48.500 50v-2a2.500 2.500 0 0 1 5 0v2" stroke={art.shine} strokeWidth={1.600} fill="none" />
          </G>
        )}
      </Svg>
    </View>
  );
}

export function FlameArt({ size }: { size: number }) {
  return (
    <View {...HIDDEN}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d="M12 1.500c1 5 7 7.500 7 13.500a7 7 0 0 1-14 0c0-3 1.200-4.800 3-6 .3 1.800 1.200 2.400 2.100 2.400C11.100 7.500 10.200 4.800 12 1.500Z" fill={art.metals[1].petal} />
        <Path d="M12 11c.6 2.600 3.500 3.600 3.500 6.500a3.500 3.500 0 0 1-7 0c0-2 2.500-3 3.500-6.500Z" fill={art.gold} />
      </Svg>
    </View>
  );
}

export function CupArt({ size }: { size: number }) {
  return (
    <View {...HIDDEN}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d="M6 4H2.500c0 4.500 1.500 6.500 5 7M18 4h3.500c0 4.500-1.500 6.500-5 7" stroke={art.goldDeep} strokeWidth={1.800} fill="none" />
        <Path d="M6 2h12v7a6 6 0 0 1-12 0Z" fill={art.gold} />
        <Path d="M10.500 14.500h3V18h-3ZM7 18h10v3.500H7Z" fill={art.metals[1].mid} />
        <Path d="M8 4h2v6c-1.400-1-2-2.500-2-4Z" fill={art.metals[1].light} />
      </Svg>
    </View>
  );
}

/** "You" on a farm's own place. */
export function YouTag({ label }: { label: string }) {
  return (
    <View style={{ paddingHorizontal: spacing.sm, borderRadius: radius.full, backgroundColor: art.gold }}>
      <Text role="caption" weight="semibold" style={{ color: art.ink }}>
        {label}
      </Text>
    </View>
  );
}

/** Places gained or lost; the text next to it says the same. */
export function ChangeArrow({ up, color }: { up: boolean; color: string }) {
  return (
    <View {...HIDDEN}>
      <Svg width={10} height={10} viewBox="0 0 10 10">
        <Path d={up ? 'M5 1 9.500 8.500h-9Z' : 'M5 9 .500 1.500h9Z'} fill={color} />
      </Svg>
    </View>
  );
}
