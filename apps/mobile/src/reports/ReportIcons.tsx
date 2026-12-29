/** Line icons of the Reports screen and its More entry. */
import Svg, { Path } from 'react-native-svg';

interface IconProps {
  size?: number;
  color: string;
}

const stroke = (color: string, width = 1.8) => ({ stroke: color, strokeWidth: width, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' });

/** A page with three bars: a monthly report. */
export function ReportsIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M14 3v5h5 M9 17v-3 M12 17v-6 M15 17v-2" {...stroke(color)} />
    </Svg>
  );
}

export function ChevronIcon({ size = 20, color, direction }: IconProps & { direction: 'left' | 'right' | 'down' | 'up' }) {
  const d = { left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', up: 'M5 15l7-7 7 7' }[direction];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={d} {...stroke(color, 2.2)} />
    </Svg>
  );
}

export function DownloadIcon({ size = 18, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 4v11 M7 11l5 5 5-5 M5 20h14" {...stroke(color, 2.2)} />
    </Svg>
  );
}
