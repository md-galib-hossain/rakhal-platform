import Svg, { Path } from 'react-native-svg';
import type { IconProps } from './types.ts';

/** Finance: a wallet, drawn as a stroke so it takes the tab colour. */
export function FinanceIcon({ size = 24, color = 'currentColor', focused = false }: IconProps) {
  const width = focused ? 2 : 1.75;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path
        d="M4 7.5h14.5a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V7.5Zm0 0V6a1.5 1.5 0 0 1 1.5-1.5H16"
        stroke={color}
        strokeWidth={width}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill={focused ? color : 'none'}
        fillOpacity={focused ? 0.16 : 0}
      />
      <Path d="M16 13.5h.01" stroke={color} strokeWidth={width + 1} strokeLinecap="round" />
    </Svg>
  );
}
