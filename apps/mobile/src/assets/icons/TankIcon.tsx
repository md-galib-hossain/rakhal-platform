import Svg, { Path, G } from 'react-native-svg';
import type { IconProps } from './types.ts';

/**
 * Storage tank icon: milk tanks and semen (LN2) dewar cards — the web inventory cards use a
 * bottle/warehouse motif in the same slot; this is the mobile line-icon equivalent.
 */
export function TankIcon({ size = 24, color = 'currentColor' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <G stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {/* Cylindrical vessel with a neck */}
        <Path d="M9 3h6v3.5c2.5 1 4 3.3 4 6V19a2 2 0 01-2 2H7a2 2 0 01-2-2v-6.5c0-2.7 1.5-5 4-6V3z" />
        {/* Fill line */}
        <Path d="M5 15h14" />
      </G>
    </Svg>
  );
}
