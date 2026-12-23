import Svg, { Path } from 'react-native-svg';
import type { IconProps } from './types.ts';

/** Purchasing: a shopping bag, drawn as a stroke so it takes the tab colour. */
export function PurchasingIcon({ size = 24, color = 'currentColor', focused = false }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path
        d="M5 8h14l-1 12H6L5 8Z"
        stroke={color}
        strokeWidth={focused ? 2 : 1.75}
        strokeLinejoin="round"
        fill={focused ? color : 'none'}
        fillOpacity={focused ? 0.16 : 0}
      />
      <Path d="M9 8V6.5a3 3 0 0 1 6 0V8" stroke={color} strokeWidth={focused ? 2 : 1.75} strokeLinecap="round" />
    </Svg>
  );
}
