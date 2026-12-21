import Svg, { Path, G } from 'react-native-svg';
import type { IconProps } from './types.ts';

/**
 * Pill / capsule icon: medicine cards (web uses PillBottle in the same slot) and semen straw
 * batches. Same family as the other line icons: 24 viewBox, 2dp strokes.
 */
export function PillIcon({ size = 24, color = 'currentColor' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <G stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {/* Capsule shell, tilted */}
        <Path d="M8.5 3.5l12 12a4.95 4.95 0 01-7 7l-12-12a4.95 4.95 0 017-7z" />
        {/* Divider across the middle */}
        <Path d="M5 12l7 7" />
      </G>
    </Svg>
  );
}
