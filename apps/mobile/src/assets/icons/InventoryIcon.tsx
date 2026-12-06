import Svg, { Path, G } from 'react-native-svg';
import type { IconProps } from './types.ts';

/**
 * Inventory icon: a stock crate with a lid seam and a band — reads as "stored goods"
 * next to the other brand line icons (FeedIcon style: 24 viewBox, 2dp strokes).
 */
export function InventoryIcon({ size = 24, color = 'currentColor' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <G stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {/* Crate body */}
        <Path d="M4 8.5L12 4.5l8 4v9l-8 4-8-4v-9z" />
        {/* Lid seam */}
        <Path d="M4 8.5l8 4 8-4" />
        {/* Front band */}
        <Path d="M12 12.5v9" />
      </G>
    </Svg>
  );
}
