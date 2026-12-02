import Svg, { Line, Path, Rect } from 'react-native-svg';
import type { IconProps } from './types.ts';

/**
 * Calendar-pulse SVG icon for the Events Hub tab.
 */
export function EventsIcon({ size = 24, color = 'currentColor', focused = false }: IconProps) {
  const strokeWidth = focused ? 2.2 : 1.9;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x="3"
        y="4"
        width="18"
        height="17"
        rx="3"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line
        x1="8"
        y1="2.5"
        x2="8"
        y2="5.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Line
        x1="16"
        y1="2.5"
        x2="16"
        y2="5.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Line
        x1="3"
        y1="9"
        x2="21"
        y2="9"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Path
        d="M6.5 15h2.5l1.5-3 2.5 5 1.5-2h3"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
