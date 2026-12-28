/** Scoreboard marks. All decorative: the text beside them carries the meaning. */
import Svg, { Circle, Path } from 'react-native-svg';

interface Props {
  size?: number;
  color: string;
  focused?: boolean;
}

export function TrophyIcon({ size = 22, color, focused = false }: Props) {
  const width = focused ? 2.4 : 1.8;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" stroke={color} strokeWidth={width} strokeLinejoin="round" />
      <Path d="M7 6H4a3 3 0 0 0 3.5 4M17 6h3a3 3 0 0 1-3.5 4M12 14v4M8 20h8" stroke={color} strokeWidth={width} strokeLinecap="round" />
    </Svg>
  );
}

export function MedalIcon({ size = 22, color }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="m8.5 10-4-7M15.5 10l4-7M10 3l2 5 2-5" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={12} cy={15} r={6} stroke={color} strokeWidth={1.8} />
      <Path d="m10 15 1.5 1.5L14 14" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function FlameIcon({ size = 22, color }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3c1 4 5 5.5 5 10.5a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.5 1 2 1.5 2C11 8.5 10.5 6 12 3Z" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
    </Svg>
  );
}
