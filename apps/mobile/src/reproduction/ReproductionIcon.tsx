import Svg, { Path } from 'react-native-svg';
import type { IconProps } from '../assets/icons/types.ts';

/** Reproduction: a heart, drawn as a stroke so it takes the tab colour. */
export function ReproductionIcon({ size = 24, color = 'currentColor', focused = false }: IconProps) {
  const width = focused ? 2 : 1.75;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path
        d="M12 20s-7.5-4.4-7.5-10.2A4.1 4.1 0 0 1 12 7.4a4.1 4.1 0 0 1 7.5 2.4C19.5 15.6 12 20 12 20Z"
        stroke={color}
        strokeWidth={width}
        strokeLinejoin="round"
        fill={focused ? color : 'none'}
        fillOpacity={focused ? 0.16 : 0}
      />
    </Svg>
  );
}
