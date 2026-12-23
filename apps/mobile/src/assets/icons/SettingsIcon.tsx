import Svg, { Circle, Path } from 'react-native-svg';
import type { IconProps } from './types.ts';

/** Settings: three sliders, drawn as strokes so they take the tab colour. */
export function SettingsIcon({ size = 24, color = 'currentColor', focused = false }: IconProps) {
  const w = focused ? 2 : 1.75;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path d="M4 7h9M19 7h1M4 12h3M13 12h7M4 17h11M19 17h1" stroke={color} strokeWidth={w} strokeLinecap="round" />
      <Circle cx={16} cy={7} r={2.25} stroke={color} strokeWidth={w} />
      <Circle cx={10} cy={12} r={2.25} stroke={color} strokeWidth={w} />
      <Circle cx={17} cy={17} r={2.25} stroke={color} strokeWidth={w} />
    </Svg>
  );
}
