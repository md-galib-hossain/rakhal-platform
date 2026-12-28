/** Scoreboard marks. All decorative: the text beside them carries the meaning. */
import Svg, { Path } from 'react-native-svg';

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

export function InfoIcon({ size = 22, color }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v6" stroke={color} strokeWidth={2} strokeLinecap="round" />
      <Path d="M12 7.5h.01" stroke={color} strokeWidth={2.8} strokeLinecap="round" />
    </Svg>
  );
}
