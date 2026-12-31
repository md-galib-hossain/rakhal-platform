import Svg, { Path } from 'react-native-svg';

/** Speech bubble for Help & feedback. */
export function SupportIcon({ size = 24, color, focused = false }: { size?: number; color: string; focused?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.8A8.4 8.4 0 1 1 21 11.5Z"
        stroke={color}
        strokeWidth={focused ? 2.4 : 2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M8.5 11.5h.01M12.5 11.5h.01M16.5 11.5h.01" stroke={color} strokeWidth={2.6} strokeLinecap="round" />
    </Svg>
  );
}
