import Svg, { Path } from 'react-native-svg';
import type { IconProps } from './types.ts';

/** Sales: a price tag, drawn as a stroke so it takes the tab colour. */
export function SalesIcon({ size = 24, color = 'currentColor', focused = false }: IconProps) {
  const width = focused ? 2 : 1.75;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path
        d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7a1 1 0 0 1 .7.3l7.6 7.6a1 1 0 0 1 0 1.4l-7.7 7.7a1 1 0 0 1-1.4 0l-7.6-7.6a1 1 0 0 1-.3-.7Z"
        stroke={color}
        strokeWidth={width}
        strokeLinejoin="round"
        fill={focused ? color : 'none'}
        fillOpacity={focused ? 0.16 : 0}
      />
      <Path d="M8.2 8.2h.01" stroke={color} strokeWidth={width + 1} strokeLinecap="round" />
    </Svg>
  );
}
